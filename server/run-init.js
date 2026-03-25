const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

async function run() {
  const conn = await mysql.createConnection({
    host: 'localhost',
    port: 3306,
    user: 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });
  console.log('数据库连接成功');
  const sql = fs.readFileSync(path.join(__dirname, 'init.sql'), 'utf8');
  await conn.query(sql);
  console.log('建表及数据初始化完成');
  await conn.end();
}

run().catch(e => { console.error('执行失败:', e.message); process.exit(1); });
