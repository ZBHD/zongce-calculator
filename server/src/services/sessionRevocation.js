const pool = require('../config/db');

// 会话吊销的写入方。判定语义在 middleware/auth.js：
//   user.sessions_revoked_at && payload.iat * 1000 <= sessions_revoked_at → 401
// 也就是说「签发时间不晚于 revoked_at 的令牌全部失效」。
//
// 注意几个前提：
//   1. JWT 的 iat 只精确到秒；
//   2. platform_session_revocations 是每用户一行（user_id 为主键），粒度是
//      「用户 + 时间点」，不是「单个会话」。
// 这两个前提决定了下面两个函数必须分开。

/**
 * 注销某用户的全部会话。用于「不该保留任何在线会话」的场景（管理员重置密码、
 * 账号被疑似盗用）。调用方之后不会在同一请求里再签发令牌，因此直接用当前时间。
 */
async function revokeAllSessions(userId, actorId = null) {
  if (!userId) return false;
  await pool.query(
    `INSERT INTO platform_session_revocations (user_id, revoked_at, revoked_by)
     VALUES (?, CURRENT_TIMESTAMP, ?)
     ON DUPLICATE KEY UPDATE revoked_at = CURRENT_TIMESTAMP, revoked_by = VALUES(revoked_by)`,
    [userId, actorId],
  );
  return true;
}

/**
 * 注销除「本请求即将签发的新令牌」之外的全部会话。
 *
 * 用于用户自助改密：authController.changePassword 在黑名单掉旧 jti 之后会立刻签发
 * 新令牌，而新令牌的 iat 是秒级、会等于 CURRENT_TIMESTAMP，于是被上面的判定直接
 * 判死 —— 用户刚改完密码就被踢出，且在同一秒内重登也会失败。
 *
 * 因此把 revoked_at 回拨 1 秒：改密之前签发的会话（iat <= T-1）全部失效，
 * 紧随其后签发的新会话（iat = T）有效。代价是同秒内在别处签发的令牌会漏网，
 * 这个窗口是 1 秒。
 */
async function revokeAllSessionsExceptNew(userId, actorId = null) {
  if (!userId) return false;
  await pool.query(
    `INSERT INTO platform_session_revocations (user_id, revoked_at, revoked_by)
     VALUES (?, CURRENT_TIMESTAMP - INTERVAL 1 SECOND, ?)
     ON DUPLICATE KEY UPDATE revoked_at = CURRENT_TIMESTAMP - INTERVAL 1 SECOND, revoked_by = VALUES(revoked_by)`,
    [userId, actorId],
  );
  return true;
}

module.exports = { revokeAllSessions, revokeAllSessionsExceptNew };
