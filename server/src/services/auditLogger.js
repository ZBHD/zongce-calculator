const crypto = require('crypto');
const pool = require('../config/db');
const { securityLog } = require('../middleware/securityLog');

function requestId(req) {
  if (req?.requestId) return String(req.requestId).slice(0, 64);
  return crypto.randomUUID();
}

function safeMetadata(value) {
  if (value === undefined) return null;
  try {
    const text = JSON.stringify(value, (key, item) => {
      if (/token|password|secret|authorization|cookie/i.test(key)) return '[REDACTED]';
      if (typeof item === 'string') {
        const sanitized = item.replace(/([?&\s](?:token|password|secret|authorization|cookie)=)[^&\s]+/ig, '$1[REDACTED]');
        return sanitized.length > 4000 ? sanitized.slice(0, 4000) : sanitized;
      }
      return item;
    });
    if (text.length <= 20000) return text;
    // Keep the persisted value valid JSON even when a caller submits a huge object.
    let limit = 16000;
    let preview = JSON.stringify({ truncated: true, preview: text.slice(0, limit) });
    // Escaping can expand multibyte/control-heavy input; enforce the DB bound.
    while (preview.length > 20000 && limit > 1000) {
      limit = Math.floor(limit * 0.7);
      preview = JSON.stringify({ truncated: true, preview: text.slice(0, limit) });
    }
    return preview;
  } catch (_) {
    return null;
  }
}

function safeFailureReason(value) {
  if (!value) return null;
  const raw = String(value).slice(0, 1000);
  return raw.replace(/(token|password|secret|authorization|cookie)\s*[:=]\s*[^\s,;]+/ig, '$1=[REDACTED]');
}

// 审计写入失败的可见度。此前失败只往本地文件写一行，管理界面、监控、健康检查
// 全都看不到：攻击者（或偶发的 DB 抖动、磁盘写满）让 audit_events 写不进去之后，
// 特权操作依然以成功码返回，而审计里空空如也。这里把失败计数暴露出来，由
// GET /api/health 汇报，至少让「审计在降级」这件事无法被忽略。
const auditHealth = {
  failureCount: 0,
  successCount: 0,
  lastFailureAt: null,
  lastFailureReason: null,
};

function getAuditHealth() {
  return {
    degraded: auditHealth.failureCount > 0,
    failure_count: auditHealth.failureCount,
    success_count: auditHealth.successCount,
    last_failure_at: auditHealth.lastFailureAt,
    last_failure_reason: auditHealth.lastFailureReason,
    chain_tail_hash: chainTailHash,
    chain_broken: auditHealth.chainBroken,
  };
}

// 必须留痕的事件：这些操作一旦漏记，就等于一次「没有痕迹的特权操作」——改分值、
// 改规则、改权限、改审计保留期。写入失败时 recordAudit 会把错误抛给调用方，调用方
// 通常处在事务里，异常会让事务回滚，从而保证「有操作必有审计」。
//
// 集中在这里判定而不是逐个调用点传 required: true：调用点有二十多个，分散声明
// 早晚会漏掉新增的那个。只读类（*.view）与学生自助类（application.created、
// appeal.created）不在此列 —— 它们不影响他人分值，却直接影响可用性，
// 让审计故障阻断学生提交是得不偿失的。
const REQUIRED_EVENT_TYPES = new Set([
  'application.reviewed',
  'application.withdrawn',
  'appeal.handled',
  'auth.password_changed',
  'metric.created',
  'metric.updated',
  'metric.deleted',
  'metrics.batch_updated',
  'metrics.batch_deleted',
  'metrics.batch_enabled',
  'metrics.batch_disabled',
  'metrics_import.confirmed',
  'metrics_import.rolled_back',
  'platform.settings.updated',
  'platform.account.status_changed',
  'platform.account.sessions_revoked',
  'semester.locked',
  'semester.archived',
]);

