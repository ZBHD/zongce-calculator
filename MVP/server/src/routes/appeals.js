const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/appealsController');

router.get('/', requireAuth, ctrl.list);
router.post('/', requireAuth, ctrl.create);
router.put('/:id', requireAuth, requireRole('class_committee'), ctrl.handle);

module.exports = router;
