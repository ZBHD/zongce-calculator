'use strict';

const pool = require('../config/db');

/** Add the metric binding used to prevent cross-indicator attachment reuse. */
async function addAttachmentMetricBinding() {
  const conn = await pool.getConnection();
  try {
    const [columns] = await conn.query(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='file_uploads' AND COLUMN_NAME='metric_id'`
    );
    if (!columns.length) {
      await conn.query(`ALTER TABLE file_uploads ADD COLUMN metric_id INT NULL COMMENT '绑定的申报指标；申诉附件可为空' AFTER user_id`);
      await conn.query(`ALTER TABLE file_uploads ADD INDEX idx_file_uploads_metric (metric_id)`);
    }
    return { success: true, changed: !columns.length };
  } finally {
    conn.release();
  }
}

if (require.main === module) {
  addAttachmentMetricBinding().then(result => {
    console.log('附件指标绑定迁移完成:', result);
    process.exit(0);
  }).catch(error => {
    console.error('附件指标绑定迁移失败:', error);
    process.exit(1);
  });
}

module.exports = addAttachmentMetricBinding;
