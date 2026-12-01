const blacklist = new Map();
const pool = require('../config/db');

// 每 10 分钟清理过期条目
setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of blacklist) {
    if (exp < now) blacklist.delete(jti);
  }
}, 10 * 60 * 1000).unref();

async function addToBlacklist(jti, expiresAt) {
  if (!jti) return;
  const expMs = Number(expiresAt) || Date.now() + 7 * 24 * 60 * 60 * 1000;
  try {
    await pool.query(
      'INSERT INTO revoked_tokens (jti, expires_at) VALUES (?, FROM_UNIXTIME(? / 1000)) ON DUPLICATE KEY UPDATE expires_at=VALUES(expires_at)',
      [String(jti), expMs]
    );
    blacklist.set(jti, expMs);
  } catch (error) {
    const unavailable = new Error('Token revocation storage unavailable', { cause: error });
    unavailable.code = 'TOKEN_REVOCATION_UNAVAILABLE';
    throw unavailable;
  }
}

async function isBlacklisted(jti) {
  if (!jti) return false;
  const localExp = blacklist.get(jti);
  if (localExp) {
    if (localExp > Date.now()) return true;
    blacklist.delete(jti);
  }
  try {
    const [rows] = await pool.query(
      'SELECT 1 FROM revoked_tokens WHERE jti=? AND expires_at > NOW() LIMIT 1', [String(jti)]
    );
    if (rows.length) {
      blacklist.set(jti, Date.now() + 60 * 1000);
      return true;
    }
  } catch (error) {
    const unavailable = new Error('Token revocation storage unavailable', { cause: error });
    unavailable.code = 'TOKEN_REVOCATION_UNAVAILABLE';
    throw unavailable;
  }
  return false;
}

module.exports = { addToBlacklist, isBlacklisted };
