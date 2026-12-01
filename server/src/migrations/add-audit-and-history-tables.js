const pool = require('../config/db');

/**
 * 添加审计表和导入历史表
 */
async function addAuditAndHistoryTables() {
  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    console.log('开始添加审计和导入历史表...');

    // 1. 添加metrics表的审计字段
    console.log('添加metrics表的审计字段...');
    await connection.query(`
      ALTER TABLE metrics
        ADD COLUMN created_by INT NULL AFTER is_active,
        ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_by,
        ADD COLUMN deleted_at TIMESTAMP NULL AFTER updated_at,
        ADD INDEX idx_created_by (created_by),
        ADD INDEX idx_updated_at (updated_at),
        ADD INDEX idx_deleted_at (deleted_at)
    `);

    // 2. 添加metric_categories表的审计字段
    console.log('添加metric_categories表的审计字段...');
    await connection.query(`
      ALTER TABLE metric_categories
        ADD COLUMN created_by INT NULL AFTER sort_order,
        ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_by,
        ADD COLUMN deleted_at TIMESTAMP NULL AFTER updated_at,
        ADD INDEX idx_created_by (created_by),
        ADD INDEX idx_updated_at (updated_at),
        ADD INDEX idx_deleted_at (deleted_at)
    `);

    // 3. 创建audit_logs表
    console.log('创建audit_logs表...');
    await connection.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        table_name VARCHAR(50) NOT NULL,
        record_id INT NOT NULL,
        operation ENUM('INSERT', 'UPDATE', 'DELETE', 'BATCH_UPDATE', 'BATCH_DELETE', 'BATCH_ENABLE', 'BATCH_DISABLE') NOT NULL,
        old_data JSON,
        new_data JSON,
        operator_id INT,
        record_ids JSON, -- 用于批量操作的记录ID数组
        changes JSON,    -- 用于批量操作的具体变更
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_table_record (table_name, record_id),
        INDEX idx_operator_created (operator_id, created_at),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS audit_events (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        event_type VARCHAR(80) NOT NULL,
        actor_id INT NULL,
        tenant_id INT NULL,
        request_id VARCHAR(64) NOT NULL,
        ip VARCHAR(100) NULL,
        user_agent VARCHAR(255) NULL,
        outcome ENUM('success','denied','failure') NOT NULL DEFAULT 'success',
        target_type VARCHAR(50) NULL,
        target_id VARCHAR(100) NULL,
        metadata JSON NULL,
        actor_role VARCHAR(32) NULL,
        failure_reason VARCHAR(1000) NULL,
        before_state JSON NULL,
        after_state JSON NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_audit_events_actor_created (actor_id, created_at),
        KEY idx_audit_events_tenant_created (tenant_id, created_at),
        KEY idx_audit_events_type_created (event_type, created_at),
        KEY idx_audit_events_request (request_id),
        KEY idx_audit_events_target (target_type, target_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
    `);
    for (const sql of [
      'ALTER TABLE audit_events ADD COLUMN actor_role VARCHAR(32) NULL',
      'ALTER TABLE audit_events ADD COLUMN failure_reason VARCHAR(1000) NULL',
      'ALTER TABLE audit_events ADD COLUMN before_state JSON NULL',
      'ALTER TABLE audit_events ADD COLUMN after_state JSON NULL',
      'ALTER TABLE audit_events ADD INDEX idx_audit_events_target (target_type, target_id, created_at)',
    ]) {
      try { await connection.query(sql); } catch (error) { if (![1060, 1061].includes(error?.errno)) throw error; }
    }

    // 4. 创建import_histories表
    console.log('创建import_histories表...');
    await connection.query(`
      CREATE TABLE IF NOT EXISTS import_histories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        college_id INT,
        categories_count INT DEFAULT 0,
        metrics_count INT DEFAULT 0,
        success_metrics INT DEFAULT 0,
        failed_metrics INT DEFAULT 0,
        status ENUM('pending', 'completed', 'partial', 'failed') DEFAULT 'pending',
        error_message TEXT,
        metadata JSON,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_user_created (user_id, created_at),
        INDEX idx_college_status (college_id, status),
        INDEX idx_created_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci
    `);

    // 5. 创建索引优化查询性能
    console.log('创建性能优化索引...');
    await connection.query(`
      CREATE INDEX IF NOT EXISTS idx_metrics_category_active
      ON metrics (category_id, is_active, sort_order)
    `);

    await connection.query(`
      CREATE INDEX IF NOT EXISTS idx_categories_level_parent
      ON metric_categories (level, parent_id, sort_order)
    `);

    // 6. 更新metricsImportController中的confirm方法以使用新表
    console.log('更新metricsImportController以记录导入历史...');

    // 注意：这里只是标记需要修改，实际修改在metricsImportController.js中完成

    await connection.commit();
    console.log('✅ 审计和导入历史表添加成功！');

    return {
      success: true,
      message: '审计和导入历史表添加成功'
    };

  } catch (error) {
    if (connection) {
      await connection.rollback();
    }
    console.error('❌ 添加审计和导入历史表失败:', error);
    throw error;
  } finally {
    if (connection) {
      connection.release();
    }
  }
}

// 如果直接运行此文件
if (require.main === module) {
  addAuditAndHistoryTables()
    .then(result => {
      console.log('迁移完成:', result);
      process.exit(0);
    })
    .catch(error => {
      console.error('迁移失败:', error);
      process.exit(1);
    });
}

module.exports = addAuditAndHistoryTables;
