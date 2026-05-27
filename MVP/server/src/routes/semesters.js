const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/semestersController');

router.get('/', requireAuth, ctrl.list);
router.get('/active', requireAuth, ctrl.active);
router.post('/', requireAuth, requireRole('class_committee'), ctrl.create);
router.put('/:id', requireAuth, requireRole('class_committee'), ctrl.update);
router.delete('/:id', requireAuth, requireRole('class_committee'), ctrl.remove);

module.exports = router;
