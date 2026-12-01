const pool = require('../config/db');
const { securityLog } = require('../middleware/securityLog');

// 账号级登录失败锁定。
//
// 与 index.js 的 loginLimiter 的分工：限流按 IP 计数，挡不住「换 IP / 走 IPv6 /64」
// 的分布式喷洒；这里的计数落在**账号**维度，无论攻击者换多少个 IP，同一学号的连续
// 失败都会被累计并在阈值处锁定。
//
// 阈值取 LOGIN_MAX_FAILURES（默认 10），窗口取平台设置 login_failure_window_minutes
// （默认 15 分钟）—— 让控制台里那个配置真正生效，而不是只显示不生效的假开关。
const DEFAULT_WINDOW_MINUTES = 15;
const MAX_FAILED_ATTEMPTS = Math.max(3, Number(process.env.LOGIN_MAX_FAILURES || 10));

/**
 * 纯函数：算下一次失败后的计数与锁定截止时间。
 * 单独抽出来是因为锁定策略属安全语义，值得有断言守着（见 test/loginLockout.test.js）。
 */
function nextFailureState(failedCount, now = new Date(), options = {}) {
  const maxAttempts = options.maxAttempts || MAX_FAILED_ATTEMPTS;
  const windowMinutes = options.windowMinutes || DEFAULT_WINDOW_MINUTES;
  const count = Number(failedCount || 0) + 1;
  if (count >= maxAttempts) {
    return { failedCount: count, lockedUntil: new Date(now.getTime() + windowMinutes * 60_000) };
  }
  return { failedCount: count, lockedUntil: null };
}

function isLocked(lockedUntil, now = new Date()) {
  if (!lockedUntil) return false;
  return new Date(lockedUntil).getTime() > now.getTime();
}

function remainingLockMinutes(lockedUntil, now = new Date()) {
  if (!isLocked(lockedUntil, now)) return 0;
  return Math.max(1, Math.ceil((new Date(lockedUntil).getTime() - now.getTime()) / 60_000));
}

/** 读平台设置里的失败窗口；表缺失（未跑平台迁移）时退回默认值。 */
async function readWindowMinutes() {
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM platform_settings WHERE setting_key = 'login_failure_window_minutes'",
    );
    if (rows && rows.length) {
      const raw = rows[0].setting_value;
      const parsed = Number(typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1440) return parsed;
    }
  } catch (_) { /* 使用默认窗口 */ }
  return DEFAULT_WINDOW_MINUTES;
}

/** 记一次失败；达到阈值则锁定。返回锁定信息供调用方决定响应。 */
async function registerFailedAttempt(user) {
  const windowMinutes = await readWindowMinutes();
  const next = nextFailureState(user.failed_login_count, new Date(), { windowMinutes });
  try {
    await pool.query(
      'UPDATE users SET failed_login_count = ?, locked_until = ? WHERE id = ?',
      [next.failedCount, next.lockedUntil, user.id],
    );
  } catch (error) {
    securityLog('LOGIN_LOCKOUT_WRITE_FAILED', { userId: user.id, reason: error && error.message });
    return { failedCount: next.failedCount, lockedUntil: null };
  }
  if (next.lockedUntil) {
    securityLog('LOGIN_ACCOUNT_LOCKED', {
      userId: user.id,
      failedCount: next.failedCount,
      windowMinutes,
      lockedUntil: next.lockedUntil.toISOString(),
    });
  }
  return next;
}

/** 登录成功：清零计数与锁定。 */
async function clearFailedAttempts(userId) {
  try {
    await pool.query(
      'UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = ? AND (failed_login_count <> 0 OR locked_until IS NOT NULL)',
      [userId],
    );
  } catch (error) {
    securityLog('LOGIN_LOCKOUT_RESET_FAILED', { userId, reason: error && error.message });
  }
}

module.exports = {
  nextFailureState,
  isLocked,
  remainingLockMinutes,
  readWindowMinutes,
  registerFailedAttempt,
  clearFailedAttempts,
  MAX_FAILED_ATTEMPTS,
  DEFAULT_WINDOW_MINUTES,
};
