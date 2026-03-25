const express = require('express');
const router = express.Router();
const { login, changePassword } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const pool = require('../config/db');

router.post('/login', login);
router.post('/change-password', requireAuth, changePassword);

// GET /api/auth/login-logs - 当前用户最近10条登录记录
router.get('/login-logs', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT ip, user_agent, created_at FROM login_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
      [req.user.id]
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
