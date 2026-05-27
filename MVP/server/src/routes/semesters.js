const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/semestersController');

router.get('/', requireAuth, ctrl.list);
router.post('/', requireAuth, requireRole('committee'), ctrl.create);
router.put('/:id', requireAuth, requireRole('committee'), ctrl.update);
router.delete('/:id', requireAuth, requireRole('committee'), ctrl.remove);

module.exports = router;
