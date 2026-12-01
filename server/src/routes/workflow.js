const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { recordAudit } = require('../services/auditLogger');

router.use(requireAuth);

class WorkflowError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parsePositiveId(value, field) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new WorkflowError(400, `${field} 必须是正整数`);
  }
  return id;
}

function parseClassName(value) {
  if (typeof value !== 'string') {
    throw new WorkflowError(400, 'class_name 必须是字符串');
  }
  const className = value.trim();
  if (!className || className.length > 50) {
    throw new WorkflowError(400, 'class_name 长度无效');
  }
  return className;
}

function parseReturnReason(value) {
  if (typeof value !== 'string') {
    throw new WorkflowError(400, '退回原因不能为空');
  }
  const reason = value.trim();
  if (!reason || reason.length > 500) {
    throw new WorkflowError(400, '退回原因长度无效');
  }
  return reason;
}

async function getActiveSemester(db, semesterId, lock = false) {
  const suffix = lock ? ' FOR UPDATE' : '';
  const [[semester]] = await db.query(
    `SELECT id, is_active, is_archived FROM semesters WHERE id=?${suffix}`,
    [semesterId]
  );
  if (!semester) throw new WorkflowError(404, '学期不存在');
  if (!Number(semester.is_active) || Number(semester.is_archived)) {
    throw new WorkflowError(409, '学期未处于可用状态');
  }
  return semester;
}

async function getCallerScope(db, req) {
  const [[caller]] = await db.query(
    'SELECT id, role, college_id, class_name FROM users WHERE id=?',
    [req.user.id]
  );
  if (!caller) throw new WorkflowError(401, '用户不存在或已失效');
  return caller;
}

async function getClassCollegeId(db, className, preferredCollegeId = null) {
  if (preferredCollegeId != null) return Number(preferredCollegeId);
  const [rows] = await db.query(
    `SELECT DISTINCT college_id
     FROM users
     WHERE class_name=? AND class_name<>'' AND college_id IS NOT NULL`,
    [className]
  );
  const collegeIds = [...new Set(rows.map(row => Number(row.college_id)))];
  if (collegeIds.length > 1) {
    throw new WorkflowError(409, '班级学院归属不明确');
  }
  return collegeIds.length ? collegeIds[0] : null;
}

// 授权检查必须在创建 workflow_states 之前完成。
async function assertClassAccess(db, req, className, scopedCollegeId = null) {
  const caller = await getCallerScope(db, req);
  const role = caller.role || req.user.role;
  const requestedCollegeId = req.body?.college_id ?? req.query?.college_id;
  const explicitCollegeId = requestedCollegeId === undefined || requestedCollegeId === null || requestedCollegeId === ''
    ? null : parsePositiveId(requestedCollegeId, 'college_id');
  if (explicitCollegeId != null && role !== 'school_admin'
    && caller.college_id != null && Number(explicitCollegeId) !== Number(caller.college_id)) {
    throw new WorkflowError(403, '不能访问其他学院班级');
  }
  const preferredCollegeId = explicitCollegeId
    ?? (scopedCollegeId == null ? null : parsePositiveId(scopedCollegeId, 'college_id'))
    ?? (['student', 'class_committee', 'counselor', 'college_admin'].includes(role) ? caller.college_id : null);
  const targetCollegeId = await getClassCollegeId(db, className, preferredCollegeId);

  if (role === 'student' || role === 'class_committee') {
    if (!caller.class_name || caller.class_name !== className) {
      throw new WorkflowError(403, '只能访问自己班级的工作流状态');
    }
  } else if (role === 'counselor') {
    // 已知学院时必须精确匹配；未知学院只匹配同样没有学院的映射，避免跨学院放大范围。
    let cc;
    if (targetCollegeId === null) {
      [[cc]] = await db.query(
        `SELECT id FROM counselor_classes
         WHERE counselor_id=? AND class_name=? AND college_id IS NULL LIMIT 1`,
        [caller.id, className]
      );
    } else {
      [[cc]] = await db.query(
        `SELECT id FROM counselor_classes
         WHERE counselor_id=? AND class_name=? AND college_id=? LIMIT 1`,
        [caller.id, className, targetCollegeId]
      );
    }
    if (!cc) throw new WorkflowError(403, '该班级不在你的管辖范围内');
  } else if (role === 'college_admin') {
    if (caller.college_id == null || targetCollegeId == null
      || Number(caller.college_id) !== Number(targetCollegeId)) {
      throw new WorkflowError(403, '只能访问本学院班级的工作流状态');
    }
  } else if (role !== 'school_admin') {
    throw new WorkflowError(403, '当前角色无权访问工作流');
  }

  return { caller, role, targetCollegeId };
}

