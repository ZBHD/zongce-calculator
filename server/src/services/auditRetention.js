const pool = require('../config/db');
const { securityLog } = require('../middleware/securityLog');
const { resetChainCache } = require('./auditLogger');

// 审计保留期与过期数据清理。
//
// 背景：platform_settings.audit_retention_days 早就存在、也能在平台控制台里改，
// 但全仓没有任何运行时读者——和 login_failure_window_minutes、default_session_hours
// 一样属于「只存不用」的假配置。这里让它真正生效。
//
// 两点刻意的克制：
//   1. 每次运行最多删 LIMIT 条并限制轮次，避免一次性大 DELETE 长时间持锁；
//   2. 清理本身写一条安全日志（含删除条数），保证「审计被清理」这件事本身可追溯 ——
//      删除审计记录是敏感动作，不能悄悄发生。
const DEFAULT_RETENTION_DAYS = 180;

// 保留期**下限**。此前这里校验的是 1 <= days <= 3650：平台超管只要把保留期设成 1 天，
// 清理循环每 6 小时跑一次，自己刚做的操作会在一天内被系统「自动」删干净 —— 等于给
// 擦除痕迹留了一条合法通道。审计保留期不允许短于 30 天。
const MIN_RETENTION_DAYS = 30;
const PURGE_BATCH = 2000;
const MAX_BATCHES = 20;
const INTERVAL_MS = 6 * 60 * 60 * 1000;

async function readRetentionDays() {
  try {
    const [rows] = await pool.query(
      "SELECT setting_value FROM platform_settings WHERE setting_key = 'audit_retention_days'",
    );
    if (rows && rows.length) {
      const raw = rows[0].setting_value;
      const parsed = Number(typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (Number.isSafeInteger(parsed) && parsed >= MIN_RETENTION_DAYS && parsed <= 3650) return parsed;
    }
  } catch (_) {
    // 平台表可能尚未迁移（纯业务部署），退回默认保留期而不是中断启动
  }
  return DEFAULT_RETENTION_DAYS;
}

/** 按保留期清理审计事件，过期注销令牌一并回收。返回本次删除的条数。 */
async function purgeExpiredRecords() {
  const days = await readRetentionDays();
  let auditDeleted = 0;

  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    const [result] = await pool.query(
      'DELETE FROM audit_events WHERE created_at < (NOW() - INTERVAL ? DAY) LIMIT ?',
      [days, PURGE_BATCH],
    );
    const affected = result?.affectedRows || 0;
    auditDeleted += affected;
    if (affected < PURGE_BATCH) break;
  }

  let tokensDeleted = 0;
  try {
    const [tokenResult] = await pool.query('DELETE FROM revoked_tokens WHERE expires_at <= NOW() LIMIT ?', [PURGE_BATCH]);
    tokensDeleted = tokenResult?.affectedRows || 0;
  } catch (_) { /* 表缺失时忽略 */ }

  if (auditDeleted || tokensDeleted) {
    // 删掉了最早的一批记录，链的起点随之前移：作废缓存的链尾，让下一次写入
    // 重新从库里读现存的最后一条，避免拿着已被删除记录的哈希继续往下接。
    resetChainCache();
    securityLog('AUDIT_RETENTION_PURGED', {
      retention_days: days,
      audit_events_deleted: auditDeleted,
      revoked_tokens_deleted: tokensDeleted,
    });
  }
  return { retentionDays: days, auditDeleted, tokensDeleted };
}

let timer = null;

/** 启动清理循环：启动后延迟执行一次，之后每 6 小时一次。 */
function startAuditRetentionLoop() {
  const run = () => {
    purgeExpiredRecords().catch((error) => {
      securityLog('AUDIT_RETENTION_FAILED', { reason: error && error.message });
    });
  };
  // 延迟首次执行，避免和启动阶段的建连/迁移抢资源
  const kickoff = setTimeout(run, 60_000);
  if (typeof kickoff.unref === 'function') kickoff.unref();
  timer = setInterval(run, INTERVAL_MS);
  // 不要因为定时器把进程钉住（也便于测试进程正常退出）
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

function stopAuditRetentionLoop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = {
  purgeExpiredRecords, startAuditRetentionLoop, stopAuditRetentionLoop, readRetentionDays,
  MIN_RETENTION_DAYS, DEFAULT_RETENTION_DAYS,
};
