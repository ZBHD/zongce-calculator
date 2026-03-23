const pool = require('../config/db');
const bcrypt = require('bcryptjs');

// GET /api/users - 列表（支持筛选和分页）
async function list(req, res) {
  try {
    const { role, class_name, keyword, page = 1, pageSize = 20 } = req.query;
    const conditions = [];
    const values = [];
    if (role) { conditions.push('role = ?'); values.push(role); }
    if (class_name) { conditions.push('class_name = ?'); values.push(class_name); }
    if (keyword) { conditions.push('(name LIKE ? OR student_id LIKE ?)'); values.push(`%${keyword}%`, `%${keyword}%`); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM users ${where}`, values);
    const [rows] = await pool.query(
      `SELECT id, student_id, name, role, class_name, is_first_login, created_at FROM users ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...values, parseInt(pageSize), offset]
    );
    res.json({ success: true, data: rows, total, page: parseInt(page), pageSize: parseInt(pageSize) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/users/:id
async function get(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT id, student_id, name, role, class_name, is_first_login, created_at FROM users WHERE id = ?',
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '用户不存在' });
    res.json({ success: true, data: rows[0] });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/users - 创建用户（密码 bcrypt 哈希）
async function create(req, res) {
  try {
    const { student_id, name, role = 'student', class_name, password } = req.body;
    if (!student_id || !name || !password) {
      return res.status(400).json({ success: false, message: '学号、姓名、密码不能为空' });
    }
    const hashed = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      'INSERT INTO users (student_id, name, role, class_name, password) VALUES (?, ?, ?, ?, ?)',
      [student_id, name, role, class_name, hashed]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, message: '学号已存在' });
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/:id - 更新用户（密码如传入则哈希）
async function update(req, res) {
  try {
    const { name, role, class_name, password, is_first_login } = req.body;
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (role !== undefined) { fields.push('role = ?'); values.push(role); }
    if (class_name !== undefined) { fields.push('class_name = ?'); values.push(class_name); }
    if (password !== undefined) {
      const hashed = await bcrypt.hash(password, 10);
      fields.push('password = ?'); values.push(hashed);
    }
    if (is_first_login !== undefined) { fields.push('is_first_login = ?'); values.push(is_first_login); }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/users/:id（若有申报记录则拒绝）
async function remove(req, res) {
  try {
    const [[{ cnt }]] = await pool.query(
      'SELECT COUNT(*) AS cnt FROM applications WHERE user_id = ?', [req.params.id]
    );
    if (cnt > 0) {
      return res.status(400).json({ success: false, message: '该用户有申报记录，无法删除' });
    }
    await pool.query('DELETE FROM users WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/users/batch - 批量导入
async function batchImport(req, res) {
  const { users } = req.body;
  if (!Array.isArray(users) || users.length === 0) {
    return res.status(400).json({ success: false, message: 'users 数组不能为空' });
  }
  if (users.length > 500) {
    return res.status(400).json({ success: false, message: '单次批量导入不能超过500条' });
  }
  let created = 0, skipped = 0;
  const errors = [];
  for (const u of users) {
    const { student_id, name, role = 'student', class_name, password } = u;
    if (!student_id || !name || !password) {
      errors.push({ student_id, reason: '学号、姓名、密码不能为空' });
      continue;
    }
    try {
      const hashed = await bcrypt.hash(password, 10);
      await pool.query(
        'INSERT INTO users (student_id, name, role, class_name, password) VALUES (?, ?, ?, ?, ?)',
        [student_id, name, role, class_name, hashed]
      );
      created++;
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') { skipped++; }
      else { errors.push({ student_id, reason: e.message }); }
    }
  }
  res.json({ success: true, created, skipped, errors });
}

// GET /api/users/classes
async function getClasses(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT DISTINCT class_name FROM users WHERE class_name IS NOT NULL AND class_name != \'\' ORDER BY class_name ASC'
    );
    res.json({ success: true, data: rows.map(r => r.class_name) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, get, create, update, remove, batchImport, getClasses };
