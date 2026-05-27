const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/metricsController');

router.get('/', requireAuth, ctrl.list);
router.post('/categories', requireAuth, requireRole('committee'), ctrl.createCategory);
router.put('/categories/:id', requireAuth, requireRole('committee'), ctrl.updateCategory);
router.delete('/categories/:id', requireAuth, requireRole('committee'), ctrl.removeCategory);
router.post('/', requireAuth, requireRole('committee'), ctrl.create);
router.put('/:id', requireAuth, requireRole('committee'), ctrl.update);
router.delete('/:id', requireAuth, requireRole('committee'), ctrl.remove);

module.exports = router;
