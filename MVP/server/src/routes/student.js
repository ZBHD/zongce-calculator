const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const dbRouter = require('../middleware/dbRouter');
const ctrl = require('../controllers/studentController');

router.post('/login', ctrl.login);
router.post('/change-password', requireAuth, dbRouter, ctrl.changePassword);

module.exports = router;
