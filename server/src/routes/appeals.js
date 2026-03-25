const express = require('express');
const router = express.Router();
const c = require('../controllers/appealsController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/', c.list);
router.post('/', c.create);
router.put('/:id/handle', requireRole('admin', 'class_committee'), c.handle);

module.exports = router;
