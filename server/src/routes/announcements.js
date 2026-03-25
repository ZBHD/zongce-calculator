const express = require('express');
const router = express.Router();
const c = require('../controllers/announcementsController');
const { requireAuth, requireRole } = require('../middleware/auth');

// GET 公开，无需登录（支持 ?role=xxx&class=xxx 过滤）
router.get('/', c.list);
// GET /all — admin 查看全部含已过期
router.get('/all', requireAuth, requireRole('admin', 'class_committee'), c.listAll);
// POST / DELETE 需要 admin 或 class_committee
router.post('/', requireAuth, requireRole('admin', 'class_committee'), c.create);
router.delete('/:id', requireAuth, requireRole('admin', 'class_committee'), c.remove);

module.exports = router;
