// GET /api/applications - 申报列表
async function list(req, res) {
  try {
    const { status, semester_id, user_id } = req.query;
    const conditions = [];
    const values = [];

    // 学生只能看自己的
    if (req.user.role === 'student') {
      conditions.push('a.user_id = ?');
      values.push(req.user.id);
    } else if (user_id) {
      conditions.push('a.user_id = ?');
      values.push(user_id);
    }

    if (status) { conditions.push('a.status = ?'); values.push(status); }
    if (semester_id) { conditions.push('a.semester_id = ?'); values.push(semester_id); }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const [rows] = await req.db.query(
      `SELECT a.*, s.name AS student_name, s.student_id, m.name AS metric_name
       FROM applications a
       JOIN students s ON a.user_id = s.id
       JOIN metrics m ON a.metric_id = m.id
       ${where}
       ORDER BY a.created_at DESC`,
      values
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/applications - 提交申报
async function create(req, res) {
  try {
    const { semester_id, metric_id, score_claimed, remark, attachment_urls, extra_data } = req.body;
    if (!semester_id || !metric_id || score_claimed === undefined) {
      return res.status(400).json({ success: false, message: '参数不完整' });
    }

    // 分值校验
    const [[metric]] = await req.db.query('SELECT max_score FROM metrics WHERE id = ?', [metric_id]);
    if (metric && metric.max_score !== null && score_claimed > metric.max_score) {
      return res.status(400).json({ success: false, message: `分值不能超过 ${metric.max_score}` });
    }

    const userId = req.user.role === 'student' ? req.user.id : req.body.user_id;
    if (!userId) return res.status(400).json({ success: false, message: '缺少用户ID' });

    const [result] = await req.db.query(
      `INSERT INTO applications (user_id, semester_id, metric_id, score_claimed, remark, attachment_urls, extra_data)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [userId, semester_id, metric_id, score_claimed, remark || null, attachment_urls ? JSON.stringify(attachment_urls) : null, extra_data ? JSON.stringify(extra_data) : null]
    );

    // 记录日志
    await req.db.query(
      'INSERT INTO application_logs (application_id, status, operator_type) VALUES (?, ?, ?)',
      [result.insertId, 'pending', 'student']
    );

    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/applications/:id/review - 审核
async function review(req, res) {
  try {
    const { status, review_remark } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: '无效的审核状态' });
    }

    const [[app]] = await req.db.query('SELECT * FROM applications WHERE id = ?', [req.params.id]);
    if (!app) return res.status(404).json({ success: false, message: '申报不存在' });

    const score_approved = status === 'approved' ? app.score_claimed : 0;

    await req.db.query(
      'UPDATE applications SET status = ?, score_approved = ?, review_remark = ?, reviewed_at = NOW() WHERE id = ?',
      [status, score_approved, review_remark || null, req.params.id]
    );

    await req.db.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_type) VALUES (?, ?, ?, ?)',
      [req.params.id, status, review_remark || null, 'committee']
    );

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/applications/batch-review - 批量审核
async function batchReview(req, res) {
  try {
    const { ids, status, review_remark } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: '无效的审核状态' });
    }

    let affected = 0;
    for (const id of ids) {
      const [[app]] = await req.db.query('SELECT * FROM applications WHERE id = ?', [id]);
      if (!app) continue;

      const score_approved = status === 'approved' ? app.score_claimed : 0;
      await req.db.query(
        'UPDATE applications SET status = ?, score_approved = ?, review_remark = ?, reviewed_at = NOW() WHERE id = ?',
        [status, score_approved, review_remark || null, id]
      );
      await req.db.query(
        'INSERT INTO application_logs (application_id, status, comment, operator_type) VALUES (?, ?, ?, ?)',
        [id, status, review_remark || null, 'committee']
      );
      affected++;
    }

    res.json({ success: true, affected });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/applications/:id - 撤回
async function revoke(req, res) {
  try {
    const [[app]] = await req.db.query('SELECT status FROM applications WHERE id = ?', [req.params.id]);
    if (!app) return res.status(404).json({ success: false, message: '申报不存在' });
    if (app.status !== 'pending') {
      return res.status(400).json({ success: false, message: '只能撤回待审核的申报' });
    }
    await req.db.query('DELETE FROM applications WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, review, batchReview, revoke };
