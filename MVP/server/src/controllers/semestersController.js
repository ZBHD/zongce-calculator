// GET /api/semesters
async function list(req, res) {
  try {
    const [rows] = await req.db.query('SELECT * FROM semesters ORDER BY created_at DESC');
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/semesters
async function create(req, res) {
  try {
    const { name, start_date, end_date, submit_deadline } = req.body;
    if (!name) return res.status(400).json({ success: false, message: '学期名称不能为空' });
    const [result] = await req.db.query(
      'INSERT INTO semesters (name, start_date, end_date, submit_deadline) VALUES (?, ?, ?, ?)',
      [name, start_date || null, end_date || null, submit_deadline || null]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/semesters/:id
async function update(req, res) {
  try {
    const { name, start_date, end_date, submit_deadline, is_active } = req.body;
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (start_date !== undefined) { fields.push('start_date = ?'); values.push(start_date); }
    if (end_date !== undefined) { fields.push('end_date = ?'); values.push(end_date); }
    if (submit_deadline !== undefined) { fields.push('submit_deadline = ?'); values.push(submit_deadline); }
    if (is_active !== undefined) {
      // 激活时先停用其他学期
      if (is_active) {
        await req.db.query('UPDATE semesters SET is_active = 0');
      }
      fields.push('is_active = ?'); values.push(is_active);
    }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await req.db.query(`UPDATE semesters SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/semesters/:id
async function remove(req, res) {
  try {
    await req.db.query('DELETE FROM semesters WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/semesters/active
async function active(req, res) {
  try {
    const [[row]] = await req.db.query('SELECT * FROM semesters WHERE is_active = 1 LIMIT 1');
    res.json({ success: true, data: row || null });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, update, remove, active };
