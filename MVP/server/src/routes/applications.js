const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/applicationsController');

router.get('/', requireAuth, ctrl.list);
router.post('/', requireAuth, ctrl.create);
router.put('/batch-review', requireAuth, requireRole('class_committee'), ctrl.batchReview);
router.put('/:id/review', requireAuth, requireRole('class_committee'), ctrl.review);
router.delete('/:id', requireAuth, ctrl.revoke);

module.exports = router;
