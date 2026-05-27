const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/studentController');

// 班委操作
router.get('/', requireAuth, requireRole('class_committee'), ctrl.list);
router.post('/import', requireAuth, requireRole('class_committee'), ctrl.batchImport);
router.put('/batch-update', requireAuth, requireRole('class_committee'), ctrl.batchUpdate);
router.put('/:id', requireAuth, requireRole('class_committee'), ctrl.update);
router.put('/:id/reset-password', requireAuth, requireRole('class_committee'), ctrl.resetPassword);
router.delete('/:id', requireAuth, requireRole('class_committee'), ctrl.remove);

module.exports = router;
