const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { generateReport } = require('../controllers/reportController');

const REPORT_MANAGER_ROLES = new Set(['school_admin', 'college_admin', 'counselor', 'class_committee']);

function authorizeReportRequest(req, res, next) {
  if (REPORT_MANAGER_ROLES.has(req.user.role) || String(req.user.id) === String(req.params.userId)) {
    return next();
  }
  return res.status(403).json({ success: false, message: '无权查看他人报告' });
}

router.get('/:userId/:semesterId', requireAuth, (req, res, next) => {
  return authorizeReportRequest(req, res, next);
}, generateReport);

module.exports = router;
module.exports.authorizeReportRequest = authorizeReportRequest;
