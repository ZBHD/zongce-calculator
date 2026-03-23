const express = require('express');
const router = express.Router();
const c = require('../controllers/announcementsController');
const { requireAuth, requireRole } = require('../middleware/auth');

// GET 公开，无需登录
router.get('/', c.list);
// POST / DELETE 需要 admin
router.post('/', requireAuth, requireRole('admin'), c.create);
router.delete('/:id', requireAuth, requireRole('admin'), c.remove);

module.exports = router;
