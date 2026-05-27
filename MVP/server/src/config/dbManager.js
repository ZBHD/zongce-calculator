const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const pools = {};

// 主库连接
const masterPool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.MASTER_DB_NAME || 'zongce_master',
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 5,
  queueLimit: 0,
});

// 获取 slot 库连接池
function getPool(dbName) {
  if (!pools[dbName]) {
    pools[dbName] = mysql.createPool({
      host: process.env.DB_HOST || 'localhost',
      port: process.env.DB_PORT || 3306,
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: dbName,
      charset: 'utf8mb4',
      waitForConnections: true,
      connectionLimit: 5,
      queueLimit: 0,
    });
  }
  return pools[dbName];
}

// 通过 slot_id 获取连接池
async function getPoolBySlotId(slotId) {
  const [[slot]] = await masterPool.query(
    'SELECT db_name FROM db_pool WHERE id = ?', [slotId]
  );
  if (!slot) return null;
  return getPool(slot.db_name);
}

// 预分配池：确保至少 N 个可用 slot
async function ensurePool(minAvailable = 3) {
  const [[{ cnt }]] = await masterPool.query(
    "SELECT COUNT(*) AS cnt FROM db_pool WHERE status='available'"
  );
  if (cnt >= minAvailable) return;

  const [[{ maxSlot }]] = await masterPool.query(
    "SELECT MAX(id) AS maxSlot FROM db_pool"
  );
  const nextNum = (maxSlot || 0) + 1;
  const toCreate = minAvailable - cnt;

  for (let i = 0; i < toCreate; i++) {
    const dbName = `zongce_slot_${nextNum + i}`;
    await masterPool.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_general_ci`);
    await masterPool.query('INSERT INTO db_pool (db_name) VALUES (?)', [dbName]);
    console.log(`[dbPool] 预分配: ${dbName}`);
  }
}

// 分配一个空闲 slot 给新用户
async function assignSlot(userId) {
  const [[slot]] = await masterPool.query(
    "SELECT id FROM db_pool WHERE status='available' LIMIT 1 FOR UPDATE"
  );
  if (!slot) throw new Error('数据库池已耗尽，请联系管理员');
  await masterPool.query(
    "UPDATE db_pool SET status='assigned', assigned_to=?, assigned_at=NOW() WHERE id=?",
    [userId, slot.id]
  );
  return slot.id;
}

// 在 slot 库中建表 + 插入默认指标
async function initSlotTables(dbName) {
  const pool = getPool(dbName);
  const schemaSQL = fs.readFileSync(
    path.resolve(__dirname, '../../schema-slot.sql'), 'utf-8'
  );
  // 按分号分割并逐条执行
  const statements = schemaSQL
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0 && !s.startsWith('--'));

  for (const sql of statements) {
    try {
      await pool.query(sql);
    } catch (e) {
      // 忽略重复插入等非致命错误
      if (e.code !== 'ER_DUP_ENTRY') {
        console.error(`[initSlotTables] 执行失败: ${sql.slice(0, 80)}...`, e.message);
      }
    }
  }
  console.log(`[initSlotTables] ${dbName} 初始化完成`);
}

// 在所有已分配的 slot 库中查找学生（用于学生登录）
const studentSlotCache = {};  // student_id -> slot_id

async function findStudentSlot(studentId) {
  if (studentSlotCache[studentId]) return studentSlotCache[studentId];

  const [slots] = await masterPool.query(
    "SELECT id, db_name FROM db_pool WHERE status='assigned'"
  );
  for (const slot of slots) {
    try {
      const pool = getPool(slot.db_name);
      const [[row]] = await pool.query(
        'SELECT id FROM students WHERE student_id = ? LIMIT 1', [studentId]
      );
      if (row) {
        studentSlotCache[studentId] = slot.id;
        return slot.id;
      }
    } catch (e) {
      // 表不存在等情况，跳过
    }
  }
  return null;
}

module.exports = { masterPool, getPool, getPoolBySlotId, ensurePool, assignSlot, initSlotTables, findStudentSlot };