// UNIQUE(semester_id, class_name) + upsert makes first access race-safe.
async function getOrCreateWorkflow(semesterId, className, collegeId = null, db = pool) {
  await db.query(
    `INSERT INTO workflow_states (semester_id, college_id, class_name, stage)
     VALUES (?, ?, ?, 'student_filling')
     ON DUPLICATE KEY UPDATE id=id`,
    [semesterId, collegeId, className]
  );
  const [[row]] = await db.query(
    'SELECT * FROM workflow_states WHERE semester_id=? AND (college_id <=> ?) AND class_name=?',
    [semesterId, collegeId, className]
  );
  if (!row) throw new WorkflowError(500, '工作流状态创建失败');
  return row;
}

async function ensureApplicationsSettled(db, semesterId, className, collegeId) {
  const [[row]] = await db.query(
    `SELECT COUNT(*) AS pending_count
     FROM applications a JOIN users u ON u.id=a.user_id
     WHERE a.semester_id=? AND u.class_name=?
       AND (u.college_id <=> ?) AND a.status IN ('pending','appealing')`,
    [semesterId, className, collegeId]
  );
  if (Number(row?.pending_count || 0) > 0) {
    throw new WorkflowError(409, '仍有未完成审核或申诉的申请，暂不能推进工作流');
  }
}

function sendError(res, error, req) {
  const status = Number(error?.status) || 500;
  if (req && status >= 400) {
    recordAudit('workflow.denied', req, { reason: error?.message, status }, { outcome: status >= 500 ? 'failure' : 'denied' });
  }
  res.status(status).json({
    success: false,
    message: status >= 500 ? '工作流操作失败' : error.message,
  });
}

// GET /api/workflow/status?semester_id=&class_name=
router.get('/status', async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.query.semester_id, 'semester_id');
    const className = parseClassName(req.query.class_name);
    await getActiveSemester(pool, semesterId);
    const { targetCollegeId } = await assertClassAccess(pool, req, className);
    const workflow = await getOrCreateWorkflow(semesterId, className, targetCollegeId);
    res.json({ success: true, data: workflow });
  } catch (error) {
    sendError(res, error, req);
  }
});

