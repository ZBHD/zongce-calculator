const express = require('express');
const router = express.Router();
const c = require('../controllers/semestersController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/active', c.getActive);
router.get('/', c.list);
router.post('/', requireRole('admin'), c.create);
router.put('/:id/lock', requireRole('admin'), c.lock);
router.put('/:id', requireRole('admin'), c.update);
router.post('/:id/archive', requireRole('admin'), c.archive);

module.exports = router;
