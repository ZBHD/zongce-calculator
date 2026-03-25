const express = require('express');
const router = express.Router();
const c = require('../controllers/usersController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/classes', c.getClasses);
router.get('/', requireRole('admin'), c.list);
router.post('/batch', requireRole('admin'), c.batchImport);
router.get('/:id', requireRole('admin', 'class_committee'), c.get);
router.post('/', requireRole('admin'), c.create);
router.put('/:id', requireRole('admin'), c.update);
router.delete('/:id', requireRole('admin'), c.remove);

module.exports = router;
