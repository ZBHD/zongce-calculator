const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { securityLog } = require('./securityLog');
const { isBlacklisted } = require('./tokenBlacklist');
const { recordAudit } = require('../services/auditLogger');
const { SESSION_COOKIE, parseCookies, csrfMatches } = require('./csrf');
const { patchRequestContext } = require('./requestContext');
if (!process.env.JWT_SECRET) {
  throw new Error('环境变量 JWT_SECRET 未配置，服务器拒绝启动');
}
const JWT_SECRET = process.env.JWT_SECRET;

async function requireAuth(req, res, next) {
  // In cookie-only production mode, ignore any legacy Authorization header.
  // A stale/empty bearer must not shadow the current HttpOnly session cookie.
  const cookieToken = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
  const cookieOnly = process.env.AUTH_COOKIE_ONLY === 'true';
  const authHeader = req.headers['authorization'];
  let token = null;
  let authSource = null;
  if (cookieOnly) {
    token = cookieToken || null;
    authSource = token ? 'cookie' : null;
  } else {
    token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    authSource = token ? 'bearer' : null;
    if (!token && cookieToken) {
      token = cookieToken;
      authSource = 'cookie';
    }
  }
  if (!token) {
    securityLog('AUTH_NO_TOKEN', { ip: req.ip, path: req.path, ua: req.get('user-agent') });
    recordAudit('auth.denied', req, { reason: 'missing_token', path: req.path }, { outcome: 'denied' });
    return res.status(401).json({ success: false, message: '未登录' });
  }
  if (authSource === 'cookie' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !csrfMatches(req)) {
    securityLog('AUTH_CSRF_DENIED', { ip: req.ip, path: req.path, ua: req.get('user-agent') });
    recordAudit('auth.denied', req, { reason: 'csrf_failed', path: req.path }, { outcome: 'denied' });
    return res.status(403).json({ success: false, message: 'CSRF 校验失败，请刷新页面后重试' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], issuer: 'zongce-server' });
    // 检查 Token 是否已被注销
    if (payload.jti && await isBlacklisted(payload.jti)) {
      securityLog('AUTH_BLACKLISTED_TOKEN', { ip: req.ip, path: req.path, jti: payload.jti });
      recordAudit('auth.denied', req, { reason: 'blacklisted_token', path: req.path }, { outcome: 'denied', actorId: payload.id });
      return res.status(401).json({ success: false, message: 'Token 已失效，请重新登录' });
    }
    // Re-read mutable identity fields on every request. A token must not keep
    // an archived account, old role, or old tenant scope alive for seven days.
    const [[user]] = await pool.query(
      `SELECT id, student_id, role, college_id, class_name, is_archived, is_first_login,
              (SELECT revoked_at FROM platform_session_revocations psr WHERE psr.user_id=users.id) AS sessions_revoked_at
       FROM users WHERE id=?`, [payload.id]
    );
    if (!user || user.is_archived) {
      securityLog('AUTH_ARCHIVED_OR_MISSING_USER', { ip: req.ip, path: req.path, userId: payload.id });
      recordAudit('auth.denied', req, { reason: 'archived_or_missing_user', path: req.path }, { outcome: 'denied', actorId: payload.id });
      return res.status(401).json({ success: false, message: '账号已失效，请重新登录' });
    }
    if (user.sessions_revoked_at && payload.iat && (Number(payload.iat) * 1000) <= new Date(user.sessions_revoked_at).getTime()) {
      securityLog('AUTH_SESSION_REVOKED', { ip: req.ip, path: req.path, userId: payload.id });
      recordAudit('auth.denied', req, { reason: 'sessions_revoked', path: req.path }, { outcome: 'denied', actorId: payload.id });
      return res.status(401).json({ success: false, message: '会话已注销，请重新登录' });
    }
    req.user = { ...payload, ...user }; // preserve jti/exp while refreshing scope
    // 把操作者补进请求上下文：后续的安全日志会自动带上 actor_id/actor_role，
    // 不必在每个调用点重复传参（详见 middleware/requestContext.js）。
    patchRequestContext({ userId: user.id, role: user.role });
    req.authSource = authSource;
    req.requestId = req.requestId || require('crypto').randomUUID();
    if (Number(user.is_first_login) === 1) {
      const path = String(req.originalUrl || req.path || '').split('?')[0];
      const passwordChange = path.endsWith('/auth/change-password') || path === '/change-password';
      const logout = path.endsWith('/auth/logout') || path === '/logout';
      if (!passwordChange && !logout) {
        recordAudit('auth.first_login_required', req, { path }, { outcome: 'denied', actorId: user.id });
        return res.status(428).json({ success: false, message: '首次登录必须先修改密码' });
      }
    }
    next();
  } catch (e) {
    if (e.code === 'TOKEN_REVOCATION_UNAVAILABLE') {
      securityLog('AUTH_REVOCATION_STORAGE_UNAVAILABLE', { ip: req.ip, path: req.path });
      recordAudit('auth.error', req, { reason: 'token_revocation_storage_unavailable', path: req.path }, { outcome: 'failure', actorId: undefined });
      return res.status(503).json({ success: false, message: '认证服务暂不可用，请稍后重试' });
    }
    securityLog('AUTH_INVALID_TOKEN', { ip: req.ip, path: req.path, ua: req.get('user-agent'), reason: e.message });
    recordAudit('auth.denied', req, { reason: 'invalid_token', path: req.path }, { outcome: 'denied' });
    return res.status(401).json({ success: false, message: 'Token 无效或已过期' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      securityLog('AUTH_NO_USER', { ip: req.ip, path: req.path });
      return res.status(401).json({ success: false, message: '未登录' });
    }
    if (!roles.includes(req.user.role)) {
      securityLog('AUTH_ROLE_DENIED', {
        ip: req.ip, path: req.path,
        userId: req.user.id, role: req.user.role,
        required: roles,
      });
      recordAudit('authz.denied', req, { path: req.path, required: roles }, { outcome: 'denied' });
      return res.status(403).json({ success: false, message: '权限不足' });
    }
    next();
  };
}

// Platform APIs deliberately use a separate guard. The role is read from the
// database on every request so a stale JWT cannot retain platform access after
// demotion or archival.
async function requirePlatformAdmin(req, res, next) {
  if (!req.user || !req.user.id) {
    return res.status(401).json({ success: false, message: '未登录' });
  }
  try {
    const [[user]] = await pool.query(
      'SELECT id, student_id, name, role, college_id, class_name, is_first_login, is_archived FROM users WHERE id=?',
      [req.user.id],
    );
    if (!user || user.is_archived || user.role !== 'super_admin') {
      securityLog('PLATFORM_ROLE_DENIED', { ip: req.ip, path: req.path, userId: req.user.id, role: user?.role });
      recordAudit('authz.platform_denied', req, { path: req.path }, { outcome: 'denied', actorId: req.user.id });
      return res.status(403).json({ success: false, message: '权限不足' });
    }
    req.user = { ...req.user, ...user };
    next();
  } catch (error) {
    securityLog('PLATFORM_ROLE_LOOKUP_FAILED', { ip: req.ip, path: req.path, reason: error.message });
    return res.status(503).json({ success: false, message: '认证服务暂不可用，请稍后重试' });
  }
}

module.exports = { requireAuth, requireRole, requirePlatformAdmin };
