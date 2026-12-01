'use strict';

/**
 * 校验 audit_events 的哈希链完整性。
 *
 * 这是哈希链的意义所在：在应用层之外（比如有人拿到 MySQL root 直接 UPDATE 一行
 * outcome，或 DELETE 掉一条不利记录）对审计做的任何改动，都会在这里暴露出来。
 *
 *   node scripts/verify-audit-chain.js              # 校验全部
 *   node scripts/verify-audit-chain.js --from 1000  # 从指定 id 起
 *   node scripts/verify-audit-chain.js --limit 5000
 *
 * 退出码：0 = 链完整；1 = 发现篡改或断链；2 = 执行出错。
 *
 * 判定依据：
 *   · 每条记录的 entry_hash 必须等于 sha256(prev_hash | 本条核心字段)
 *   · 每条记录的 prev_hash 必须等于上一条的 entry_hash
 * 保留期清理会删除最早的一批记录，因此链的起点前移是正常的：从现存最早的
 * 有哈希记录开始校验内部一致性，不要求一直上溯到创世哈希。
 *
 * entry_hash 为 NULL 的记录是哈希链启用前的历史数据，跳过（并单独计数）。
 */

const pool = require('../src/config/db');
const { canonicalRecord, hashEntry, GENESIS_HASH } = require('../src/services/auditLogger');

const BATCH = 500;

function parseArgs(argv) {
  const options = { from: 0, limit: 0, verbose: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--from') options.from = Number(argv[++i]) || 0;
    else if (argv[i] === '--limit') options.limit = Number(argv[++i]) || 0;
    else if (argv[i] === '--verbose') options.verbose = true;
  }
  return options;
}

function toPayload(row) {
  return {
    event_type: row.event_type,
    actor_id: row.actor_id,
    tenant_id: row.tenant_id,
    request_id: row.request_id,
    ip: row.ip,
    user_agent: row.user_agent,
    outcome: row.outcome,
    actor_role: row.actor_role,
    failure_reason: row.failure_reason,
    target_type: row.target_type,
    target_id: row.target_id,
    metadata: row.metadata,
    before_state: row.before_state,
    after_state: row.after_state,
  };
}

async function main() {
  const { from, limit, verbose } = parseArgs(process.argv.slice(2));

  let lastId = from;
  let checked = 0;
  let legacy = 0;
  let expectedPrev = null; // null = 本批第一条，尚未确定前驱
  const violations = [];
  let anchorHash = null;
  let anchorId = null;

  for (;;) {
    const [rows] = await pool.query(
      `SELECT id, event_type, actor_id, tenant_id, request_id, ip, user_agent, outcome,
              actor_role, failure_reason, target_type, target_id, metadata,
              before_state, after_state, prev_hash, entry_hash, created_at
       FROM audit_events WHERE id > ? ORDER BY id ASC LIMIT ?`,
      [lastId, limit > 0 ? Math.min(BATCH, limit - checked) : BATCH]
    );
    if (!rows.length) break;

    for (const row of rows) {
      lastId = row.id;

      // 历史记录（哈希链启用前）没有 entry_hash，无法校验，跳过
      if (!row.entry_hash) { legacy += 1; continue; }

      // 本批第一条：接受它的 prev_hash 作为链的起点（保留期清理会删掉更早的记录）
      if (expectedPrev === null) {
        expectedPrev = row.prev_hash;
        anchorHash = row.entry_hash;
        anchorId = row.id;
      } else if (row.prev_hash !== expectedPrev) {
        violations.push({
          id: row.id,
          created_at: row.created_at,
          event_type: row.event_type,
          kind: 'broken_link',
          detail: `prev_hash=${String(row.prev_hash).slice(0, 16)}… 与上一条 entry_hash=${String(expectedPrev).slice(0, 16)}… 不一致`,
        });
      }

      const recomputed = hashEntry(row.prev_hash, toPayload(row));
      if (recomputed !== row.entry_hash) {
        violations.push({
          id: row.id,
          created_at: row.created_at,
          event_type: row.event_type,
          kind: 'content_modified',
          detail: `entry_hash=${String(row.entry_hash).slice(0, 16)}… 与按内容重算的=${recomputed.slice(0, 16)}… 不一致`,
        });
      }

      expectedPrev = row.entry_hash;
      checked += 1;
      if (verbose && checked % 1000 === 0) process.stdout.write(`  已校验 ${checked} 条\n`);
    }

    if (limit > 0 && checked + legacy >= limit) break;
    if (rows.length < BATCH) break;
  }

  console.log('');
  console.log(`校验完成：已链化记录 ${checked} 条，历史记录（无哈希）${legacy} 条`);
  if (anchorId !== null) console.log(`链起点：id=${anchorId}  hash=${String(anchorHash).slice(0, 16)}…`);

  if (!violations.length) {
    console.log('结果：哈希链完整 ✓ 未发现篡改或断链');
    await pool.end();
    return 0;
  }

  console.log('');
  console.log(`结果：发现 ${violations.length} 处异常 ✗`);
  console.log('');
  for (const item of violations.slice(0, 50)) {
    console.log(`  [${item.kind}] id=${item.id} ${item.created_at} ${item.event_type}`);
    console.log(`      ${item.detail}`);
  }
  if (violations.length > 50) console.log(`  … 其余 ${violations.length - 50} 处省略`);

  const brokenLinks = violations.filter(v => v.kind === 'broken_link').length;
  console.log('');
  console.log(`  content_modified（记录内容被改动）：${violations.length - brokenLinks} 处`);
  console.log(`  broken_link（中间记录被删除或链被截断）：${brokenLinks} 处`);
  console.log('');
  console.log('  说明：content_modified 意味着该行字段被直接改写（如有人 UPDATE 掉了 outcome）；');
  console.log('        broken_link 意味着该行之前有记录被删除，或链被拼接。');

  await pool.end();
  return 1;
}

main()
  .then(code => process.exit(code))
  .catch(async error => {
    console.error('校验执行失败:', error.message);
    await pool.end().catch(() => {});
    process.exit(2);
  });
