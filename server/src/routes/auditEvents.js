const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const { list, getById } = require('../controllers/auditEventsController');

router.use(requireAuth, requireRole('school_admin'));
router.get('/', list);
router.get('/:id', getById);

module.exports = router;
