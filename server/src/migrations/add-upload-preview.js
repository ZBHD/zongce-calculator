'use strict';

/**
 * file_uploads.preview_filename：记录该附件对应的预览图文件名。
 *
 * 预览图与原图同目录、命名 <原文件名>.prev.jpg。审核端预览走预览图（约 300KB），
 * 导出与归档仍取原图。为空表示该附件没有预览图（PDF/Word、生成失败或历史数据），
 * 前端请求预览路径时服务端会自动回退到原图。
 */
const pool = require('../config/db');

async function addUploadPreview() {
  const conn = await pool.getConnection();
  try {
    const [columns] = await conn.query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'file_uploads'
         AND COLUMN_NAME = 'preview_filename'`
    );
    if (columns.length) return { success: true, changed: false };

    // 用 information_schema 探测而不是 ADD COLUMN IF NOT EXISTS：后者是 MariaDB
    // 专有语法，线上是 MySQL 8，会直接语法报错。
    await conn.query(
      `ALTER TABLE file_uploads
       ADD COLUMN preview_filename VARCHAR(255) NULL
       COMMENT '预览图文件名（长边1600的JPEG）；NULL表示无预览，前端回退原图'
       AFTER filename`
    );
    return { success: true, changed: true };
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  addUploadPreview().then(result => {
    console.log('附件预览图迁移完成:', result);
    process.exit(0);
  }).catch(error => {
    console.error('附件预览图迁移失败:', error.message);
    process.exit(1);
  });
}

module.exports = addUploadPreview;
