const express = require('express');
const router = express.Router();
const c = require('../controllers/applicationsController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/', c.list);
router.get('/:id/logs', c.getLogs);
router.get('/:id', c.get);
router.post('/', c.create);
router.post('/batch-review', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.batchReview);
router.put('/:id/review', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.review);
router.delete('/:id', c.remove);

module.exports = router;
