const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const XLSX = require('xlsx');
const { findStudentSlot, getPoolBySlotId } = require('../config/dbManager');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES = '7d';
const DEFAULT_PASSWORD = 'Zongce@123';

function signStudentToken(student, slotId) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    { id: student.id, student_id: student.student_id, role: 'student', slot_id: slotId, jti },
    JWT_SECRET,
    { algorithm: 'HS256', issuer: 'zongce-server', expiresIn: JWT_EXPIRES }
  );
}

// POST /api/student/login
async function login(req, res) {
  try {
    const { student_id, password } = req.body;
    if (!student_id || !password) {
      return res.status(400).json({ success: false, message: '请输入学号和密码' });
    }

    // 通过学号自动查找所属 slot 数据库
    const slotId = await findStudentSlot(student_id);
    if (!slotId) {
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    const db = await getPoolBySlotId(slotId);
    if (!db) {
      return res.status(500).json({ success: false, message: '数据库连接失败' });
    }

    const [[student]] = await db.query(
      'SELECT * FROM students WHERE student_id = ?', [student_id]
    );
    if (!student) {
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    const valid = await bcrypt.compare(password, student.password);
    if (!valid) {
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    const token = signStudentToken(student, slotId);

    res.json({
      success: true,
      is_first_login: student.is_first_login === 1,
      token,
      user: {
        id: student.id,
        student_id: student.student_id,
        name: student.name,
        role: 'student',
        is_first_login: student.is_first_login === 1,
      },
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/student/change-password
async function changePassword(req, res) {
  try {
    const studentId = req.user?.id;
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) {
      return res.status(400).json({ success: false, message: '请填写完整信息' });
    }
    if (new_password.length < 8) {
      return res.status(400).json({ success: false, message: '密码不能少于8位' });
    }
    const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).*$/;
    if (!pwdRegex.test(new_password)) {
      return res.status(400).json({ success: false, message: '密码必须包含大写字母、小写字母和特殊字符' });
    }

    const [[student]] = await req.db.query('SELECT * FROM students WHERE id = ?', [studentId]);
    if (!student) return res.status(404).json({ success: false, message: '用户不存在' });

    const valid = await bcrypt.compare(old_password, student.password);
    if (!valid) return res.status(401).json({ success: false, message: '旧密码错误' });

    const hashed = await bcrypt.hash(new_password, 10);
    await req.db.query('UPDATE students SET password = ?, is_first_login = 0 WHERE id = ?', [hashed, studentId]);

    const token = signStudentToken({ ...student, is_first_login: 0 }, req.user.slot_id);
    res.json({ success: true, message: '密码修改成功', token });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/students - 学生列表
async function list(req, res) {
  try {
    const { keyword, page = 1, pageSize = 50 } = req.query;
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

    res.json({ success: true, data: rows, total, page: parseInt(page), pageSize: parseInt(pageSize) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/students/import - Excel 批量导入
async function batchImport(req, res) {
  try {
    const { students } = req.body;
    if (!Array.isArray(students) || students.length === 0) {
      return res.status(400).json({ success: false, message: '学生列表不能为空' });
    }
    if (students.length > 500) {
      return res.status(400).json({ success: false, message: '单次导入不能超过500条' });
    }

    const defaultPwd = await bcrypt.hash(DEFAULT_PASSWORD, 10);
    let created = 0, skipped = 0;
    const errors = [];

    for (const s of students) {
      const { student_id, name } = s;
      if (!student_id || !name) {
        errors.push({ student_id, reason: '学号或姓名为空' });
        continue;
      }
      try {
        await req.db.query(
          'INSERT INTO students (student_id, name, password) VALUES (?, ?, ?)',
          [student_id, name, defaultPwd]
        );
        created++;
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') skipped++;
        else errors.push({ student_id, reason: e.message });
      }
    }

    res.json({ success: true, created, skipped, errors, default_password: DEFAULT_PASSWORD });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/students/:id - 修改学生信息
async function update(req, res) {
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
}

// PUT /api/students/:id/reset-password - 重置密码
async function resetPassword(req, res) {
  try {
    const hashed = await bcrypt.hash(DEFAULT_PASSWORD, 10);
    await req.db.query(
      'UPDATE students SET password = ?, is_first_login = 1 WHERE id = ?',
      [hashed, req.params.id]
    );
    res.json({ success: true, default_password: DEFAULT_PASSWORD });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/students/:id
async function remove(req, res) {
  try {
    const [[{ cnt }]] = await req.db.query(
      'SELECT COUNT(*) AS cnt FROM applications WHERE user_id = ?', [req.params.id]
    );
    if (cnt > 0) {
      return res.status(400).json({ success: false, message: '该学生有申报记录，无法删除' });
    }
    await req.db.query('DELETE FROM students WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/students/batch-update - 批量修改
async function batchUpdate(req, res) {
  try {
    const { ids, name } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    if (name === undefined) {
      return res.status(400).json({ success: false, message: '至少提供一个修改字段' });
    }
    const placeholders = ids.map(() => '?').join(',');
    const [result] = await req.db.query(
      `UPDATE students SET name = ? WHERE id IN (${placeholders})`,
      [name, ...ids]
    );
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { login, changePassword, list, batchImport, update, resetPassword, remove, batchUpdate };
