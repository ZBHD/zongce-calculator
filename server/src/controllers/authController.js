const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { addToBlacklist } = require('../middleware/tokenBlacklist');
const { recordAudit } = require('../services/auditLogger');
const { setAuthCookies, clearAuthCookies, issueCsrfToken } = require('../middleware/csrf');
const { revokeAllSessionsExceptNew } = require('../services/sessionRevocation');
const { validatePasswordStrength } = require('../services/passwordPolicy');
const {
  isLocked, remainingLockMinutes, registerFailedAttempt, clearFailedAttempts,
} = require('../services/loginLockout');

if (!process.env.JWT_SECRET) {
  throw new Error('环境变量 JWT_SECRET 未配置，服务器拒绝启动');
}
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES = '7d';
const DEFAULT_SESSION_HOURS = 168;

// 平台设置里的 default_session_hours 此前同样只是「存在但没人读」的展示配置：
// 运维在控制台把会话时长改小，已签发与后续签发的令牌仍然是 7 天。这里让它生效。
// 表缺失（未跑平台迁移的纯业务部署）时退回 7 天。
async function resolveSessionExpiry() {
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM platform_settings WHERE setting_key = 'default_session_hours'",
    );
    if (rows && rows.length) {
      const raw = rows[0].setting_value;
      const parsed = Number(typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 720) return `${parsed}h`;
    }
  } catch (_) { /* 使用默认有效期 */ }
  return JWT_EXPIRES;
}

async function signToken(user) {
  const jti = crypto.randomUUID();
  const expiresIn = await resolveSessionExpiry();
  return jwt.sign(
    { id: user.id, student_id: user.student_id, role: user.role, college_id: user.college_id, class_name: user.class_name, jti },
    JWT_SECRET,
    { algorithm: 'HS256', issuer: 'zongce-server', expiresIn }
  );
}