// ── 哈希链 ──────────────────────────────────────────────────────────────────
//
// 每条记录保存 prev_hash（上一条的 entry_hash）与 entry_hash。改任何一行的字段，
// 该行 entry_hash 立即对不上；删除中间某行，后续 prev_hash 全部断链。要掩盖改动就得
// 重算被改行之后的全部哈希 —— 而写入路径是串行的，缓存里的链尾哈希不给这个机会。
//
// 写入必须**独立于业务事务**：若哈希值在未提交的事务里产生，两条并发事务会读到同一个
// 链尾而分叉，事务回滚时还会留下指向不存在记录的 prev_hash。审计的价值本就是记录
// 「谁尝试做了什么」，与业务是否最终生效无关，因此这里统一走连接池。
const GENESIS_HASH = 'GENESIS';

let chainTailHash = null;          // 缓存的链尾哈希；null 表示尚未从库里读过
let chainQueue = Promise.resolve(); // 串行化写入，避免并发读到同一条链尾
auditHealth.chainBroken = false;

/** 链尾哈希：优先用缓存，冷启动时回库里取现存最后一条。 */
async function readTailHash() {
  if (chainTailHash !== null) return chainTailHash;
  const [rows] = await pool.query(
    'SELECT entry_hash FROM audit_events WHERE entry_hash IS NOT NULL ORDER BY id DESC LIMIT 1'
  );
  // 哈希链启用前的历史记录 entry_hash 为 NULL；退回到创世哈希，链从第一条新记录开始。
  chainTailHash = (rows.length && rows[0].entry_hash) ? rows[0].entry_hash : GENESIS_HASH;
  return chainTailHash;
}

/**
 * 规范化序列化：必须先抹平「写入值 → 数据库 → 读回值」之间的形式差异，
 * 否则校验端永远重算不出写入时的哈希，链会满屏误报。
 *
 * 两类真实差异（首次上线即踩到，151 条被误报为已篡改）：
 *   · JSON 列：MySQL 存储时会重新排版（{"a":1} → {"a": 1}），而 mysql2 读出来又是
 *     对象而非字符串；
 *   · 类型：target_id 是 VARCHAR，写入数字 36、读回字符串 '36'。
 * 统一做法是「语义等价即可」：JSON 一律解析后紧凑化，标量一律转字符串。
 * 注意这只影响哈希取值，落库内容原样不动。
 */
function canonicalScalar(value) {
  if (value === null || value === undefined) return null;
  return String(value);
}

/** 递归按键名排序：MySQL 的 JSON 列存储时会重排键序，两端必须用同一顺序。 */
function sortJsonKeys(value) {
  if (Array.isArray(value)) return value.map(sortJsonKeys);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((acc, key) => {
      acc[key] = sortJsonKeys(value[key]);
      return acc;
    }, {});
  }
  return value;
}

function canonicalJson(value) {
  if (value === null || value === undefined) return null;
  // mysql2 对 JSON 列会直接返回对象；写入端则是 safeMetadata 产出的字符串。
  if (typeof value === 'object') return JSON.stringify(sortJsonKeys(value));
  try {
    return JSON.stringify(sortJsonKeys(JSON.parse(value)));
  } catch {
    // 非法 JSON（历史脏数据）退化为原样字符串，保证两端仍能一致
    return String(value);
  }
}

function canonicalRecord(payload) {
  return JSON.stringify([
    payload.event_type,
    canonicalScalar(payload.actor_id),
    canonicalScalar(payload.tenant_id),
    payload.request_id,
    payload.ip,
    payload.user_agent,
    payload.outcome,
    payload.actor_role,
    payload.failure_reason,
    payload.target_type,
    canonicalScalar(payload.target_id),
    canonicalJson(payload.metadata),
    canonicalJson(payload.before_state),
    canonicalJson(payload.after_state),
  ]);
}

function hashEntry(prevHash, payload) {
  return crypto.createHash('sha256')
    .update(`${prevHash}|${canonicalRecord(payload)}`, 'utf8')
    .digest('hex');
}

