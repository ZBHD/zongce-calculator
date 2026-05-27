const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');

// MVP users 路由 — 适配完整版 UserManage.vue 调用到 students 表
router.get('/', requireAuth, async (req, res) => {
  try {
    const { keyword, role, page = 1, pageSize = 50, archived } = req.query;
    const conditions = [];
    const values = [];

    if (keyword) {
      conditions.push('(name LIKE ? OR student_id LIKE ?)');
      values.push(`%${keyword}%`, `%${keyword}%`);
    }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const offset = (parseInt(page) - 1) * parseInt(pageSize);

    const [[{ total }]] = await req.db.query(`SELECT COUNT(*) AS total FROM students ${where}`, values);
    const [rows] = await req.db.query(
      `SELECT id, student_id, name, is_first_login, created_at FROM students ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...values, parseInt(pageSize), offset]
    );

    // 适配完整版 UserManage.vue 的字段格式
    const data = rows.map(r => ({
      id: r.id,
      student_id: r.student_id,
      name: r.name,
      role: 'student',
      class_name: null,
      is_first_login: r.is_first_login === 1,
      is_archived: false,
      created_at: r.created_at,
    }));

    res.json({ success: true, data, total, page: parseInt(page), pageSize: parseInt(pageSize) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.post('/', requireAuth, requireRole('class_committee'), async (req, res) => {
  try {
    const { student_id, name } = req.body;
    if (!student_id || !name) return res.status(400).json({ success: false, message: '学号和姓名不能为空' });
    const bcrypt = require('bcryptjs');
    const hashed = await bcrypt.hash('Zongce@123', 10);
    await req.db.query('INSERT INTO students (student_id, name, password) VALUES (?, ?, ?)', [student_id, name, hashed]);
    res.status(201).json({ success: true, message: '用户创建成功' });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, message: '学号已存在' });
    res.status(500).json({ success: false, message: e.message });
  }
});

router.put('/:id', requireAuth, async (req, res) => {
  try {
    const { name, student_id } = req.body;
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (student_id !== undefined) { fields.push('student_id = ?'); values.push(student_id); }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await req.db.query(`UPDATE students SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, message: '学号已存在' });
    res.status(500).json({ success: false, message: e.message });
  }
});

router.delete('/:id', requireAuth, requireRole('class_committee'), async (req, res) => {
  try {
    await req.db.query('DELETE FROM students WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.put('/batch-update', requireAuth, requireRole('class_committee'), async (req, res) => {
  try {
    const { ids, name } = req.body;
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ success: false, message: 'ids 不能为空' });
    const placeholders = ids.map(() => '?').join(',');
    const [result] = await req.db.query(`UPDATE students SET name = ? WHERE id IN (${placeholders})`, [name, ...ids]);
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.put('/batch-archive', requireAuth, async (req, res) => {
  res.json({ success: true });
});

router.put('/batch-restore', requireAuth, async (req, res) => {
  res.json({ success: true });
});

router.post('/batch', requireAuth, requireRole('class_committee'), async (req, res) => {
  try {
    const { users } = req.body;
    if (!Array.isArray(users) || !users.length) return res.status(400).json({ success: false, message: '列表不能为空' });
    const bcrypt = require('bcryptjs');
    const hashed = await bcrypt.hash('Zongce@123', 10);
    let created = 0, skipped = 0;
    const errors = [];
    for (const u of users) {
      const sid = u.student_id;
      const name = u.name;
      if (!sid || !name) { errors.push({ student_id: sid, reason: '学号或姓名为空' }); continue; }
      try {
        await req.db.query('INSERT INTO students (student_id, name, password) VALUES (?, ?, ?)', [sid, name, hashed]);
        created++;
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') skipped++;
        else errors.push({ student_id: sid, reason: e.message });
      }
    }
    res.json({ success: true, created, skipped, errors, default_password: 'Zongce@123' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
