'use strict';

/**
 * metrics.is_single_choice —— 该指标每学期只能申报一项。
 *
 * 用于「学生干部」这类**互斥选项**：一个学生只担任一个职务，档位之间不能累加。
 * 与 is_one_time 的区别：is_one_time 是终身一次（证书类），跨学期查重；
 * 本列只约束**同一学期内只能有一条**，下学期职务变了可以重新申报。
 */
const pool = require('../config/db');

async function addMetricSingleChoice() {
  const conn = await pool.getConnection();
  try {
    const [cols] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'metrics'
         AND COLUMN_NAME = 'is_single_choice'`
    );
    if (cols.length) return { success: true, changed: false };

    // MySQL 8 不支持 ADD COLUMN IF NOT EXISTS（MariaDB 语法），统一用 information_schema 探测
    await conn.query(
      `ALTER TABLE metrics ADD COLUMN is_single_choice TINYINT(1) NOT NULL DEFAULT 0
       COMMENT '每学期只能申报一项（如学生干部只能选一个职务）' AFTER is_one_time`
    );
    return { success: true, changed: true };
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  addMetricSingleChoice().then(r => {
    console.log('指标单选开关迁移完成:', r);
    process.exit(0);
  }).catch(e => {
    console.error('指标单选开关迁移失败:', e.message);
    process.exit(1);
  });
}

module.exports = addMetricSingleChoice;
