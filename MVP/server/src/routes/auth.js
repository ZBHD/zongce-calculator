const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/authController');

router.post('/register', ctrl.register);
router.get('/verify', ctrl.verify);
router.post('/login', ctrl.login);
router.post('/setup-class', requireAuth, ctrl.setupClass);
router.post('/change-password', requireAuth, ctrl.changePassword);
router.post('/resend-verification', ctrl.resendVerification);
router.get('/login-logs', requireAuth, ctrl.loginLogs);

module.exports = router;
