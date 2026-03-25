const bcrypt = require('bcryptjs');
const pool = require('./src/config/db');

async function seed() {
  const hash = await bcrypt.hash('123456', 10);
  await pool.query(
    `INSERT INTO users (student_id, name, role, class_name, password, is_first_login)
     VALUES ('admin', '管理员', 'admin', '', ?, 0)
     ON DUPLICATE KEY UPDATE password=VALUES(password)`,
    [hash]
  );
  console.log('管理员账号创建成功：学号 admin，初始密码 123456');
  process.exit(0);
}
seed().catch(e => { console.error(e.message); process.exit(1); });