// GET /api/workflow/overview?semester_id=
router.get('/overview', async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.query.semester_id, 'semester_id');
    await getActiveSemester(pool, semesterId);
    const caller = await getCallerScope(pool, req);
    const role = caller.role || req.user.role;
    let classes = [];

    if (role === 'student') {
      return res.json({ success: true, data: [] });
    }
    if (role === 'class_committee') {
      if (caller.class_name) classes = [{ class_name: caller.class_name, college_id: caller.college_id }];
    } else if (role === 'counselor') {
      let rows;
      if (caller.college_id == null) {
        [rows] = await pool.query(
          `SELECT DISTINCT class_name, college_id FROM counselor_classes
           WHERE counselor_id=? AND college_id IS NULL AND class_name<>''`,
          [caller.id]
        );
      } else {
        [rows] = await pool.query(
          `SELECT DISTINCT class_name, college_id FROM counselor_classes
           WHERE counselor_id=? AND college_id=? AND class_name<>''`,
          [caller.id, caller.college_id]
        );
      }
      classes = rows.map(row => ({ class_name: row.class_name, college_id: row.college_id }));
    } else if (role === 'college_admin') {
      if (caller.college_id != null) {
        const [rows] = await pool.query(
          `SELECT DISTINCT class_name, college_id FROM users
           WHERE college_id=? AND class_name IS NOT NULL AND class_name<>''
             AND class_name NOT IN (SELECT name FROM colleges)`,
          [caller.college_id]
        );
        classes = rows.map(row => ({ class_name: row.class_name, college_id: caller.college_id }));
      }
    } else if (role === 'school_admin') {
      const [rows] = await pool.query(
        `SELECT DISTINCT class_name, college_id FROM users
         WHERE class_name IS NOT NULL AND class_name<>''
           AND class_name NOT IN (SELECT name FROM colleges)`
      );
      classes = rows.map(row => ({ class_name: row.class_name, college_id: row.college_id }));
    } else {
      return res.json({ success: true, data: [] });
    }

    classes = [...new Map(classes.filter(item => item && item.class_name)
      .map(item => [`${item.college_id ?? 'null'}:${item.class_name}`, item])).values()];
    if (!classes.length) return res.json({ success: true, data: [] });

    // Re-check every derived class before any get-or-create operation.
    const result = [];
    for (const item of classes) {
      const className = item.class_name;
      const { targetCollegeId } = await assertClassAccess(pool, req, className, item.college_id);
      const workflow = await getOrCreateWorkflow(semesterId, className, targetCollegeId);
      const scopeSql = targetCollegeId == null ? ' AND college_id IS NULL' : ' AND college_id=?';
      const scopeParams = targetCollegeId == null ? [className] : [className, targetCollegeId];
      // 班委也是学生，同样要填报（系统里就有班委填报入口），因此应填报人数与
      // 已填报人数都必须包含 class_committee。此前只统计 role="student"，分母会
      // 少掉全班班委数，极端情况下出现「40/38」这种超过 100% 的进度。
      const [[{ total_students: totalStudents }]] = await pool.query(
        `SELECT COUNT(*) AS total_students FROM users
         WHERE class_name=? AND role IN ('student','class_committee')${scopeSql}`,
        scopeParams
      );
      const submittedParams = targetCollegeId == null
        ? [semesterId, className]
        : [semesterId, className, targetCollegeId];
      // 分子同样要含班委：否则班委自己的申报不算「已填报」，进度永远差几分
      const [[{ submitted_students: submittedStudents }]] = await pool.query(
        `SELECT COUNT(DISTINCT user_id) AS submitted_students
         FROM applications
         WHERE semester_id=?
           AND user_id IN (SELECT id FROM users
                           WHERE class_name=? AND role IN ('student','class_committee')${scopeSql})`,
        submittedParams
      );
      result.push({
        ...workflow,
        class_name: className,
        college_id: targetCollegeId,
        total_students: totalStudents,
        submitted_students: submittedStudents,
      });
    }

    res.json({ success: true, data: result });
  } catch (error) {
    sendError(res, error, req);
  }
});

async function transitionWorkflow(req, semesterId, className, expectedStage, nextStage) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await getActiveSemester(conn, semesterId, true);
    const scope = await assertClassAccess(conn, req, className);
    const workflow = await getOrCreateWorkflow(semesterId, className, scope.targetCollegeId, conn);
    if (workflow.stage !== expectedStage) {
      throw new WorkflowError(409, `当前阶段为「${workflow.stage}」，无法执行该操作`);
    }
    await ensureApplicationsSettled(conn, semesterId, className, scope.targetCollegeId);
    const [updated] = await conn.query(
      `UPDATE workflow_states
       SET stage=?, returned_to=NULL, return_reason=NULL, returned_by=NULL, returned_at=NULL
       WHERE semester_id=? AND (college_id <=> ?) AND class_name=? AND stage=?`,
      [nextStage, semesterId, scope.targetCollegeId, className, expectedStage]
    );
    if (updated.affectedRows !== 1) {
      throw new WorkflowError(409, '工作流状态已被其他请求更新');
    }
    await conn.commit();
    await recordAudit('workflow.transitioned', req, {
      semester_id: semesterId, class_name: className,
      from: expectedStage, to: nextStage, college_id: scope.targetCollegeId,
    }, {
      targetType: 'workflow', targetId: `${semesterId}:${scope.targetCollegeId ?? 'null'}:${className}`,
      beforeState: { stage: expectedStage }, afterState: { stage: nextStage },
    });
    return { scope, workflow: { ...workflow, stage: nextStage } };
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

// POST /api/workflow/submit - 班委提交给辅导员
router.post('/submit', requireRole('class_committee'), async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.body.semester_id, 'semester_id');
    const caller = await getCallerScope(pool, req);
    const className = parseClassName(caller.class_name);
    await transitionWorkflow(req, semesterId, className, 'student_filling', 'class_submitted');
    res.json({ success: true, message: '已提交给辅导员' });
  } catch (error) {
    sendError(res, error, req);
  }
});

