// GET /api/appeals - 申诉列表
async function list(req, res) {
  try {
    const { status } = req.query;
    const conditions = [];
    const values = [];

    if (req.user.role === 'student') {
      conditions.push('ap.user_id = ?');
      values.push(req.user.id);
    }
    if (status) { conditions.push('ap.status = ?'); values.push(status); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const [rows] = await req.db.query(
      `SELECT ap.*, a.metric_id, m.name AS metric_name, s.name AS student_name, s.student_id
       FROM appeals ap
       JOIN applications a ON ap.application_id = a.id
       JOIN metrics m ON a.metric_id = m.id
       JOIN students s ON ap.user_id = s.id
       ${where}
       ORDER BY ap.created_at DESC`,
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
    if (!application_id || !reason) {
      return res.status(400).json({ success: false, message: '申请ID和申诉理由不能为空' });
    }

    const [[app]] = await req.db.query('SELECT status FROM applications WHERE id = ?', [application_id]);
    if (!app) return res.status(404).json({ success: false, message: '申报不存在' });
    if (app.status !== 'rejected') {
      return res.status(400).json({ success: false, message: '只能对已驳回的申报提出申诉' });
    }

    // 更新申报状态为 appealing
    await req.db.query('UPDATE applications SET status = ? WHERE id = ?', ['appealing', application_id]);

    const [result] = await req.db.query(
      'INSERT INTO appeals (application_id, user_id, reason, attachment_urls) VALUES (?, ?, ?, ?)',
      [application_id, req.user.id, reason, attachment_urls ? JSON.stringify(attachment_urls) : null]
    );

    await req.db.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_type) VALUES (?, ?, ?, ?)',
      [application_id, 'appealing', reason, 'student']
    );

    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/appeals/:id - 处理申诉
async function handle(req, res) {
  try {
    const { status, handler_remark } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: '无效的状态' });
    }

    const [[appeal]] = await req.db.query('SELECT * FROM appeals WHERE id = ?', [req.params.id]);
    if (!appeal) return res.status(404).json({ success: false, message: '申诉不存在' });

    await req.db.query(
      'UPDATE appeals SET status = ?, handler_remark = ?, handled_at = NOW() WHERE id = ?',
      [status, handler_remark || null, req.params.id]
    );

    // 更新对应申报状态
    const newAppStatus = status === 'approved' ? 'approved' : 'rejected';
    const score_approved = status === 'approved' ? null : 0; // approved 时由班委重新审核
    await req.db.query(
      'UPDATE applications SET status = ?, review_remark = ? WHERE id = ?',
      [newAppStatus, handler_remark || null, appeal.application_id]
    );

    await req.db.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_type) VALUES (?, ?, ?, ?)',
      [appeal.application_id, `appeal_${status}`, handler_remark || null, 'committee']
    );

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, handle };
