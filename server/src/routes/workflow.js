const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);

// 工具：获取或初始化当前学期某班的工作流状态
async function getOrCreateWorkflow(semester_id, class_name) {
  const [[row]] = await pool.query(
    'SELECT * FROM workflow_states WHERE semester_id=? AND class_name=?',
    [semester_id, class_name]
  );
  if (row) return row;
  await pool.query(
    'INSERT INTO workflow_states (semester_id, class_name, stage) VALUES (?, ?, "student_filling")',
    [semester_id, class_name]
  );
  const [[created]] = await pool.query(
    'SELECT * FROM workflow_states WHERE semester_id=? AND class_name=?',
    [semester_id, class_name]
  );
  return created;
}

// GET /api/workflow/status?semester_id=&class_name=
// 查询班级当前工作流阶段（按角色范围校验，防止跨班级信息泄露）
router.get('/status', async (req, res) => {
  try {
    const { semester_id, class_name } = req.query;
    if (!semester_id || !class_name) {
      return res.status(400).json({ success: false, message: '缺少 semester_id 或 class_name' });
    }

    // 安全修复：校验调用者是否有权查看该班级的工作流状态
    const role = req.user.role;
    if (role === 'student' || role === 'class_committee') {
      if (class_name !== req.user.class_name) {
        return res.status(403).json({ success: false, message: '只能查看自己班级的工作流状态' });
      }
    } else if (role === 'counselor') {
      const [[cc]] = await pool.query(
        'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
        [req.user.id, class_name]
      );
      if (!cc) {
        return res.status(403).json({ success: false, message: '只能查看管辖班级的工作流状态' });
      }
    } else if (role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const callerCollegeId = caller?.college_id ?? req.user.college_id;
      const [[classUser]] = await pool.query(
        'SELECT college_id FROM users WHERE class_name=? AND college_id IS NOT NULL LIMIT 1',
        [class_name]
      );
      if (!classUser || classUser.college_id !== callerCollegeId) {
        return res.status(403).json({ success: false, message: '只能查看本学院班级的工作流状态' });
      }
    }
    // school_admin 不限制

    const wf = await getOrCreateWorkflow(semester_id, class_name);
    res.json({ success: true, data: wf });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// GET /api/workflow/overview?semester_id=
// 工作流总览（按角色返回对应范围的班级进度列表）
router.get('/overview', async (req, res) => {
  try {
    const { semester_id } = req.query;
    if (!semester_id) return res.status(400).json({ success: false, message: '缺少 semester_id' });
    const role = req.user.role;
    let classes = [];

    // 安全修复：student 角色无权查看工作流总览，直接返回空
    if (role === 'student') {
      return res.json({ success: true, data: [] });
    } else if (role === 'class_committee') {
      classes = [req.user.class_name];
    } else if (role === 'counselor') {
      const [rows] = await pool.query(
        'SELECT class_name FROM counselor_classes WHERE counselor_id=?', [req.user.id]
      );
      classes = rows.map(r => r.class_name);
    } else if (role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const colId = caller?.college_id ?? req.user.college_id;
      const [rows] = await pool.query(
        'SELECT DISTINCT class_name FROM users WHERE college_id=? AND class_name IS NOT NULL AND class_name NOT IN (SELECT name FROM colleges)',
        [colId]
      );
      classes = rows.map(r => r.class_name);
    } else if (role === 'school_admin') {
      const [rows] = await pool.query(
        'SELECT DISTINCT class_name FROM users WHERE class_name IS NOT NULL AND class_name NOT IN (SELECT name FROM colleges)'
      );
      classes = rows.map(r => r.class_name);
    }

    if (!classes.length) return res.json({ success: true, data: [] });

    // 查询每个班的工作流状态 + 填报人数统计
    const placeholders = classes.map(() => '?').join(',');
    const [wfRows] = await pool.query(
      `SELECT ws.*,
              COUNT(DISTINCT u.id) AS total_students,
              COUNT(DISTINCT a.user_id) AS submitted_students
       FROM (SELECT ? AS semester_id, c.class_name
             FROM (SELECT ? AS class_name ${classes.slice(1).map(() => 'UNION ALL SELECT ?').join(' ')}) c
            ) base
       LEFT JOIN workflow_states ws ON ws.semester_id = base.semester_id AND ws.class_name = base.class_name
       LEFT JOIN users u ON u.class_name = base.class_name AND u.role = 'student'
       LEFT JOIN applications a ON a.semester_id = base.semester_id AND a.user_id = u.id
       GROUP BY base.class_name`,
      [semester_id, ...classes]
    );

    // 直接用简单查询替代复杂子查询
    const result = await Promise.all(classes.map(async (class_name) => {
      const wf = await getOrCreateWorkflow(semester_id, class_name);
      const [[{ total_students }]] = await pool.query(
        'SELECT COUNT(*) AS total_students FROM users WHERE class_name=? AND role="student"',
        [class_name]
      );
      const [[{ submitted_students }]] = await pool.query(
        'SELECT COUNT(DISTINCT user_id) AS submitted_students FROM applications WHERE semester_id=? AND user_id IN (SELECT id FROM users WHERE class_name=? AND role="student")',
        [semester_id, class_name]
      );
      return { ...wf, class_name, total_students, submitted_students };
    }));

    res.json({ success: true, data: result });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/workflow/submit - 班委提交给辅导员
router.post('/submit', requireRole('class_committee'), async (req, res) => {
  try {
    const { semester_id } = req.body;
    if (!semester_id) return res.status(400).json({ success: false, message: '缺少 semester_id' });
    const class_name = req.user.class_name;
    const wf = await getOrCreateWorkflow(semester_id, class_name);
    if (wf.stage !== 'student_filling') {
      return res.status(400).json({ success: false, message: `当前阶段为「${wf.stage}」，无法重复提交` });
    }
    await pool.query(
      'UPDATE workflow_states SET stage="class_submitted", returned_to=NULL, return_reason=NULL, returned_by=NULL, returned_at=NULL WHERE semester_id=? AND class_name=?',
      [semester_id, class_name]
    );
    res.json({ success: true, message: '已提交给辅导员' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/workflow/counselor-confirm - 辅导员确认提交给院学工办
router.post('/counselor-confirm', requireRole('counselor'), async (req, res) => {
  try {
    const { semester_id, class_name } = req.body;
    if (!semester_id || !class_name) return res.status(400).json({ success: false, message: '缺少参数' });
    // 验证该班在辅导员管辖范围内
    const [[cc]] = await pool.query(
      'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
      [req.user.id, class_name]
    );
    if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });
    const wf = await getOrCreateWorkflow(semester_id, class_name);
    if (wf.stage !== 'class_submitted') {
      return res.status(400).json({ success: false, message: `当前阶段为「${wf.stage}」，班委尚未提交` });
    }
    await pool.query(
      'UPDATE workflow_states SET stage="counselor_confirmed", returned_to=NULL, return_reason=NULL, returned_by=NULL, returned_at=NULL WHERE semester_id=? AND class_name=?',
      [semester_id, class_name]
    );
    res.json({ success: true, message: '已确认，提交给院学工办' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/workflow/college-submit - 院学工办提交给校学工办
router.post('/college-submit', requireRole('college_admin'), async (req, res) => {
  try {
    const { semester_id, class_name } = req.body;
    if (!semester_id || !class_name) return res.status(400).json({ success: false, message: '缺少参数' });
    // 验证该班级属于本学院
    const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
    const [[classUser]] = await pool.query(
      'SELECT college_id FROM users WHERE class_name=? AND college_id IS NOT NULL LIMIT 1', [class_name]
    );
    if (!classUser || classUser.college_id !== caller.college_id) {
      return res.status(403).json({ success: false, message: '该班级不属于本学院' });
    }
    const wf = await getOrCreateWorkflow(semester_id, class_name);
    if (wf.stage !== 'counselor_confirmed') {
      return res.status(400).json({ success: false, message: `当前阶段为「${wf.stage}」，辅导员尚未确认` });
    }
    await pool.query(
      'UPDATE workflow_states SET stage="college_submitted", returned_to=NULL, return_reason=NULL, returned_by=NULL, returned_at=NULL WHERE semester_id=? AND class_name=?',
      [semester_id, class_name]
    );
    res.json({ success: true, message: '已提交给校学工办' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/workflow/return - 退回（各级均可退回给上一级）
// body: { semester_id, class_name, return_reason }
router.post('/return', requireRole('school_admin', 'college_admin', 'counselor'), async (req, res) => {
  try {
    const { semester_id, class_name, return_reason } = req.body;
    if (!semester_id || !class_name || !return_reason) {
      return res.status(400).json({ success: false, message: '缺少参数（需提供退回原因）' });
    }
    const wf = await getOrCreateWorkflow(semester_id, class_name);
    const role = req.user.role;

    // 确定退回目标和允许的当前阶段
    const returnMap = {
      counselor:    { allowedStage: 'class_submitted',    returnTo: 'class',     newStage: 'student_filling' },
      college_admin:{ allowedStage: 'counselor_confirmed', returnTo: 'counselor', newStage: 'class_submitted' },
      school_admin: { allowedStage: 'college_submitted',  returnTo: 'college',   newStage: 'counselor_confirmed' },
    };
    const mapping = returnMap[role];
    if (!mapping) return res.status(403).json({ success: false, message: '当前角色无退回权限' });
    if (wf.stage !== mapping.allowedStage) {
      return res.status(400).json({ success: false, message: `当前阶段「${wf.stage}」不支持该退回操作` });
    }

    // 辅导员退回时需验证班级在其管辖范围
    if (role === 'counselor') {
      const [[cc]] = await pool.query(
        'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
        [req.user.id, class_name]
      );
      if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });
    }

    await pool.query(
      `UPDATE workflow_states SET stage=?, returned_to=?, return_reason=?, returned_by=?, returned_at=NOW()
       WHERE semester_id=? AND class_name=?`,
      [mapping.newStage, mapping.returnTo, return_reason, req.user.id, semester_id, class_name]
    );
    res.json({ success: true, message: `已退回给${mapping.returnTo === 'class' ? '班委' : mapping.returnTo === 'counselor' ? '辅导员' : '院学工办'}` });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
