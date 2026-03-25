const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');
const pool = require('./src/config/db');

async function seed() {
  const wb = XLSX.readFile('../documents/test_namelist.xlsx');
  const ws = wb.Sheets[wb.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(ws);

  const studentHash = await bcrypt.hash('123456', 10);
  const adminHash = await bcrypt.hash('password', 10);

  let ok = 0, skip = 0;
  for (const row of data) {
    const student_id = String(row['学号']);
    const name = row['姓名'];
    const class_name = row['班级'] || '';
    const role = row['等级'] === 'admin' ? 'admin' : 'student';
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
  process.exit(0);
}
seed().catch(e => { console.error(e.message); process.exit(1); });
