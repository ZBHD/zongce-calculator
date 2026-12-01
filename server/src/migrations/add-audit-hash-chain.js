'use strict';

/**
 * audit_events 哈希链列。
 *
 * 目的：把「有人改过审计」从**无法发现**变成**必然发现**。
 *
 * 在此之前，audit_events 是一张普通表：拿到 MySQL root 或应用 DB 账号的人可以
 * UPDATE / DELETE 任意历史，事后没有任何办法察觉 —— 审计的可信度等同于「没人动过」。
 *
 * 现在每条记录保存 prev_hash（上一条的 entry_hash）与 entry_hash
 * = SHA-256(prev_hash | 本条核心字段的规范化序列化)。改任何一行的任何字段，
 * 它自己的 entry_hash 就对不上；删掉中间某行，后续所有记录的 prev_hash 都会断链。
 * 攻击者要掩盖改动，必须重算被改行之后的**全部** entry_hash —— 而写入路径的
 * 串行锁与哈希缓存让这件事不可能在应用层完成。
 *
 * 注意：保留期清理会删除最早的一批记录，链的起点因此会前移。验证脚本只要求
 * **现存记录之间**首尾相连（内部一致性），不要求一直上溯到创世哈希。
 */
const pool = require('../config/db');

async function addAuditHashChain() {
  const conn = await pool.getConnection();
  try {
    const [columns] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_events'
         AND COLUMN_NAME IN ('prev_hash', 'entry_hash')`
    );
    const existing = new Set(columns.map(row => row.COLUMN_NAME));
    const added = [];

    // MySQL 8 不支持 ADD COLUMN IF NOT EXISTS（那是 MariaDB 语法），
    // 这里统一用 information_schema 探测后再 ALTER。
    if (!existing.has('prev_hash')) {
      await conn.query("ALTER TABLE audit_events ADD COLUMN prev_hash CHAR(64) NULL COMMENT '上一条的 entry_hash；创世为 GENESIS'");
      added.push('prev_hash');
    }
    if (!existing.has('entry_hash')) {
      await conn.query("ALTER TABLE audit_events ADD COLUMN entry_hash CHAR(64) NULL COMMENT 'SHA-256(prev_hash|核心字段)；NULL 表示哈希链启用前的历史记录'");
      added.push('entry_hash');
    }

    // 校验脚本要按 id 顺序遍历并定位断链，链尾查询也要走索引
    const [indexes] = await conn.query(
      `SELECT INDEX_NAME FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'audit_events' AND INDEX_NAME = 'idx_audit_events_entry_hash'`
    );
    if (!indexes.length) {
      await conn.query('ALTER TABLE audit_events ADD INDEX idx_audit_events_entry_hash (entry_hash)');
      added.push('idx_audit_events_entry_hash');
    }

    return { success: true, changed: added.length > 0, added };
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  addAuditHashChain().then(result => {
    console.log('审计哈希链迁移完成:', result);
    process.exit(0);
  }).catch(error => {
    console.error('审计哈希链迁移失败:', error.message);
    process.exit(1);
  });
}

module.exports = addAuditHashChain;