// POST /api/auth/login
async function login(req, res) {
  try {
    const { student_id, password } = req.body;
    if (!student_id || !password) {
      return res.status(400).json({ success: false, message: '学号和密码不能为空' });
    }

    const [rows] = await pool.query(
      'SELECT * FROM users WHERE student_id = ?',
      [student_id]
    );
    if (!rows.length) {
      await recordAudit('auth.login', req, { student_id: String(student_id).slice(0, 64), reason: 'unknown_user' }, { outcome: 'denied' });
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    const user = rows[0];

    if (user.is_archived) {
      await recordAudit('auth.login', req, {
        student_id: String(student_id).slice(0, 64), reason: 'account_archived',
      }, { outcome: 'denied', actorId: user.id });
      return res.status(403).json({
        success: false,
        message: '账号已归档停用，请联系管理员',
      });
    }

    // 账号级锁定：IP 限流挡不住换 IP / IPv6 喷洒，必须在账号维度拦住。
    if (isLocked(user.locked_until)) {
      const minutes = remainingLockMinutes(user.locked_until);
      await recordAudit('auth.login', req, {
        student_id: String(student_id).slice(0, 64), reason: 'account_locked', remaining_minutes: minutes,
      }, { outcome: 'denied', actorId: user.id });
      return res.status(423).json({
        success: false,
        message: `账号因连续登录失败已被临时锁定，请 ${minutes} 分钟后重试`,
      });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      const lockState = await registerFailedAttempt(user);
      await recordAudit('auth.login', req, {
        student_id: String(student_id).slice(0, 64),
        reason: 'invalid_password',
        failed_count: lockState.failedCount,
      }, { outcome: 'denied', actorId: user.id });
      if (lockState.lockedUntil) {
        return res.status(423).json({
          success: false,
          message: `连续登录失败次数过多，账号已锁定，请 ${remainingLockMinutes(lockState.lockedUntil)} 分钟后重试`,
        });
      }
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    await clearFailedAttempts(user.id);
    const token = await signToken(user);
    const csrfToken = setAuthCookies(res, token);

    const response = {
      success: true,
      is_first_login: user.is_first_login === 1,
      csrf_token: csrfToken,
      user: {
        id: user.id,
        student_id: user.student_id,
        name: user.name,
        role: user.role,
        class_name: user.class_name,
        college_id: user.college_id,
        is_first_login: user.is_first_login === 1,
      },
    };
    // Keep the legacy bearer response during migration. Strict deployments
    // can set AUTH_COOKIE_ONLY=true so the JWT never reaches browser JS.
    if (process.env.AUTH_COOKIE_ONLY !== 'true') response.token = token;
    res.json(response);
    // 异步记录登录日志，不影响响应
    // 用 req.ip：在 app.set('trust proxy','loopback') 下它已是 nginx 送来的真实客户端
    // IP。原先取 X-Forwarded-For 最左段，而 nginx 用 $proxy_add_x_forwarded_for 会把
    // 客户端自带的 XFF 原样保留在最左端，等于让登录来源地址可被任意伪造——既能绕过
    // 异地登录检测，也能栽赃任意 IP。
    const ip = req.ip || '';
    const ua = (req.headers['user-agent'] || '').slice(0, 255);
    pool.query('INSERT INTO login_logs (user_id, ip, user_agent) VALUES (?, ?, ?)', [user.id, ip, ua]).catch(() => {});
    recordAudit('auth.login', req, {}, { actorId: user.id });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/change-password（user_id 从 JWT token 中获取，不接受请求体中的 user_id）
async function changePassword(req, res) {
  try {
    // 从 JWT 中取 user_id，忽略请求体中的 user_id
    const user_id = req.user && req.user.id;
    const { old_password, new_password } = req.body;
    if (!user_id || !new_password) {
      return res.status(400).json({ success: false, message: '参数不完整' });
    }
    const strength = validatePasswordStrength(new_password);
    if (!strength.ok) {
      return res.status(400).json({ success: false, message: strength.message });
    }

    const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [user_id]);
    if (!rows.length) return res.status(404).json({ success: false, message: '用户不存在' });

    const user = rows[0];

    // 始终验证旧密码
    if (!old_password) return res.status(400).json({ success: false, message: '请提供旧密码' });
    const valid = await bcrypt.compare(old_password, user.password);
    if (!valid) return res.status(401).json({ success: false, message: '旧密码错误' });

    // 注销旧 Token
    if (req.user.jti) {
      const oldExp = req.user.exp ? req.user.exp * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      await addToBlacklist(req.user.jti, oldExp);
    }
    // 只拉黑当前 jti 挡不住「攻击者在另一台设备上持有的会话」：那条会一直有效到
    // 7 天后过期，用户改密也无法自救。这里连同该用户的其它会话一起注销。
    // 用 ExceptNew 变体：本请求随后会签发新令牌，不能被自己的吊销动作判死。
    await revokeAllSessionsExceptNew(user_id, user_id);

    const hashed = await bcrypt.hash(new_password, 10);
    await pool.query(
      'UPDATE users SET password = ?, is_first_login = 0 WHERE id = ?',
      [hashed, user_id]
    );
    await recordAudit('auth.password_changed', req, {}, { targetType: 'user', targetId: user_id });

    const newToken = await signToken(user);
    const csrfToken = setAuthCookies(res, newToken);
    const response = { success: true, message: '密码修改成功', csrf_token: csrfToken };
    if (process.env.AUTH_COOKIE_ONLY !== 'true') response.token = newToken;
    res.json(response);
  } catch (e) {
    if (e.code === 'TOKEN_REVOCATION_UNAVAILABLE') {
      return res.status(503).json({ success: false, message: '认证服务暂不可用，请稍后重试' });
    }
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/logout
async function logout(req, res) {
  try {
    if (req.user && req.user.jti) {
      const expiresAt = req.user.exp ? req.user.exp * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      await addToBlacklist(req.user.jti, expiresAt);
    }
    await recordAudit('auth.logout', req, {});
    clearAuthCookies(res);
    res.json({ success: true, message: '已退出登录' });
  } catch (e) {
    if (e.code === 'TOKEN_REVOCATION_UNAVAILABLE') {
      return res.status(503).json({ success: false, message: '认证服务暂不可用，请稍后重试' });
    }
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { login, changePassword, logout };
