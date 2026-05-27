const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/exportController');

router.get('/ranking', requireAuth, requireRole('class_committee'), ctrl.ranking);
router.get('/academic', requireAuth, requireRole('class_committee'), ctrl.academic);

module.exports = router;
