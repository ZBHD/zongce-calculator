const express = require('express');
const router = express.Router();
const c = require('../controllers/metricsController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/', c.listWithCategories);
router.get('/:id', c.get);
router.post('/', requireRole('admin'), c.create);
router.put('/:id', requireRole('admin'), c.update);
router.delete('/:id', requireRole('admin'), c.remove);

module.exports = router;
