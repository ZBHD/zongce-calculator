'use strict';

/**
 * export_jobs —— 异步导出任务表。
 *
 * 为什么需要这张表：一个班的佐证材料包实测 100MB+，服务器**打包只要 9 秒**，
 * 但出口带宽只有 0.43MB/s，传完要 6 分钟。而前端 axios 全局超时写死 20 秒
 * （client/src/main.js），导出因此必然失败。即便不超时，用户点完就干等，
 * 看不到任何进度，分不清是在跑还是卡死了。
 *
 * 改成「提交任务 → 轮询进度 → 下载」之后，任务状态必须能跨进程重启存活
 * （pm2 restart、部署都会重启进程），所以落库而不是放内存。
 *
 * scope_key 是并发分组键：同一个班（或同一名辅导员、同一个学院）同一时刻只跑
 * 一个任务。两个任务抢同一条出口带宽只会互相拖慢，谁都传不完，还会把整站
 * 的页面加载一起拖下水。
 */
const pool = require('../config/db');

async function addExportJobs() {
  const [tables] = await pool.query(
    `SELECT TABLE_NAME FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'export_jobs'`
  );
  if (tables.length) return { success: true, changed: false };

  await pool.query(`
    CREATE TABLE export_jobs (
      id          CHAR(36)         NOT NULL,
      user_id     INT              NOT NULL,
      college_id  INT              NULL,
      kind        VARCHAR(40)      NOT NULL,
      label       VARCHAR(200)     NOT NULL,
      params      JSON             NULL,
      scope_key   VARCHAR(120)     NOT NULL,
      status      ENUM('queued','running','done','failed','canceled') NOT NULL DEFAULT 'queued',
      progress    TINYINT UNSIGNED NOT NULL DEFAULT 0,
      processed   INT              NOT NULL DEFAULT 0,
      total       INT              NOT NULL DEFAULT 0,
      file_path   VARCHAR(500)     NULL,
      file_size   BIGINT           NULL,
      error       VARCHAR(500)     NULL,
      created_at  TIMESTAMP        NOT NULL DEFAULT CURRENT_TIMESTAMP,
      started_at  TIMESTAMP        NULL,
      finished_at TIMESTAMP        NULL,
      expires_at  TIMESTAMP        NULL,
      PRIMARY KEY (id),
      KEY idx_export_jobs_user (user_id, created_at),
      KEY idx_export_jobs_status (status),
      KEY idx_export_jobs_expires (expires_at),
      KEY idx_export_jobs_scope (scope_key, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  return { success: true, changed: true };
}

if (require.main === module) {
  addExportJobs().then(r => {
    console.log('导出任务表迁移完成:', r);
    process.exit(0);
  }).catch(e => {
    console.error('导出任务表迁移失败:', e.message);
    process.exit(1);
  });
}

module.exports = { addExportJobs };
