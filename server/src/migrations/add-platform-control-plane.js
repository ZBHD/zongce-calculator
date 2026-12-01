const pool = require('../config/db');

// Additive, repeatable control-plane schema. It intentionally does not alter
// or reset business tables; school databases remain a later provisioning step.
async function addPlatformControlPlane() {
  const statements = [
    `CREATE TABLE IF NOT EXISTS platform_schools (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL,
      instance_id VARCHAR(96) NOT NULL,
      school_code VARCHAR(64) NOT NULL,
      name VARCHAR(160) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'draft',
      database_ref VARCHAR(255) NULL,
      current_version VARCHAR(96) NULL,
      health_status VARCHAR(32) NOT NULL DEFAULT 'unknown',
      created_by INT NULL, updated_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      archived_at TIMESTAMP NULL,
      UNIQUE KEY uq_platform_schools_school_id (school_id),
      UNIQUE KEY uq_platform_schools_instance_id (instance_id),
      UNIQUE KEY uq_platform_schools_code (school_code),
      KEY idx_platform_schools_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS school_authorizations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL,
      instance_id VARCHAR(96) NOT NULL,
      license_id VARCHAR(96) NOT NULL,
      license_version INT UNSIGNED NOT NULL,
      modules JSON NOT NULL,
      plan_version VARCHAR(96) NULL,
      package_sha256 CHAR(64) NULL,
      key_id VARCHAR(96) NULL,
      signature TEXT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'draft',
      not_before DATETIME(3) NULL, expires_at DATETIME(3) NULL,
      issued_at DATETIME(3) NULL, revoked_at DATETIME(3) NULL,
      last_verified_at DATETIME(3) NULL,
      created_by INT NULL, updated_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_school_auth_version (school_id, instance_id, license_version),
      UNIQUE KEY uq_school_auth_license (license_id),
      KEY idx_school_auth_status (school_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS school_servers (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL,
      host VARCHAR(255) NOT NULL,
      port SMALLINT UNSIGNED NOT NULL DEFAULT 22,
      deploy_path VARCHAR(255) NOT NULL,
      credential_ref VARCHAR(255) NULL,
      host_fingerprint VARCHAR(255) NULL,
      connection_status VARCHAR(32) NOT NULL DEFAULT 'unverified',
      created_by INT NULL, updated_by INT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_school_server (school_id, host, port),
      KEY idx_school_servers_status (school_id, connection_status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS school_domains (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL,
      instance_id VARCHAR(96) NOT NULL,
      host VARCHAR(255) NOT NULL,
      domain_type VARCHAR(32) NOT NULL,
      verification_status VARCHAR(32) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_school_domain_host (host),
      KEY idx_school_domains_scope (school_id, instance_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS deployment_jobs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL,
      server_id BIGINT UNSIGNED NULL,
      idempotency_key VARCHAR(128) NOT NULL,
      requested_version VARCHAR(96) NULL,
      request_hash CHAR(64) NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'queued',
      attempt INT UNSIGNED NOT NULL DEFAULT 0,
      fencing_token BIGINT UNSIGNED NOT NULL DEFAULT 1,
      backup_ref VARCHAR(128) NULL,
      failure_code VARCHAR(96) NULL,
      created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_deployment_idempotency (school_id, idempotency_key),
      KEY idx_deployment_scope_status (school_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS deployment_steps (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      job_id BIGINT UNSIGNED NOT NULL,
      step_key VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'queued',
      attempt INT UNSIGNED NOT NULL DEFAULT 0,
      started_at DATETIME(3) NULL, finished_at DATETIME(3) NULL,
      failure_code VARCHAR(96) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_deployment_step (job_id, step_key), KEY idx_deployment_steps_job (job_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS school_admin_accounts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL, user_id INT NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'active', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_school_admin_account (school_id, user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS school_policies (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL, policy_version INT UNSIGNED NOT NULL,
      policy JSON NOT NULL, status VARCHAR(24) NOT NULL DEFAULT 'draft', created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_school_policy_version (school_id, policy_version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS menu_assignments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NULL, role_name VARCHAR(64) NOT NULL,
      template_id BIGINT UNSIGNED NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_menu_assignment (school_id, role_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS deployment_events (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      job_id BIGINT UNSIGNED NOT NULL,
      sequence_no BIGINT UNSIGNED NOT NULL,
      event_type VARCHAR(64) NOT NULL,
      payload JSON NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_deployment_event_seq (job_id, sequence_no), KEY idx_deployment_events_job (job_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS security_alerts (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NULL, instance_id VARCHAR(96) NULL,
      dedupe_key VARCHAR(160) NOT NULL, severity VARCHAR(16) NOT NULL DEFAULT 'info',
      status VARCHAR(24) NOT NULL DEFAULT 'open', title VARCHAR(255) NOT NULL,
      details JSON NULL, assignee_id INT NULL, occurrence_count INT UNSIGNED NOT NULL DEFAULT 1,
      first_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      acknowledged_at TIMESTAMP NULL, resolved_at TIMESTAMP NULL, closed_at TIMESTAMP NULL,
      KEY idx_security_alert_scope (school_id, status, severity), KEY idx_security_alert_dedupe (dedupe_key)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS approval_requests (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      action_type VARCHAR(64) NOT NULL, target_ref VARCHAR(160) NOT NULL,
      target_version VARCHAR(96) NULL, requested_by INT NOT NULL, approver_id INT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending', request_hash CHAR(64) NOT NULL,
      decision_reason VARCHAR(500) NULL, step_up_token_id BIGINT UNSIGNED NULL,
      expires_at DATETIME(3) NOT NULL, decided_at DATETIME(3) NULL, executed_at DATETIME(3) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_approval_status (status, expires_at), KEY idx_approval_target (target_ref)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS step_up_tokens (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      token_hash CHAR(64) NOT NULL, session_hash CHAR(64) NOT NULL,
      action_hash CHAR(64) NOT NULL, school_id VARCHAR(64) NULL,
      issued_at DATETIME(3) NOT NULL, expires_at DATETIME(3) NOT NULL, used_at DATETIME(3) NULL,
      UNIQUE KEY uq_step_up_token_hash (token_hash), KEY idx_step_up_expiry (expires_at, used_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS backup_refs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      backup_ref VARCHAR(128) NOT NULL, school_id VARCHAR(64) NOT NULL,
      manifest_sha256 CHAR(64) NOT NULL, storage_ref VARCHAR(255) NOT NULL,
      retention_until DATETIME NOT NULL, status VARCHAR(24) NOT NULL DEFAULT 'available',
      created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_backup_ref (backup_ref), KEY idx_backup_scope (school_id, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS device_credentials (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      school_id VARCHAR(64) NOT NULL, instance_id VARCHAR(96) NOT NULL,
      device_id VARCHAR(96) NOT NULL, certificate_ref VARCHAR(255) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'active', last_heartbeat_at DATETIME(3) NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_device_credential (instance_id, device_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS audit_outbox (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      event_id CHAR(36) NOT NULL, event_payload JSON NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'pending', available_at DATETIME(3) NOT NULL,
      attempts INT UNSIGNED NOT NULL DEFAULT 0, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_audit_outbox_event (event_id), KEY idx_audit_outbox_dispatch (status, available_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS firewall_rule_versions (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      scope_type VARCHAR(24) NOT NULL, school_id VARCHAR(64) NULL,
      version INT UNSIGNED NOT NULL, rules JSON NOT NULL, status VARCHAR(24) NOT NULL DEFAULT 'draft',
      created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_firewall_scope_version (scope_type, school_id, version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    `CREATE TABLE IF NOT EXISTS menu_templates (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      scope_type VARCHAR(24) NOT NULL, school_id VARCHAR(64) NULL,
      role_name VARCHAR(64) NULL, version INT UNSIGNED NOT NULL,
      items JSON NOT NULL, status VARCHAR(24) NOT NULL DEFAULT 'draft',
      created_by INT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_menu_template_version (scope_type, school_id, role_name, version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  ];
  for (const sql of statements) await pool.query(sql);
  // MySQL 8 rejects MariaDB's `ADD COLUMN IF NOT EXISTS`, so probe the catalog
  // instead of relying on it. The column is part of the CREATE above, which
  // means this only fires when upgrading a deployment_jobs table created
  // before request_hash existed.
  const [requestHashColumn] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='deployment_jobs' AND COLUMN_NAME='request_hash'`
  );
  if (!requestHashColumn.length) {
    await pool.query('ALTER TABLE deployment_jobs ADD COLUMN request_hash CHAR(64) NULL');
  }
}

if (require.main === module) addPlatformControlPlane().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
module.exports = addPlatformControlPlane;
