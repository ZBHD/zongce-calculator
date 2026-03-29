const express = require('express');
const router = express.Router();
const c = require('../controllers/metricsController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/', c.listWithCategories);
router.get('/:id', c.get);
router.post('/', requireRole('school_admin', 'college_admin'), c.create);
router.put('/:id', requireRole('school_admin', 'college_admin'), c.update);
router.delete('/:id', requireRole('school_admin', 'college_admin'), c.remove);

module.exports = router;
