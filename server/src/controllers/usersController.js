const pool = require('../config/db');
const bcrypt = require('bcryptjs');

// GET /api/users - 列表（支持筛选和分页）
async function list(req, res) {
  try {
    const { role, class_name, keyword, grade, archived = '0', page = 1, pageSize = 20 } = req.query;
    const conditions = [];
    const values = [];

    // 归档过滤
    conditions.push('is_archived = ?');
    values.push(archived === '1' ? 1 : 0);

    // 数据范围过滤：根据操作者角色限制可见数据
    const callerRole = req.user.role;
    if (callerRole === 'class_committee') {
      // 班委只能看本班，从数据库重查防止旧 token 中 class_name 过期
      const [[caller]] = await pool.query('SELECT class_name FROM users WHERE id=?', [req.user.id]);
      const className = caller?.class_name ?? req.user.class_name;
      conditions.push('class_name = ?'); values.push(className);
    } else if (callerRole === 'counselor') {
      // 辅导员只能看管辖班级（从 counselor_classes 关联表查）
      const [ccRows] = await pool.query(
        'SELECT class_name FROM counselor_classes WHERE counselor_id = ?', [req.user.id]
      );
      if (!ccRows.length) return res.json({ success: true, data: [], total: 0, page: 1, pageSize: parseInt(pageSize) });
      const classNames = ccRows.map(r => r.class_name);
      conditions.push(`class_name IN (${classNames.map(() => '?').join(',')})`);
      values.push(...classNames);
    } else if (callerRole === 'college_admin') {
      // 从数据库重查，防止旧 token 中 college_id 缺失
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const colId = caller?.college_id ?? req.user.college_id;
      conditions.push('college_id = ?'); values.push(colId);
      // 院学工办只能看到本院的学生、班委、辅导员（不能看到其他管理员）
      conditions.push('role IN (?, ?, ?)'); values.push('student', 'class_committee', 'counselor');
    }
    // school_admin 不加范围限制，可看全部

    if (role) { conditions.push('role = ?'); values.push(role); }
    if (class_name) { conditions.push('class_name LIKE ?'); values.push(`%${class_name}%`); }
    if (grade) { conditions.push('class_name LIKE ?'); values.push(`${grade}级%`); }
    if (keyword) { conditions.push('(name LIKE ? OR student_id LIKE ?)'); values.push(`%${keyword}%`, `%${keyword}%`); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const offset = (parseInt(page) - 1) * parseInt(pageSize);
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM users ${where}`, values);
    const [rows] = await pool.query(
      `SELECT id, student_id, name, role, class_name, college_id, is_archived, created_at FROM users ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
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
      'SELECT id, student_id, name, role, class_name, college_id, created_at FROM users WHERE id = ?',
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '用户不存在' });
    const target = rows[0];
    const caller = req.user;
    if (String(target.id) !== String(caller.id)) {
      if (caller.role === 'student') {
        return res.status(403).json({ success: false, message: '权限不足' });
      } else if (caller.role === 'class_committee') {
        if (target.class_name !== caller.class_name) {
          return res.status(403).json({ success: false, message: '权限不足' });
        }
      } else if (caller.role === 'college_admin') {
        const [[callerRow]] = await pool.query('SELECT college_id FROM users WHERE id=?', [caller.id]);
        if (target.college_id !== callerRow?.college_id) {
          return res.status(403).json({ success: false, message: '权限不足' });
        }
      }
    }
    res.json({ success: true, data: target });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/users - 创建用户（密码 bcrypt 哈希）
async function create(req, res) {
  try {
    const { student_id, name, role = 'student', class_name, password } = req.body;
    const college_id = req.body.college_id ?? req.user.college_id ?? null;
    if (!student_id || !name || !password) {
      return res.status(400).json({ success: false, message: '学号、姓名、密码不能为空' });
    }
    const hashed = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      'INSERT INTO users (student_id, name, role, class_name, college_id, password) VALUES (?, ?, ?, ?, ?, ?)',
      [student_id, name, role, class_name, college_id, hashed]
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
    // college_admin 只能修改本学院用户
    if (req.user.role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const [[target]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.params.id]);
      if (!target) return res.status(404).json({ success: false, message: '用户不存在' });
      if (target.college_id !== caller.college_id) {
        return res.status(403).json({ success: false, message: '只能修改本学院用户' });
      }
    }
    const { name, role, class_name, password, is_first_login, college_id } = req.body;
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (role !== undefined) {
      const VALID_ROLES = ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin'];
      if (!VALID_ROLES.includes(role)) {
        return res.status(400).json({ success: false, message: '无效的角色值' });
      }
      if (req.user.role === 'college_admin' && !['student', 'class_committee'].includes(role)) {
        return res.status(403).json({ success: false, message: '无权设置该角色' });
      }
      fields.push('role = ?'); values.push(role);
    }
    if (class_name !== undefined) { fields.push('class_name = ?'); values.push(class_name); }
    if (college_id !== undefined) { fields.push('college_id = ?'); values.push(college_id); }
    if (password !== undefined) {
      const hashed = await bcrypt.hash(password, 10);
      fields.push('password = ?'); values.push(hashed);
    }
    if (is_first_login !== undefined) {
      if (req.user.role !== 'school_admin') {
        return res.status(403).json({ success: false, message: '无权修改此字段' });
      }
      fields.push('is_first_login = ?'); values.push(is_first_login);
    }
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
    const college_id = u.college_id ?? req.user.college_id ?? null;
    if (!student_id || !name || !password) {
      errors.push({ student_id, reason: '学号、姓名、密码不能为空' });
      continue;
    }
    // 角色白名单：按调用者角色限制可创建的角色
    const ALLOWED_ROLES_MAP = {
      school_admin: ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin'],
      college_admin: ['student', 'class_committee'],
    };
    const allowedRoles = ALLOWED_ROLES_MAP[req.user.role] || ['student'];
    if (!allowedRoles.includes(role)) {
      errors.push({ student_id, reason: `无权创建角色为 ${role} 的用户` });
      continue;
    }
    try {
      const hashed = await bcrypt.hash(password, 10);
      await pool.query(
        'INSERT INTO users (student_id, name, role, class_name, college_id, password) VALUES (?, ?, ?, ?, ?, ?)',
        [student_id, name, role, class_name, college_id, hashed]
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
    const callerRole = req.user.role;
    let sql = 'SELECT DISTINCT u.class_name FROM users u WHERE u.class_name IS NOT NULL AND u.class_name != \'\'';
    const values = [];
    if (callerRole === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const colId = caller?.college_id ?? req.user.college_id;
      sql += ' AND u.college_id = ?';
      values.push(colId);
    } else if (callerRole === 'counselor') {
      const [ccRows] = await pool.query(
        'SELECT class_name FROM counselor_classes WHERE counselor_id = ?', [req.user.id]
      );
      if (!ccRows.length) return res.json({ success: true, data: [] });
      const classNames = ccRows.map(r => r.class_name);
      sql += ` AND u.class_name IN (${classNames.map(() => '?').join(',')})`;
      values.push(...classNames);
    } else if (callerRole === 'class_committee') {
      sql += ' AND u.class_name = ?';
      values.push(req.user.class_name);
    } else {
      // student 等其他角色只返回自己班级
      if (req.user.class_name) {
        sql += ' AND u.class_name = ?';
        values.push(req.user.class_name);
      } else {
        return res.json({ success: true, data: [] });
      }
    }
    sql += ' ORDER BY class_name ASC';
    const [rows] = await pool.query(sql, values);
    res.json({ success: true, data: rows.map(r => r.class_name) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/batch-update - 批量修改角色/班级
async function batchUpdate(req, res) {
  try {
    const { ids, role, class_name } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    if (role === undefined && class_name === undefined) {
      return res.status(400).json({ success: false, message: '至少提供 role 或 class_name 之一' });
    }
    const VALID_ROLES = ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin'];
    if (role !== undefined && !VALID_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: '无效的角色值' });
    }
    const fields = [];
    const values = [];
    if (role !== undefined) { fields.push('role = ?'); values.push(role); }
    if (class_name !== undefined) { fields.push('class_name = ?'); values.push(class_name); }
    const placeholders = ids.map(() => '?').join(',');
    const [result] = await pool.query(
      `UPDATE users SET ${fields.join(', ')} WHERE id IN (${placeholders})`,
      [...values, ...ids]
    );
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/batch-archive - 批量归档
async function batchArchive(req, res) {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    const placeholders = ids.map(() => '?').join(',');
    const [result] = await pool.query(
      `UPDATE users SET is_archived = 1 WHERE id IN (${placeholders})`,
      ids
    );
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/batch-restore - 批量恢复
async function batchRestore(req, res) {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    const placeholders = ids.map(() => '?').join(',');
    const [result] = await pool.query(
      `UPDATE users SET is_archived = 0 WHERE id IN (${placeholders})`,
      ids
    );
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, get, create, update, remove, batchImport, getClasses, batchUpdate, batchArchive, batchRestore };
