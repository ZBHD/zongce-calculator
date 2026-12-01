const pool = require('../config/db');

// 账号级登录失败计数与锁定。
//
// 此前唯一的防护是 index.js 里的 loginLimiter（按 IP，15 分钟 100 次），而
// platform_settings.login_failure_window_minutes 只是「存在但没人读」的展示配置。
// 结果是：单 IP 每天可对任一学号试约 9600 次，换 IP 或走 IPv6 /64 就能线性放大，
// 对全库账号做无限密码喷洒；运维在控制台把「登录失败窗口」调小，防护毫无变化。
//
// 用 information_schema 探测而不是 `ADD COLUMN IF NOT EXISTS`：后者是 MariaDB 专有
// 语法，MySQL 8 会直接语法报错（同一坑在 add-platform-control-plane 里踩过一次）。
async function addLoginLockout() {
  const [columns] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'
       AND COLUMN_NAME IN ('failed_login_count', 'locked_until')`,
  );
  const existing = new Set((columns || []).map(row => row.COLUMN_NAME));

  if (!existing.has('failed_login_count')) {
    await pool.query(
      "ALTER TABLE users ADD COLUMN failed_login_count INT NOT NULL DEFAULT 0 COMMENT '连续登录失败次数'",
    );
  }
  if (!existing.has('locked_until')) {
    await pool.query(
      "ALTER TABLE users ADD COLUMN locked_until DATETIME NULL COMMENT '锁定截止时间，NULL 表示未锁定'",
    );
  }
  // 锁定到期查询会按该列过滤，没有索引时是全表扫描
  const [indexes] = await pool.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND INDEX_NAME = 'idx_users_locked_until'`,
  );
  if (!indexes || !indexes.length) {
    await pool.query('ALTER TABLE users ADD INDEX idx_users_locked_until (locked_until)');
  }
}

if (require.main === module) addLoginLockout().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
module.exports = addLoginLockout;