/** 把写入任务排进串行队列（前一个失败也要继续，否则一次失败会卡死整条链）。 */
function enqueueChainWrite(task) {
  const result = chainQueue.then(task, task);
  chainQueue = result.catch(() => {});
  return result;
}

/** 保留期清理会删除最早的记录，链尾缓存必须随之作废。 */
function resetChainCache() {
  chainTailHash = null;
}

async function recordAudit(eventType, req, details = {}, options = {}) {
  const outcome = ['success', 'denied', 'failure'].includes(options.outcome)
    ? options.outcome : 'success';
  const actorRole = req?.user?.role ?? options.actorRole ?? null;
  const failureReason = safeFailureReason(options.failureReason || (outcome !== 'success' && details?.reason));
  const payload = {
    event_type: String(eventType).slice(0, 80),
    actor_id: req?.user?.id ?? options.actorId ?? null,
    tenant_id: req?.user?.college_id ?? options.tenantId ?? null,
    request_id: requestId(req),
    ip: req?.ip || req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || null,
    user_agent: (req?.get?.('user-agent') || req?.headers?.['user-agent'] || '').slice(0, 255),
    outcome,
    actor_role: actorRole,
    failure_reason: failureReason ? String(failureReason).slice(0, 1000) : null,
    target_type: options.targetType || null,
    target_id: options.targetId ?? null,
    metadata: safeMetadata(details),
    before_state: safeMetadata(options.beforeState),
    after_state: safeMetadata(options.afterState),
  };
  const insertEntry = async () => {
    const prevHash = await readTailHash();
    const entryHash = hashEntry(prevHash, payload);
    await pool.query(
      `INSERT INTO audit_events
       (event_type, actor_id, tenant_id, request_id, ip, user_agent, outcome, target_type, target_id, metadata,
        actor_role, failure_reason, before_state, after_state, prev_hash, entry_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [payload.event_type, payload.actor_id, payload.tenant_id, payload.request_id,
        payload.ip, payload.user_agent, payload.outcome, payload.target_type,
        payload.target_id, payload.metadata, payload.actor_role, payload.failure_reason,
        payload.before_state, payload.after_state, prevHash, entryHash]
    );
    // 只有写成功才推进缓存：失败时链尾保持不变，下一条记录仍指向上一条成功的记录，
    // 链不会因为一次写入失败而断开。
    chainTailHash = entryHash;
  };

  try {
    // 注意：这里刻意忽略 options.db。写入走独立的连接池，哈希链的串行性才有保证
    // （参数保留仅为兼容既有调用点）。
    await enqueueChainWrite(insertEntry);
    auditHealth.successCount += 1;
  } catch (error) {
    auditHealth.failureCount += 1;
    auditHealth.lastFailureAt = new Date().toISOString();
    auditHealth.lastFailureReason = String(error && error.message).slice(0, 300);
    securityLog('AUDIT_WRITE_FAILED', {
      eventType: payload.event_type,
      actorId: payload.actor_id,
      targetType: payload.target_type,
      targetId: payload.target_id,
      failureCount: auditHealth.failureCount,
      reason: error && error.message,
    }, { requestId: payload.request_id, ip: payload.ip });
    // 关键事件必须留下审计：写不进去就把错误抛给调用方，让它在事务里回滚。
    // 否则「审计写失败」会变成一次可以悄悄发生的特权操作。
    if (options.required === true || REQUIRED_EVENT_TYPES.has(payload.event_type)) throw error;
  }
  return payload;
}

module.exports = {
  recordAudit, safeMetadata, requestId, getAuditHealth, resetChainCache,
  GENESIS_HASH, REQUIRED_EVENT_TYPES,
  // 校验脚本必须与写入端用**同一套**规范化与哈希逻辑，否则会误报断链
  canonicalRecord, hashEntry,
};
