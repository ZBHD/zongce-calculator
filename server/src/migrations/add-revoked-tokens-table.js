const pool = require('../config/db');

async function addRevokedTokensTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti VARCHAR(64) NOT NULL PRIMARY KEY,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_revoked_tokens_expiry (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query('DELETE FROM revoked_tokens WHERE expires_at <= NOW()');
}

if (require.main === module) addRevokedTokensTable().then(() => process.exit(0)).catch(() => process.exit(1));
module.exports = addRevokedTokensTable;
