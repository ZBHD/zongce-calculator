const pool = require('../config/db');
const { validateSingleAwardScore, validateAttachments, canTransitionStatus, applyCumulativeCaps } = require('../services/applicationRules');
const { recordAudit } = require('../services/auditLogger');

const HANDLER_ROLES = ['school_admin', 'college_admin', 'counselor', 'class_committee'];

function scoreMessage(result) {
  const messages = {
    score_not_finite: '批准分值必须是有限数字',
    score_below_min: '批准分值低于允许下限',
    score_above_max: '批准分值超过指标上限',
    metric_max_invalid: '指标上限配置无效',
  };
  return messages[result.reason] || '批准分值无效';
}

async function ownedUploads(conn, userId, urls) {
  if (!urls.length) return true;
  const names = urls.map(url => url.slice('/uploads/'.length));
  const placeholders = names.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT filename FROM file_uploads WHERE user_id=? AND filename IN (${placeholders})`,
    [userId, ...names]
  );
  return rows.length === names.length;
}

async function handlerCanAccess(conn, handler, target) {
  // 只有班委能处理申诉 —— 与申报审批是同一条职责链。校级、院级、辅导员都不参与
  // 逐条审批，自然也不该有复核申诉、改写分值的入口。
  if (handler.role !== 'class_committee') return false;
  if (String(handler.id) === String(target.user_id)) return false;
  const sameCollege = handler.college_id == null
    ? target.college_id == null
    : (target.college_id != null && String(handler.college_id) === String(target.college_id));
  return Boolean(handler.class_name && handler.class_name === target.class_name && sameCollege);
}

// GET /api/appeals?user_id=&status=
async function list(req, res) {
  try {
    const { user_id, status } = req.query;
    const conditions = [];
    const values = [];
    if (req.user.role === 'student') {
      conditions.push('ap.user_id = ?'); values.push(req.user.id);
    } else if (user_id) {
      conditions.push('ap.user_id = ?'); values.push(user_id);
    }
    if (req.user.role === 'class_committee') {
      conditions.push('u.class_name = ?'); values.push(req.user.class_name || '');
      if (req.user.college_id != null) {
        conditions.push('u.college_id = ?'); values.push(req.user.college_id);
      } else {
        conditions.push('u.college_id IS NULL');
      }
    } else if (req.user.role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      conditions.push('u.college_id = ?'); values.push(caller?.college_id ?? -1);
    } else if (req.user.role === 'counselor') {
      const [classes] = await pool.query(
        'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [req.user.id]
      );
      if (!classes.length) conditions.push('1=0');
      else {
        const pairs = classes.map(() => '(u.class_name=? AND (u.college_id=? OR ? IS NULL))').join(' OR ');
        conditions.push(`(${pairs})`);
        for (const row of classes) values.push(row.class_name, row.college_id, row.college_id);
      }
    } else if (!HANDLER_ROLES.includes(req.user.role)) {
      conditions.push('1=0');
    }
    if (status) { conditions.push('ap.status = ?'); values.push(status); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const [rows] = await pool.query(
      `SELECT ap.*, u.name AS student_name, u.class_name, u.college_id,
              m.name AS metric_name
       FROM appeals ap
       JOIN users u ON ap.user_id = u.id
       JOIN applications a ON ap.application_id = a.id
       JOIN metrics m ON a.metric_id = m.id
       ${where} ORDER BY ap.created_at DESC`,
      values
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/appeals - 提交申诉
async function create(req, res) {
  let conn;
  try {
    // 同申报：班委也是学生，被驳回后同样需要申诉；user_id 固定为本人。
    if (!['student', 'class_committee'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: '仅学生与班委可提交申诉' });
    }
    const { application_id, reason } = req.body;
    let attachmentUrls = req.body.attachment_urls;
    if (typeof attachmentUrls === 'string') {
      try { attachmentUrls = JSON.parse(attachmentUrls); } catch {
        return res.status(400).json({ success: false, message: '附件参数格式无效' });
      }
    }
    if (!application_id || typeof reason !== 'string' || reason.trim().length < 10 || reason.trim().length > 500) {
      return res.status(400).json({ success: false, message: '申诉理由需为10至500字' });
    }
    const attachmentCheck = validateAttachments(attachmentUrls);
    if (!attachmentCheck.ok) return res.status(400).json({ success: false, message: '附件路径无效' });
    attachmentUrls = attachmentCheck.value;

    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[app]] = await conn.query(
      `SELECT a.id, a.user_id, a.status, a.semester_id,
              u.class_name, u.college_id, s.is_archived,
              ws.stage AS workflow_stage
       FROM applications a
       JOIN users u ON u.id=a.user_id
       JOIN semesters s ON s.id=a.semester_id
       LEFT JOIN workflow_states ws ON ws.semester_id=a.semester_id
         AND ws.class_name=u.class_name AND (ws.college_id <=> u.college_id)
       WHERE a.id=? FOR UPDATE`,
      [application_id]
    );
    if (!app) { await conn.rollback(); conn.release(); conn = null; return res.status(404).json({ success: false, message: '申请不存在' }); }
    if (String(app.user_id) !== String(req.user.id)) {
      await conn.rollback(); conn.release(); conn = null; return res.status(403).json({ success: false, message: '权限不足' });
    }
    if (app.is_archived) {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '归档学期不可申诉' });
    }
    if (app.workflow_stage && app.workflow_stage !== 'student_filling') {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '当前班级工作流已提交或锁定，不可提交申诉' });
    }
    if (!canTransitionStatus(app.status, 'appealing')) {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '当前状态不可申诉' });
    }
    const [[countRow]] = await conn.query(
      'SELECT COUNT(*) AS count FROM appeals WHERE application_id=?', [application_id]
    );
    if (Number(countRow.count) >= 2) {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '已达到申诉上限' });
    }
    if (!(await ownedUploads(conn, req.user.id, attachmentUrls))) {
      await conn.rollback(); conn.release(); conn = null; return res.status(403).json({ success: false, message: '附件不存在或不属于当前用户' });
    }
    const [result] = await conn.query(
      'INSERT INTO appeals (application_id, user_id, reason, attachment_urls) VALUES (?,?,?,?)',
      [application_id, req.user.id, reason.trim(), attachmentUrls.length ? JSON.stringify(attachmentUrls) : null]
    );
    await conn.query('UPDATE applications SET status="appealing" WHERE id=?', [application_id]);
    await conn.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
      [application_id, 'appealing', reason.trim(), req.user.id]
    );
    await recordAudit('appeal.created', req, {
      application_id, attachment_count: attachmentUrls.length,
    }, { db: conn, targetType: 'appeal', targetId: result.insertId });
    await conn.commit();
    conn.release(); conn = null;
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    if (conn) { await conn.rollback().catch(() => {}); conn.release(); }
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/appeals/:id/handle - 管理员处理申诉
async function handle(req, res) {
  let conn;
  try {
    const { status, handler_remark, score_approved: requestedScore } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'status 必须为 approved 或 rejected' });
    }
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[appeal]] = await conn.query(
      `SELECT ap.id, ap.status AS appeal_status, ap.application_id,
              a.status AS app_status, a.score_claimed, a.metric_id,
              a.user_id, a.semester_id,
              u.class_name, u.college_id, m.name AS metric_name, m.max_score, m.is_deduction,
              s.is_archived, ws.stage AS workflow_stage
       FROM appeals ap
       JOIN applications a ON a.id=ap.application_id
       JOIN users u ON u.id=a.user_id
       JOIN metrics m ON m.id=a.metric_id
       JOIN semesters s ON s.id=a.semester_id
       LEFT JOIN workflow_states ws ON ws.semester_id=a.semester_id
         AND ws.class_name=u.class_name AND (ws.college_id <=> u.college_id)
       WHERE ap.id=? FOR UPDATE`,
      [req.params.id]
    );
    if (!appeal) { await conn.rollback(); conn.release(); conn = null; return res.status(404).json({ success: false, message: '申诉不存在' }); }
    if (appeal.appeal_status !== 'pending' || appeal.app_status !== 'appealing') {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '该申诉已处理或状态不一致' });
    }
    if (appeal.is_archived) {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '归档学期不可处理申诉' });
    }
    if (appeal.workflow_stage && appeal.workflow_stage !== 'student_filling') {
      await conn.rollback(); conn.release(); conn = null; return res.status(409).json({ success: false, message: '当前班级工作流已提交或锁定，不可处理申诉' });
    }
    if (String(appeal.user_id) === String(req.user.id)) {
      await conn.rollback(); conn.release(); conn = null; return res.status(403).json({ success: false, message: '不能处理自己提交的申诉' });
    }
    if (!(await handlerCanAccess(conn, req.user, appeal))) {
      await conn.rollback(); conn.release(); conn = null; return res.status(403).json({ success: false, message: '无权处理该申诉' });
    }

    let approvedScore = null;
    let cappingWarnings = [];
    if (status === 'approved') {
      approvedScore = requestedScore === undefined || requestedScore === null || requestedScore === ''
        ? appeal.score_claimed : requestedScore;
      const scoreCheck = validateSingleAwardScore(approvedScore, {
        maxScore: appeal.max_score,
        isDeduction: Boolean(appeal.is_deduction),
      });
      if (!scoreCheck.ok) {
        await conn.rollback(); conn.release(); conn = null;
        return res.status(400).json({ success: false, message: scoreMessage(scoreCheck) });
      }
      approvedScore = scoreCheck.value;
      const claimed = Number(appeal.score_claimed);
      const invalidDirection = appeal.is_deduction ? approvedScore < claimed : approvedScore > claimed;
      if (Number.isFinite(claimed) && invalidDirection) {
        await conn.rollback(); conn.release(); conn = null;
        return res.status(400).json({ success: false, message: '批准分值不能超过学生申报分值' });
      }

      // 累加上限裁剪。申诉此前完全跳过这一步：学生只要刻意被驳回一次、再申诉「批准」，
      // 就能把同一二级分类顶穿上限（甚至顶穿一级大类）。这里改用与审批路径完全相同的
      // applicationRules.applyCumulativeCaps。
      //
      // 分类名单独查、用 LEFT JOIN：主查询里若直接 INNER JOIN 分类表，遇到没有父级分类
      // 的指标会整条申诉查不出来，变成误报 404。
      const [catRows] = await conn.query(
        `SELECT mc2.name AS cat2_name, mc1.name AS cat1_name
         FROM applications a
         JOIN metrics m ON a.metric_id = m.id
         JOIN metric_categories mc2 ON m.category_id = mc2.id
         LEFT JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
         WHERE a.id = ?`,
        [appeal.application_id],
      );
      if (catRows.length) {
        const capped = await applyCumulativeCaps(conn, {
          userId: appeal.user_id,
          semesterId: appeal.semester_id,
          applicationId: appeal.application_id,
          cat2Name: catRows[0].cat2_name,
          cat1Name: catRows[0].cat1_name,
          score: approvedScore,
          metricId: appeal.metric_id,
          metricName: appeal.metric_name,
          metricMaxScore: appeal.max_score,
          isDeduction: Boolean(appeal.is_deduction),
        });
        approvedScore = capped.score;
        cappingWarnings = capped.warnings;
      }
    }
    await conn.query(
      'UPDATE appeals SET status=?, handler_remark=?, handler_id=?, handled_at=NOW() WHERE id=?',
      [status, handler_remark || null, req.user.id, req.params.id]
    );
    const appStatus = status === 'approved' ? 'approved' : 'rejected';
    await conn.query(
      'UPDATE applications SET status=?, score_approved=?, reviewer_id=?, reviewed_at=NOW(), review_remark=? WHERE id=?',
      [appStatus, approvedScore, req.user.id, handler_remark || null, appeal.application_id]
    );
    await conn.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
      [appeal.application_id, appStatus, handler_remark || null, req.user.id]
    );
    await recordAudit('appeal.handled', req, {
      application_id: appeal.application_id, status,
      application_status: appStatus, score_approved: approvedScore,
      warnings: cappingWarnings,
    }, { db: conn, targetType: 'appeal', targetId: req.params.id });
    await conn.commit();
    conn.release(); conn = null;
    // 把自动裁剪结果一并返回，处理人才能看到「批准的分被上限削掉了多少」
    res.json({ success: true, score_approved: approvedScore, warnings: cappingWarnings });
  } catch (e) {
    if (conn) { await conn.rollback().catch(() => {}); conn.release(); }
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, handle };
