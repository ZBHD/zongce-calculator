const pool = require('../config/db');

async function addPlatformAdmin() {
  // MODIFY is intentionally repeatable and preserves all existing role data.
  await pool.query(`ALTER TABLE users MODIFY role ENUM('student','class_committee','counselor','college_admin','school_admin','super_admin') NOT NULL DEFAULT 'student' COMMENT '角色'`);
  await pool.query(`CREATE TABLE IF NOT EXISTS platform_registry (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    instance_name VARCHAR(120) NOT NULL,
    platform_domain VARCHAR(255) NOT NULL,
    status ENUM('enabled','maintenance','readonly','archived') NOT NULL DEFAULT 'enabled',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(
    `INSERT IGNORE INTO platform_registry (id, instance_name, platform_domain, status)
     VALUES (1, ?, ?, 'enabled')`,
    ['综测计算器当前实例', process.env.PLATFORM_DOMAIN || 'admin.zc.example.com'],
  );
  await pool.query(`CREATE TABLE IF NOT EXISTS platform_settings (
    setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
    setting_value JSON NOT NULL,
    updated_by INT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS platform_session_revocations (
    user_id INT NOT NULL PRIMARY KEY,
    revoked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_by INT NULL,
    KEY idx_platform_session_revocations_time (revoked_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

if (require.main === module) addPlatformAdmin().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
module.exports = addPlatformAdmin;
