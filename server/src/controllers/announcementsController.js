const pool = require('../config/db');

// 模块加载时自动建表 + 迁移新字段
async function initTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(100) NOT NULL,
        content TEXT NOT NULL,
        priority ENUM('normal','urgent') DEFAULT 'normal',
        created_by INT,
        expires_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // 逐个迁移，忽略已存在错误（1060 = Duplicate column name）
    const migrations = [
      `ALTER TABLE announcements ADD COLUMN starts_at DATETIME NULL`,
      `ALTER TABLE announcements ADD COLUMN target_role VARCHAR(50) NULL DEFAULT 'all'`,
      `ALTER TABLE announcements ADD COLUMN target_class VARCHAR(100) NULL`,
    ];
    for (const sql of migrations) {
      try { await pool.query(sql); console.log('[announcements] 迁移成功:', sql.slice(0, 50)); }
      catch (e) { if (e.errno !== 1060) console.error('[announcements] 迁移失败:', e.message); }
    }
    console.log('[announcements] 表初始化完成');
  } catch (err) {
    console.error('[announcements] 建表失败:', err);
  }
}
initTable();

// GET /api/announcements — 公开，返回有效公告（按调用者角色/班级过滤）
async function list(req, res) {
  try {
    const { role, class: cls } = req.query;
    const adminRoles = ['school_admin', 'college_admin', 'counselor', 'class_committee'];
    let where = 'WHERE (expires_at IS NULL OR expires_at > NOW()) AND (starts_at IS NULL OR starts_at <= NOW())';
    const params = [];
    if (role) {
      if (adminRoles.includes(role)) {
        where += ' AND (target_role IS NULL OR target_role = \'all\' OR target_role = ? OR target_role = \'admin\')';
      } else {
        where += ' AND (target_role IS NULL OR target_role = \'all\' OR target_role = ?)';
      }
      params.push(role);
    }
    if (cls) {
      where += ' AND (target_class IS NULL OR target_class = ?)';
      params.push(cls);
    }
    const [rows] = await pool.query(
      `SELECT a.id, a.title, a.content, a.priority,
              COALESCE(a.target_role, 'all') as target_role,
              a.target_class, a.starts_at, a.expires_at, a.created_at,
              u.name as creator_name
       FROM announcements a
       LEFT JOIN users u ON a.created_by = u.id
       ${where}
       ORDER BY a.priority DESC, a.created_at DESC`,
      params
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/announcements/all — admin 查看全部（含已过期）
async function listAll(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT a.id, a.title, a.content, a.priority,
              COALESCE(a.target_role, 'all') as target_role,
              a.target_class, a.starts_at, a.expires_at, a.created_at,
              u.name as creator_name
       FROM announcements a
       LEFT JOIN users u ON a.created_by = u.id
       ORDER BY a.created_at DESC`
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/announcements — 需要 admin/class_committee
async function create(req, res) {
  const { title, content, priority, starts_at, expires_at, target_role, target_class } = req.body;
  if (!title || !content) {
    return res.status(400).json({ success: false, message: '标题和内容不能为空' });
  }
  try {
    const [result] = await pool.query(
      `INSERT INTO announcements
       (title, content, priority, created_by, starts_at, expires_at, target_role, target_class)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        content,
        priority || 'normal',
        req.user.id,
        starts_at || null,
        expires_at || null,
        target_role || 'all',
        target_class || null
      ]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/announcements/:id — 需要 admin/class_committee
async function remove(req, res) {
  try {
    const [[ann]] = await pool.query('SELECT created_by FROM announcements WHERE id=?', [req.params.id]);
    if (!ann) return res.status(404).json({ success: false, message: '公告不存在' });
    // school_admin 可删任意公告，其他角色只能删自己发布的
    if (req.user.role !== 'school_admin' && String(ann.created_by) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: '只能删除自己发布的公告' });
    }
    await pool.query('DELETE FROM announcements WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, listAll, create, remove };
