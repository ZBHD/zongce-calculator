const express = require('express');
const router = express.Router();
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);

// GET /api/colleges - 查询学院列表（按角色限制返回范围）
router.get('/', async (req, res) => {
  try {
    const { role, college_id } = req.user;
    // school_admin / counselor 可查看全部学院
    if (['school_admin', 'counselor'].includes(role)) {
      const [rows] = await pool.query('SELECT id, name, short_name FROM colleges ORDER BY id ASC');
      return res.json({ success: true, data: rows });
    }
    // 其他角色（student / class_committee / college_admin）只返回自己所属学院
    if (!college_id) return res.json({ success: true, data: [] });
    const [rows] = await pool.query('SELECT id, name, short_name FROM colleges WHERE id = ?', [college_id]);
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// POST /api/colleges - 新建学院（仅 school_admin）
router.post('/', requireRole('school_admin'), async (req, res) => {
  try {
    const { name, short_name } = req.body;
    if (!name) return res.status(400).json({ success: false, message: '学院名称不能为空' });
    const [result] = await pool.query(
      'INSERT INTO colleges (name, short_name) VALUES (?, ?)',
      [name, short_name || null]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(400).json({ success: false, message: '学院名称已存在' });
    res.status(500).json({ success: false, message: e.message });
  }
});

// PUT /api/colleges/:id - 编辑学院（仅 school_admin）
router.put('/:id', requireRole('school_admin'), async (req, res) => {
  try {
    const { name, short_name } = req.body;
    if (!name) return res.status(400).json({ success: false, message: '学院名称不能为空' });
    const [result] = await pool.query(
      'UPDATE colleges SET name=?, short_name=? WHERE id=?',
      [name, short_name || null, req.params.id]
    );
    if (!result.affectedRows) return res.status(404).json({ success: false, message: '学院不存在' });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

// DELETE /api/colleges/:id - 删除学院（仅 school_admin，需无关联用户）
router.delete('/:id', requireRole('school_admin'), async (req, res) => {
  try {
    // 检查 users 表关联
    const [[{ userCnt }]] = await pool.query('SELECT COUNT(*) AS userCnt FROM users WHERE college_id=?', [req.params.id]);
    if (userCnt > 0) return res.status(400).json({ success: false, message: '该学院下仍有用户，无法删除' });

    // 检查 applications 表关联（通过 users JOIN）
    const [[{ appCnt }]] = await pool.query(
      'SELECT COUNT(*) AS appCnt FROM users u JOIN applications a ON u.id = a.user_id WHERE u.college_id = ?',
      [req.params.id]
    );
    if (appCnt > 0) return res.status(400).json({ success: false, message: '该学院下仍有申报记录，无法删除' });

    // 检查 appeals 表关联（通过 users JOIN）
    const [[{ appealCnt }]] = await pool.query(
      'SELECT COUNT(*) AS appealCnt FROM users u JOIN appeals a ON u.id = a.user_id WHERE u.college_id = ?',
      [req.params.id]
    );
    if (appealCnt > 0) return res.status(400).json({ success: false, message: '该学院下仍有申诉记录，无法删除' });

    // 检查 score_summaries 表关联（通过 users JOIN）
    const [[{ sumCnt }]] = await pool.query(
      'SELECT COUNT(*) AS sumCnt FROM users u JOIN score_summaries s ON u.id = s.user_id WHERE u.college_id = ?',
      [req.params.id]
    );
    if (sumCnt > 0) return res.status(400).json({ success: false, message: '该学院下仍有汇总数据，无法删除' });

    await pool.query('DELETE FROM colleges WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
