const express = require('express');
const router = express.Router();
const c = require('../controllers/semestersController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/active', c.getActive);
router.get('/', c.list);
router.post('/', requireRole('school_admin'), c.create);
router.put('/:id/lock', requireRole('school_admin'), c.lock);
router.put('/:id', requireRole('school_admin'), c.update);
router.post('/:id/archive', requireRole('school_admin'), c.archive);

module.exports = router;
