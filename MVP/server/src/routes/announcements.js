const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/announcementsController');

router.get('/', requireAuth, ctrl.list);
router.get('/all', requireAuth, ctrl.listAll);
router.post('/', requireAuth, requireRole('class_committee'), ctrl.create);
router.delete('/:id', requireAuth, requireRole('class_committee'), ctrl.remove);

module.exports = router;
