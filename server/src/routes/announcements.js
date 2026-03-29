const express = require('express');
const router = express.Router();
const c = require('../controllers/announcementsController');
const { requireAuth, requireRole } = require('../middleware/auth');

// GET 公开，无需登录（支持 ?role=xxx&class=xxx 过滤）
router.get('/', c.list);
// GET /all — 管理类角色查看全部含已过期
router.get('/all', requireAuth, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.listAll);
// POST / DELETE 需要管理类角色
router.post('/', requireAuth, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.create);
router.delete('/:id', requireAuth, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.remove);

module.exports = router;
