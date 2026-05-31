const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const multer = require('multer');
const XLSX = require('xlsx');
const upload = multer({ storage: multer.memoryStorage() });

router.use(requireAuth);

// GET /api/counselor-classes - 查询辅导员-班级关联
// school_admin 可查全部，counselor 只能查自己，student/class_committee 只能查本班
router.get('/', async (req, res) => {
  try {
    const { counselor_id } = req.query;
    const conditions = [];
    const values = [];
    if (req.user.role === 'counselor') {
      conditions.push('cc.counselor_id = ?'); values.push(req.user.id);
    } else if (req.user.role === 'college_admin') {
      // 从数据库重查，防止旧 token 中 college_id 缺失
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const callerCollegeId = caller?.college_id ?? req.user.college_id;
      conditions.push('cc.college_id = ?'); values.push(callerCollegeId);
    } else if (req.user.role === 'student' || req.user.role === 'class_committee') {
      // 安全修复：学生和班委只能查看自己班级的辅导员信息
      if (req.user.class_name) {
        conditions.push('cc.class_name = ?'); values.push(req.user.class_name);
      } else {
        return res.json({ success: true, data: [] });
      }
    } else if (counselor_id) {
      conditions.push('cc.counselor_id = ?'); values.push(counselor_id);
    }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const [rows] = await pool.query(
      `SELECT cc.id, cc.counselor_id, u.name AS counselor_name, cc.class_name, cc.college_id,
              col.name AS college_name, cc.created_at
       FROM counselor_classes cc
       JOIN users u ON cc.counselor_id = u.id
       JOIN colleges col ON cc.college_id = col.id
       ${where} ORDER BY cc.counselor_id, cc.class_name`,
      values
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/counselor-classes - 新增单条关联（school_admin / college_admin）
router.post('/', requireRole('school_admin', 'college_admin'), async (req, res) => {
  try {
    const { counselor_id, class_name } = req.body;
    if (!counselor_id || !class_name) {
      return res.status(400).json({ success: false, message: '辅导员ID和班级名称不能为空' });
    }
    // 验证目标用户是 counselor 角色
    const [[user]] = await pool.query('SELECT id, role, college_id FROM users WHERE id=?', [counselor_id]);
    if (!user || user.role !== 'counselor') {
      return res.status(400).json({ success: false, message: '指定用户不是辅导员角色' });
    }
    // college_admin 只能操作本学院的辅导员（从DB重查防旧token缺失college_id）
    if (req.user.role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const callerColId = caller?.college_id ?? req.user.college_id;
      if (user.college_id !== callerColId) {
        return res.status(403).json({ success: false, message: '只能管理本学院的辅导员' });
      }
    }
    const college_id = user.college_id;
    await pool.query(
      'INSERT INTO counselor_classes (counselor_id, class_name, college_id) VALUES (?, ?, ?)',
      [counselor_id, class_name, college_id]
    );
    res.status(201).json({ success: true });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(400).json({ success: false, message: '该辅导员已关联此班级' });
    res.status(500).json({ success: false, message: e.message });
  }
});

// DELETE /api/counselor-classes/:id - 删除单条关联（school_admin / college_admin）
router.delete('/:id', requireRole('school_admin', 'college_admin'), async (req, res) => {
  try {
    const [[row]] = await pool.query(
      'SELECT cc.college_id FROM counselor_classes cc WHERE cc.id=?', [req.params.id]
    );
    if (!row) return res.status(404).json({ success: false, message: '关联记录不存在' });
    if (req.user.role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const callerColId = caller?.college_id ?? req.user.college_id;
      if (row.college_id !== callerColId) {
        return res.status(403).json({ success: false, message: '只能管理本学院的辅导员' });
      }
    }
    await pool.query('DELETE FROM counselor_classes WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// PUT /api/counselor-classes/set-classes - 批量设置某辅导员的所辖班级（先清空再插入）
// body: { counselor_id, class_names: [] }
router.put('/set-classes', requireRole('school_admin', 'college_admin'), async (req, res) => {
  try {
    const { counselor_id, class_names } = req.body;
    if (!counselor_id) return res.status(400).json({ success: false, message: '缺少 counselor_id' });
    if (!Array.isArray(class_names)) return res.status(400).json({ success: false, message: 'class_names 须为数组' });
    const [[user]] = await pool.query('SELECT id, role, college_id FROM users WHERE id=?', [counselor_id]);
    if (!user || user.role !== 'counselor') return res.status(400).json({ success: false, message: '指定用户不是辅导员' });
    if (req.user.role === 'college_admin') {
      // 从数据库重查操作者 college_id，防止旧 token 中 college_id 缺失
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const callerCollegeId = caller?.college_id ?? req.user.college_id;
      if (user.college_id !== callerCollegeId) {
        return res.status(403).json({ success: false, message: '只能管理本学院的辅导员' });
      }
    }
    await pool.query('DELETE FROM counselor_classes WHERE counselor_id=?', [counselor_id]);
    for (const class_name of class_names) {
      if (!class_name) continue;
      await pool.query(
        'INSERT INTO counselor_classes (counselor_id, class_name, college_id) VALUES (?, ?, ?)',
        [counselor_id, class_name, user.college_id]
      );
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/counselor-classes/batch-import - Excel 批量导入
// 表头：counselor_username | class_name
router.post('/batch-import', requireRole('school_admin', 'college_admin'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: '请上传 Excel 文件' });
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet);
    let created = 0, skipped = 0;
    const errors = [];
    for (const row of rows) {
      const counselor_username = String(row['counselor_username'] || '').trim();
      const class_name = String(row['class_name'] || '').trim();
      if (!counselor_username || !class_name) {
        errors.push({ row: counselor_username || '(空)', reason: '字段不完整' });
        continue;
      }
      const [[user]] = await pool.query(
        'SELECT id, role, college_id FROM users WHERE student_id=? AND role="counselor"',
        [counselor_username]
      );
      if (!user) {
        errors.push({ row: counselor_username, reason: '找不到该辅导员账号（请确认登录账号/学工号）' });
        continue;
      }
      if (req.user.role === 'college_admin') {
        const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
        const callerColId = caller?.college_id ?? req.user.college_id;
        if (user.college_id !== callerColId) {
          errors.push({ row: counselor_username, reason: '该辅导员不属于本学院' });
          continue;
        }
      }
      try {
        await pool.query(
          'INSERT INTO counselor_classes (counselor_id, class_name, college_id) VALUES (?, ?, ?)',
          [user.id, class_name, user.college_id]
        );
        created++;
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') { skipped++; }
        else { errors.push({ row: counselor_username, reason: e.message }); }
      }
    }
    res.json({ success: true, created, skipped, errors });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
