const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/studentController');

// 学生登录（不需要 auth，但需要 dbRouter 已注入 req.db）
router.post('/login', ctrl.login);
router.post('/change-password', requireAuth, ctrl.changePassword);

module.exports = router;
