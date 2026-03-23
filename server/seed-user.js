const bcrypt = require('bcryptjs');
const pool = require('./src/config/db');

async function seed() {
  const hash = await bcrypt.hash('123456', 10);
  await pool.query(
    `INSERT INTO users (student_id, name, role, class_name, password, is_first_login)
     VALUES ('2025001', '测试学生', 'student', '网络2501', ?, 1)
     ON DUPLICATE KEY UPDATE password=VALUES(password)`,
    [hash]
  );
  console.log('测试用户创建成功：学号 2025001，初始密码 123456，首次登录标记已设置');
  process.exit(0);
}
seed().catch(e => { console.error(e.message); process.exit(1); });
