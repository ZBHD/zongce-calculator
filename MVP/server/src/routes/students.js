const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/studentController');

// 班委操作
router.get('/', requireAuth, requireRole('committee'), ctrl.list);
router.post('/import', requireAuth, requireRole('committee'), ctrl.batchImport);
router.put('/batch-update', requireAuth, requireRole('committee'), ctrl.batchUpdate);
router.put('/:id', requireAuth, requireRole('committee'), ctrl.update);
router.put('/:id/reset-password', requireAuth, requireRole('committee'), ctrl.resetPassword);
router.delete('/:id', requireAuth, requireRole('committee'), ctrl.remove);

module.exports = router;
