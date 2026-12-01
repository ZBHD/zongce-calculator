'use strict';

/**
 * 用当前算法重算全部审计记录的 prev_hash / entry_hash。
 *
 * 用途：哈希算法本身被修正后（例如修掉了「数据库往返改变值形式」导致的误报），
 * 需要把历史记录按新算法重新串成一条链。**只重算校验值，审计内容一个字都不改**。
 *
 *   node scripts/rebuild-audit-chain.js --dry-run   # 先看会动多少条（默认）
 *   node scripts/rebuild-audit-chain.js --apply
 *
 * 重要：
 *   · 执行期间应用必须停止写入，或在执行后重启应用 —— 应用进程内缓存着旧的链尾哈希，
 *     不重启会让随后写入的记录接到重建前的哈希上，链立刻断裂。
 *   · 重建会覆盖现有 entry_hash。若担心此前的异常报告里混有**真实**篡改，请先
 *     `node scripts/verify-audit-chain.js` 留档，再执行重建。
 *   · 重建动作本身写一条安全日志，保证「链被重算过」这件事可追溯。
 */

const fs = require('fs');
const path = require('path');
const pool = require('../src/config/db');
const { hashEntry, GENESIS_HASH, canonicalRecord } = require('../src/services/auditLogger');
const { securityLog } = require('../src/middleware/securityLog');

const BATCH = 500;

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
  const apply = process.argv.includes('--apply');

  const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM audit_events');
  console.log(`待处理记录：${total} 条（${apply ? '执行重建' : '试运行，不写入'}）`);
  if (!apply) {
    console.log('加 --apply 实际执行。执行前建议先跑一次 verify-audit-chain.js 留档。');
    await pool.end();
    return 0;
  }

  const snapshotDir = path.resolve(__dirname, '../logs');
  fs.mkdirSync(snapshotDir, { recursive: true });
  const snapshotPath = path.join(snapshotDir, `audit-chain-before-rebuild-${Date.now()}.jsonl`);
  const snapshotOut = fs.createWriteStream(snapshotPath);

  let prevHash = GENESIS_HASH;
  let lastId = 0;
  let processed = 0;
  let changed = 0;

  for (;;) {
    const [rows] = await pool.query(
      `SELECT id, event_type, actor_id, tenant_id, request_id, ip, user_agent, outcome,
              actor_role, failure_reason, target_type, target_id, metadata,
              before_state, after_state, prev_hash, entry_hash
       FROM audit_events WHERE id > ? ORDER BY id ASC LIMIT ?`,
      [lastId, BATCH]
    );
    if (!rows.length) break;

    for (const row of rows) {
      // 先留档旧的校验值，便于事后比对
      snapshotOut.write(`${JSON.stringify({
        id: row.id, prev_hash: row.prev_hash, entry_hash: row.entry_hash,
        canonical: canonicalRecord(toPayload(row)),
      })}\n`);

      const entryHash = hashEntry(prevHash, toPayload(row));
      if (row.prev_hash !== prevHash || row.entry_hash !== entryHash) {
        await pool.query(
          'UPDATE audit_events SET prev_hash=?, entry_hash=? WHERE id=?',
          [prevHash, entryHash, row.id]
        );
        changed += 1;
      }
      prevHash = entryHash;
      lastId = row.id;
      processed += 1;
    }
  }

  await new Promise(resolve => snapshotOut.end(resolve));

  securityLog('AUDIT_CHAIN_REBUILT', {
    processed, changed, snapshot: path.basename(snapshotPath),
    final_hash: prevHash.slice(0, 16),
  });

  console.log('');
  console.log(`重建完成：处理 ${processed} 条，重算 ${changed} 条`);
  console.log(`重建前快照：${snapshotPath}`);
  console.log(`链尾哈希：${prevHash}`);
  console.log('');
  console.log('请立即重启应用，让它丢弃缓存的旧链尾哈希：');
  console.log('  pm2 restart zongce-root-server --update-env');

  await pool.end();
  return 0;
}

main()
  .then(code => process.exit(code))
  .catch(async error => {
    console.error('重建失败:', error.message);
    await pool.end().catch(() => {});
    process.exit(2);
  });
