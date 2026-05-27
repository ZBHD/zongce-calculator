const jwt = require('jsonwebtoken');
const { securityLog } = require('./securityLog');
const { isBlacklisted } = require('./tokenBlacklist');
if (!process.env.JWT_SECRET) {
  throw new Error('环境变量 JWT_SECRET 未配置，服务器拒绝启动');
}
const JWT_SECRET = process.env.JWT_SECRET;

function requireAuth(req, res, next) {
  // 支持 Authorization: Bearer xxx 或 ?token=xxx（用于 img src 等不带 header 的请求）
  const authHeader = req.headers['authorization'];
  let token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token && req.query && req.query.token) token = req.query.token;
  if (!token) {
    securityLog('AUTH_NO_TOKEN', { ip: req.ip, path: req.path, ua: req.get('user-agent') });
    return res.status(401).json({ success: false, message: '未登录' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], issuer: 'zongce-server' });
    // 检查 Token 是否已被注销
    if (payload.jti && isBlacklisted(payload.jti)) {
      securityLog('AUTH_BLACKLISTED_TOKEN', { ip: req.ip, path: req.path, jti: payload.jti });
      return res.status(401).json({ success: false, message: 'Token 已失效，请重新登录' });
    }
    req.user = payload; // { id, student_id, role, college_id, class_name, jti }
    next();
  } catch (e) {
    securityLog('AUTH_INVALID_TOKEN', { ip: req.ip, path: req.path, ua: req.get('user-agent'), reason: e.message });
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
      return res.status(403).json({ success: false, message: '权限不足' });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
