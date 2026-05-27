const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/exportController');

router.get('/ranking', requireAuth, requireRole('committee'), ctrl.ranking);
router.get('/academic', requireAuth, requireRole('committee'), ctrl.academic);

module.exports = router;