// POST /api/workflow/counselor-confirm - 辅导员确认提交给院学工办
router.post('/counselor-confirm', requireRole('counselor'), async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.body.semester_id, 'semester_id');
    const className = parseClassName(req.body.class_name);
    await transitionWorkflow(req, semesterId, className, 'class_submitted', 'counselor_confirmed');
    res.json({ success: true, message: '已确认，提交给院学工办' });
  } catch (error) {
    sendError(res, error, req);
  }
});

// POST /api/workflow/college-submit - 院学工办提交给校学工办
router.post('/college-submit', requireRole('college_admin'), async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.body.semester_id, 'semester_id');
    const className = parseClassName(req.body.class_name);
    await transitionWorkflow(req, semesterId, className, 'counselor_confirmed', 'college_submitted');
    res.json({ success: true, message: '已提交给校学工办' });
  } catch (error) {
    sendError(res, error, req);
  }
});

// POST /api/workflow/finalize - 校学工办完成最终确认
router.post('/finalize', requireRole('school_admin'), async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.body.semester_id, 'semester_id');
    const className = parseClassName(req.body.class_name);
    await transitionWorkflow(req, semesterId, className, 'college_submitted', 'finalized');
    res.json({ success: true, message: '已完成最终确认' });
  } catch (error) {
    sendError(res, error, req);
  }
});

// POST /api/workflow/return - 退回（各级均可退回给上一级）
router.post('/return', requireRole('school_admin', 'college_admin', 'counselor'), async (req, res) => {
  try {
    const semesterId = parsePositiveId(req.body.semester_id, 'semester_id');
    const className = parseClassName(req.body.class_name);
    const reason = parseReturnReason(req.body.return_reason);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await getActiveSemester(conn, semesterId, true);
      const { role } = await assertClassAccess(conn, req, className);
      const mapping = {
        counselor: { allowedStage: 'class_submitted', returnTo: 'class', newStage: 'student_filling' },
        college_admin: { allowedStage: 'counselor_confirmed', returnTo: 'counselor', newStage: 'class_submitted' },
        school_admin: { allowedStage: 'college_submitted', returnTo: 'college', newStage: 'counselor_confirmed' },
      }[role];
      if (!mapping) throw new WorkflowError(403, '当前角色无退回权限');

      const { targetCollegeId } = await assertClassAccess(conn, req, className);
      const workflow = await getOrCreateWorkflow(semesterId, className, targetCollegeId, conn);
      if (workflow.stage !== mapping.allowedStage) {
        throw new WorkflowError(409, `当前阶段「${workflow.stage}」不支持该退回操作`);
      }
      await ensureApplicationsSettled(conn, semesterId, className, targetCollegeId);
      const [updated] = await conn.query(
        `UPDATE workflow_states
         SET stage=?, returned_to=?, return_reason=?, returned_by=?, returned_at=NOW()
         WHERE semester_id=? AND (college_id <=> ?) AND class_name=? AND stage=?`,
        [mapping.newStage, mapping.returnTo, reason, req.user.id, semesterId, targetCollegeId, className, mapping.allowedStage]
      );
      if (updated.affectedRows !== 1) {
        throw new WorkflowError(409, '工作流状态已被其他请求更新');
      }
      await conn.commit();
      await recordAudit('workflow.returned', req, {
        semester_id: semesterId, class_name: className,
        from: mapping.allowedStage, to: mapping.newStage,
        reason, college_id: targetCollegeId,
      }, {
        targetType: 'workflow', targetId: `${semesterId}:${targetCollegeId ?? 'null'}:${className}`,
        beforeState: { stage: mapping.allowedStage },
        afterState: { stage: mapping.newStage, returned_to: mapping.returnTo, return_reason: reason },
      });
      res.json({
        success: true,
        message: `已退回给${mapping.returnTo === 'class' ? '班委' : mapping.returnTo === 'counselor' ? '辅导员' : '院学工办'}`,
      });
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    sendError(res, error, req);
  }
});

module.exports = router;
module.exports.ensureApplicationsSettled = ensureApplicationsSettled;
