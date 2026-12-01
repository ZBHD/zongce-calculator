const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const ExcelJS = require('exceljs');
// 扩展名与 MIME 都可以伪造，真正的内容校验在 xlsxUpload 里（ZIP 魔数、
// 中央目录必须含 xl/workbook.xml、解压规模上限）。
const { upload, validateXlsxUpload } = require('../middleware/xlsxUpload');
const { recordAudit } = require('../services/auditLogger');
const { classConflictsWithOtherCollege } = require('../services/userScopeService');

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
        if (req.user.college_id != null) { conditions.push('(cc.college_id = ? OR cc.college_id IS NULL)'); values.push(req.user.college_id); }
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

// 辅导员与班级是学院内部事务，写权限归院级；校级负责宏观/全校层面，不再介入。
// 读接口（GET / 上方）仍然对校级开放：全校视图需要能看到各院辅导员分布。
// POST /api/counselor-classes - 新增单条关联（college_admin）
router.post('/', requireRole('college_admin'), async (req, res) => {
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
    const normalizedClass = String(class_name).trim();
    if (!normalizedClass || normalizedClass.length > 50) {
      return res.status(400).json({ success: false, message: '班级名称格式无效' });
    }
    if (await classConflictsWithOtherCollege(normalizedClass, college_id)) {
      return res.status(403).json({ success: false, message: '该班级属于其他学院，不能关联' });
    }
    await pool.query(
      'INSERT INTO counselor_classes (counselor_id, class_name, college_id) VALUES (?, ?, ?)',
      [counselor_id, normalizedClass, college_id]
    );
    await recordAudit('counselor_class.created', req, {
      counselor_id, class_name: normalizedClass, college_id,
    }, { targetType: 'counselor_class' });
    res.status(201).json({ success: true });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(400).json({ success: false, message: '该辅导员已关联此班级' });
    res.status(500).json({ success: false, message: e.message });
  }
});

// DELETE /api/counselor-classes/:id - 删除单条关联（school_admin / college_admin）
router.delete('/:id', requireRole('college_admin'), async (req, res) => {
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
    await recordAudit('counselor_class.deleted', req, {
      college_id: row.college_id,
    }, { targetType: 'counselor_class', targetId: req.params.id });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// PUT /api/counselor-classes/set-classes - 批量设置某辅导员的所辖班级（先清空再插入）
// body: { counselor_id, class_names: [] }
router.put('/set-classes', requireRole('college_admin'), async (req, res) => {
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
    const uniqueClasses = [...new Set(
      class_names.map(c => String(c || '').trim()).filter(Boolean)
    )];
    for (const class_name of uniqueClasses) {
      if (class_name.length > 50) {
        return res.status(400).json({ success: false, message: `班级名称过长: ${class_name.slice(0, 20)}` });
      }
      if (await classConflictsWithOtherCollege(class_name, user.college_id)) {
        return res.status(403).json({ success: false, message: `班级「${class_name}」属于其他学院，不能关联` });
      }
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('DELETE FROM counselor_classes WHERE counselor_id=?', [counselor_id]);
      for (const class_name of uniqueClasses) {
        await conn.query(
          'INSERT INTO counselor_classes (counselor_id, class_name, college_id) VALUES (?, ?, ?)',
          [counselor_id, class_name, user.college_id]
        );
      }
      await recordAudit('counselor_class.set_classes', req, {
        counselor_id, class_names: uniqueClasses, college_id: user.college_id,
      }, { db: conn, targetType: 'user', targetId: counselor_id });
      await conn.commit();
    } catch (txErr) {
      await conn.rollback().catch(() => {});
      throw txErr;
    } finally {
      conn.release();
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/counselor-classes/batch-import - Excel 批量导入
// 表头：counselor_username | class_name
router.post('/batch-import', requireRole('college_admin'), upload.single('file'), validateXlsxUpload, async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: '请上传 Excel 文件' });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return res.status(400).json({ success: false, message: 'Excel 文件缺少工作表' });
    const headers = [];
    sheet.getRow(1).eachCell((cell, column) => { headers[column] = String(cell.value || '').trim(); });
    const rows = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const item = {};
      row.eachCell((cell, column) => { item[headers[column]] = cell.value; });
      rows.push(item);
    });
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
      if (await classConflictsWithOtherCollege(class_name, user.college_id)) {
        errors.push({ row: counselor_username, reason: `班级「${class_name}」属于其他学院` });
        continue;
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
    await recordAudit('counselor_class.batch_imported', req, {
      created, skipped, error_count: errors.length,
    }, { targetType: 'counselor_class_batch' });
    res.json({ success: true, created, skipped, errors });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
