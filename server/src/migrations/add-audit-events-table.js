const pool = require('../config/db');

async function addAuditEventsTable() {
  await pool.query(`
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  // Existing installations may have the original compact schema. Migrations are
  // intentionally idempotent so deployments can be upgraded without data loss.
  const columns = [
    'ALTER TABLE audit_events ADD COLUMN actor_role VARCHAR(32) NULL',
    'ALTER TABLE audit_events ADD COLUMN failure_reason VARCHAR(1000) NULL',
    'ALTER TABLE audit_events ADD COLUMN before_state JSON NULL',
    'ALTER TABLE audit_events ADD COLUMN after_state JSON NULL',
    'ALTER TABLE audit_events ADD INDEX idx_audit_events_target (target_type, target_id, created_at)',
  ];
  for (const sql of columns) {
    try { await pool.query(sql); } catch (error) { if (![1060, 1061].includes(error?.errno)) throw error; }
  }
}

if (require.main === module) addAuditEventsTable().then(() => process.exit(0)).catch(() => process.exit(1));
module.exports = addAuditEventsTable;
