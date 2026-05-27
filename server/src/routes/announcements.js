const express = require('express');
const router = express.Router();
const c = require('../controllers/announcementsController');
const { requireAuth, requireRole } = require('../middleware/auth');

// GET 需要登录认证，从 JWT token 获取用户身份（安全修复）
router.get('/', requireAuth, c.list);
// GET /all — 管理类角色查看全部含已过期
router.get('/all', requireAuth, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.listAll);
// POST / DELETE 需要管理类角色
router.post('/', requireAuth, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.create);
router.delete('/:id', requireAuth, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.remove);

module.exports = router;
