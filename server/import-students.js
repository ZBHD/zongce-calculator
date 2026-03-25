/**
 * 学生名单批量导入脚本
 * 用法：node import-students.js <Excel文件路径>
 * 示例：node import-students.js ./students.xlsx
 *
 * Excel 列格式（第一行为表头，支持以下列名）：
 *   学号 / student_id
 *   姓名 / name
 *   班级 / class_name
 *   角色 / role（可选，默认 student；可填 student / class_committee / admin）
 */

const XLSX = require('xlsx');
const bcrypt = require('bcryptjs');
const pool = require('./src/config/db');
const path = require('path');

const FILE = process.argv[2];
if (!FILE) {
  console.error('请指定 Excel 文件路径，例如：node import-students.js ./students.xlsx');
  process.exit(1);
}

// 列名别名映射
const ALIAS = {
  '学号': 'student_id', 'student_id': 'student_id',
  '姓名': 'name', 'name': 'name',
  '班级': 'class_name', 'class_name': 'class_name',
  '角色': 'role', 'role': 'role',
};

async function run() {
  const wb = XLSX.readFile(path.resolve(FILE));
  const ws = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });

  if (!raw.length) {
    console.error('Excel 文件为空或格式不对');
    process.exit(1);
  }

  // 标准化列名
  const rows = raw.map(r => {
    const obj = {};
    for (const [k, v] of Object.entries(r)) {
      const std = ALIAS[k.trim()];
      if (std) obj[std] = String(v).trim();
    }
    return obj;
  });

  // 校验必填列
  const missing = rows.filter(r => !r.student_id || !r.name);
  if (missing.length) {
    console.error(`以下行缺少学号或姓名：`);
    missing.forEach((r, i) => console.error(`  第${i+1}行:`, r));
    process.exit(1);
  }

  const hash = await bcrypt.hash('123456', 10);
  let inserted = 0, skipped = 0;

  for (const row of rows) {
    const { student_id, name, class_name = '', role = 'student' } = row;
    const validRole = ['student','class_committee','admin'].includes(role) ? role : 'student';
    try {
      await pool.query(
        `INSERT INTO users (student_id, name, role, class_name, password, is_first_login)
         VALUES (?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE name=VALUES(name), class_name=VALUES(class_name), role=VALUES(role)`,
        [student_id, name, validRole, class_name, hash]
      );
      console.log(`  导入：${student_id} ${name} ${class_name}`);
      inserted++;
    } catch (e) {
      console.error(`  跳过 ${student_id}：${e.message}`);
      skipped++;
    }
  }

  console.log(`\n完成！成功导入/更新 ${inserted} 人，跳过 ${skipped} 人。`);
  console.log('初始密码统一为 123456，首次登录将强制修改密码。');
  process.exit(0);
}

run().catch(e => { console.error('导入失败:', e.message); process.exit(1); });
