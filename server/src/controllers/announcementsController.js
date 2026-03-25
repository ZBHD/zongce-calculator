const pool = require('../config/db');

// 模块加载时自动建表
pool.query(`
  CREATE TABLE IF NOT EXISTS announcements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(100) NOT NULL,
    content TEXT NOT NULL,
    priority ENUM('normal','urgent') DEFAULT 'normal',
    created_by INT,
    expires_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`).catch(err => console.error('[announcements] 建表失败:', err));

// GET /api/announcements — 公开，返回未过期公告
async function list(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM announcements
       WHERE expires_at IS NULL OR expires_at > NOW()
       ORDER BY priority DESC, created_at DESC`
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/announcements — 需要 admin
async function create(req, res) {
  const { title, content, priority, expires_at } = req.body;
  if (!title || !content) {
    return res.status(400).json({ success: false, message: '标题和内容不能为空' });
  }
  try {
    const [result] = await pool.query(
      'INSERT INTO announcements (title, content, priority, created_by, expires_at) VALUES (?, ?, ?, ?, ?)',
      [title, content, priority || 'normal', req.user.id, expires_at || null]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/announcements/:id — 需要 admin
async function remove(req, res) {
  try {
    await pool.query('DELETE FROM announcements WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, create, remove };
