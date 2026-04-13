// server/reset-and-import.js
// 用途：清空本地库主要数据表，并从 documents/test_namelist.xlsx 导入账号
// 说明：仅用于本地开发环境，请在运行前先停止后端服务（npm run dev）

const pool = require('./src/config/db');
const XLSX = require('xlsx');
const bcrypt = require('bcryptjs');
const path = require('path');

async function resetTables() {
  console.log('开始清空主要业务表…');
  await pool.query('SET FOREIGN_KEY_CHECKS=0');
  // 若有 counselor_classes（新版本可选）
  await pool.query('DROP TABLE IF EXISTS counselor_classes');
  // 依赖顺序清空
  const truncates = [
    'TRUNCATE TABLE application_logs',
    'TRUNCATE TABLE applications',
    'TRUNCATE TABLE appeals',
    'TRUNCATE TABLE score_summaries',
    'TRUNCATE TABLE announcements',
    'TRUNCATE TABLE users',
  ];
  for (const sql of truncates) {
    try { await pool.query(sql); } catch (e) { /* 忽略不存在的表 */ }
  }
  await pool.query('SET FOREIGN_KEY_CHECKS=1');
  console.log('主要表已清空');
}

async function ensureSchema() {
  // 确保 users 表具备新角色、college_id 字段；确保 announcements 扩展字段
  console.log('检查并修正必要表结构…');
  try {
    await pool.query(`ALTER TABLE users
      MODIFY COLUMN role ENUM('student','class_committee','counselor','college_admin','school_admin','admin') NOT NULL DEFAULT 'student'`);
  } catch (_) {}
  try {
    await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS college_id INT NULL AFTER class_name`);
  } catch (_) {}
  try {
    await pool.query(`ALTER TABLE announcements
      ADD COLUMN IF NOT EXISTS starts_at DATETIME NULL,
      ADD COLUMN IF NOT EXISTS target_role VARCHAR(200) NULL DEFAULT 'all',
      ADD COLUMN IF NOT EXISTS target_class TEXT NULL`);
  } catch (_) {}
  console.log('表结构检查完成');
}

async function importFromExcel() {
  const file = path.resolve(__dirname, '../documents/test_namelist.xlsx');
  console.log('读取名单：', file);
  const wb = XLSX.readFile(file);
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(ws);

  if (!rows.length) {
    console.log('Excel 无数据，导入结束');
    return;
  }

  const studentHash = await bcrypt.hash('123456', 10);
  const adminHash = await bcrypt.hash('password', 10);
  let ok = 0, skip = 0;

  for (const row of rows) {
    const student_id = String(row['学号'] || '').trim();
    const name = String(row['姓名'] || '').trim();
    const class_name = (row['班级'] || '').toString().trim();
    const level = (row['等级'] || '').toString().trim();

    if (!student_id || !name) { skip++; continue; }

    const role = level === 'admin' ? 'admin' : 'student';
    const hash = role === 'admin' ? adminHash : studentHash;

    try {
      await pool.query(
        `INSERT INTO users (student_id, name, role, class_name, password, is_first_login)
         VALUES (?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE name=VALUES(name), role=VALUES(role), class_name=VALUES(class_name), password=VALUES(password)`,
        [student_id, name, role, class_name, hash]
      );
      ok++;
    } catch (e) {
      console.error(`跳过 ${student_id} ${name}: ${e.message}`);
      skip++;
    }
  }

  console.log(`导入完成：成功 ${ok} 条，跳过 ${skip} 条`);
}

(async () => {
  try {
    await ensureSchema();
    await resetTables();
    await importFromExcel();
    console.log('重置并导入完毕');
    process.exit(0);
  } catch (e) {
    console.error('执行失败：', e);
    process.exit(1);
  }
})();
