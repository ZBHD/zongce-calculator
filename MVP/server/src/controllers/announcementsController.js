// GET /api/announcements
async function list(req, res) {
  try {
    const [rows] = await req.db.query(
      `SELECT * FROM announcements
       WHERE expires_at IS NULL OR expires_at > NOW()
       ORDER BY priority DESC, created_at DESC`
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/announcements
async function create(req, res) {
  try {
    const { title, content, priority = 'normal', expires_at } = req.body;
    if (!title || !content) {
      return res.status(400).json({ success: false, message: '标题和内容不能为空' });
    }
    const [result] = await req.db.query(
      'INSERT INTO announcements (title, content, priority, expires_at) VALUES (?, ?, ?, ?)',
      [title, content, priority, expires_at || null]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/announcements/:id
async function remove(req, res) {
  try {
    await req.db.query('DELETE FROM announcements WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/announcements/all — 管理端获取全部公告
async function listAll(req, res) {
  try {
    const [rows] = await req.db.query(
      'SELECT * FROM announcements ORDER BY priority DESC, created_at DESC'
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, remove, listAll };
