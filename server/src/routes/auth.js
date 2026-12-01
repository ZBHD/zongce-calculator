const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { login, changePassword, logout } = require('../controllers/authController');
const { requireAuth } = require('../middleware/auth');
const pool = require('../config/db');
const { parseCookies, CSRF_COOKIE, issueCsrfToken, cookieOptions } = require('../middleware/csrf');

// 密码修改限流：15 分钟 5 次
const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { success: false, message: '密码修改尝试过于频繁，请15分钟后重试' },
  standardHeaders: true,
  legacyHeaders: false,
});

router.post('/login', login);
// Browser clients use this endpoint to obtain a readable CSRF token while the
// session token remains HttpOnly. It is intentionally non-authenticated so it
// also bootstraps a fresh login page.
router.get('/csrf', (req, res) => {
  const existing = parseCookies(req.headers.cookie || '')[CSRF_COOKIE];
  const csrfToken = existing || issueCsrfToken();
  if (!existing) {
    // Do not create an authenticated session; set only the readable token.
    res.append('Set-Cookie', `${CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; ${cookieOptions()}`);
  }
  res.json({ success: true, csrf_token: csrfToken });
});
router.post('/change-password', requireAuth, changePasswordLimiter, changePassword);
router.post('/logout', requireAuth, logout);

// GET /api/auth/login-logs - 当前用户最近10条登录记录
router.get('/login-logs', requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT ip, user_agent, created_at FROM login_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
      [req.user.id]
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    // 安全修复：不暴露 SQL 错误详情（如数据库名 zongce_db），返回通用错误提示
    console.error('[login-logs] 查询失败:', e.message);
    res.status(500).json({ success: false, message: '获取登录记录失败' });
  }
});

module.exports = router;
