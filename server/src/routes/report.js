const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { generateReport } = require('../controllers/reportController');

router.get('/:userId/:semesterId', requireAuth, (req, res, next) => {
  // 仅允许本人或管理员查看报告
  if (req.user.role !== 'school_admin' && String(req.user.id) !== String(req.params.userId)) {
    return res.status(403).json({ success: false, message: '无权查看他人报告' });
  }
  next();
}, generateReport);

module.exports = router;
