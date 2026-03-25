const pool = require('../config/db');

// GET /api/appeals?user_id=&status=
async function list(req, res) {
  try {
    const { user_id, status } = req.query;
    const isAdmin = ['admin', 'class_committee'].includes(req.user.role);
    const conditions = [];
    const values = [];
    // 学生只能查自己的申诉
    if (!isAdmin) {
      conditions.push('ap.user_id = ?'); values.push(req.user.id);
    } else if (user_id) {
      conditions.push('ap.user_id = ?'); values.push(user_id);
    }
    if (status) { conditions.push('ap.status = ?'); values.push(status); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const [rows] = await pool.query(
      `SELECT ap.*, u.name AS student_name, m.name AS metric_name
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
  try {
    const { application_id, reason, attachment_urls } = req.body;
    const user_id = req.user.id;  // 从 JWT 取，防止伪造
    if (!application_id || !reason) {
      return res.status(400).json({ success: false, message: '缺少必填字段' });
    }
    // 校验申请归属
    const [apps] = await pool.query('SELECT user_id FROM applications WHERE id=?', [application_id]);
    if (!apps.length) return res.status(404).json({ success: false, message: '申请不存在' });
    if (apps[0].user_id !== user_id) return res.status(403).json({ success: false, message: '权限不足' });
    // 将原申请改为 appealing 状态
    await pool.query('UPDATE applications SET status="appealing" WHERE id=?', [application_id]);
    const [result] = await pool.query(
      'INSERT INTO appeals (application_id, user_id, reason, attachment_urls) VALUES (?,?,?,?)',
      [application_id, user_id, reason, attachment_urls ? JSON.stringify(attachment_urls) : null]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/appeals/:id/handle - 管理员处理申诉
async function handle(req, res) {
  try {
    const { status, handler_remark, score_approved } = req.body;
    const handler_id = req.user.id;  // 从 JWT 取，防止伪造
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'status 必须为 approved 或 rejected' });
    }
    const [appeals] = await pool.query('SELECT application_id FROM appeals WHERE id=?', [req.params.id]);
    if (!appeals.length) return res.status(404).json({ success: false, message: '申诉不存在' });
    await pool.query(
      'UPDATE appeals SET status=?, handler_remark=?, handler_id=?, handled_at=NOW() WHERE id=?',
      [status, handler_remark, handler_id, req.params.id]
    );
    // 同步更新申请状态
    const appStatus = status === 'approved' ? 'approved' : 'rejected';
    await pool.query(
      'UPDATE applications SET status=?, score_approved=? WHERE id=?',
      [appStatus, score_approved ?? null, appeals[0].application_id]
    );
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, handle };
