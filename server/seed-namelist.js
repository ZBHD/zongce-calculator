const bcrypt = require('bcryptjs');
const XLSX = require('xlsx');
const pool = require('./src/config/db');

function pickFirstDataSheet(wb) {
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const arr = XLSX.utils.sheet_to_json(ws, { header: 1 });
    if (arr && arr.length && arr[0] && arr[0].length) return ws;
  }
  return wb.Sheets[wb.SheetNames[0]];
}

function detectColumns(ws) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
  const headers = (rows[0] || []).map(h => String(h || '').trim());
  const find = (candidates) => {
    const idx = headers.findIndex(h => candidates.some(c => h.toLowerCase().includes(c.toLowerCase())));
    return idx >= 0 ? headers[idx] : null;
  };
  const colStudentId = find(['学号','学工号','学生号','账号','id','ID','学 籍 号']);
  const colName = find(['姓名','名字','名称','name']);
  const colClass = find(['班级','班级名称','班级名','class','班']);
  const colRole = find(['等级','角色','身份','role','职位']);
  return { colStudentId, colName, colClass, colRole, headers };
}

async function seed() {
  // 兼容不同表头 & 不同工作表
  const wb = XLSX.readFile('../documents/test_namelist.xlsx');
  const ws = pickFirstDataSheet(wb);
  const { colStudentId, colName, colClass, colRole, headers } = detectColumns(ws);
  if (!colStudentId || !colName) {
    console.error('无法识别必要列。表头应包含 学号/学工号 与 姓名。当前表头：', headers);
    process.exit(2);
  }

  const data = XLSX.utils.sheet_to_json(ws);
  const studentHash = await bcrypt.hash('123456', 10);
  const adminHash = await bcrypt.hash('password', 10);

  let ok = 0, skip = 0;
  for (const row of data) {
    const student_id = String(row[colStudentId] || '').trim();
    const name = String(row[colName] || '').trim();
    const class_name = colClass ? String(row[colClass] || '').trim() : '';
    const levelRaw = colRole ? String(row[colRole] || '').trim() : '';
    if (!student_id || !name) { skip++; continue; }

    const role = levelRaw === 'admin' ? 'admin' : 'student';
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
      console.error(`跳过 ${student_id || '(空)'} ${name || '(空)'}: ${e.message}`);
      skip++;
    }
  }
  console.log(`导入完成：成功 ${ok} 条，跳过 ${skip} 条`);
  process.exit(0);
}

seed().catch(e => { console.error(e.message); process.exit(1); });
