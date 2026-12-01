#!/usr/bin/env node
/*
 * One-time platform administrator bootstrap.
 * The generated password is printed only to stdout and is never persisted.
 * Run on the server with: node server/scripts/bootstrap-platform-admin.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

function newStudentId() {
  return `PLAT${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`.slice(0, 20);
}

async function main() {
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    connectionLimit: 2,
  });
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let studentId;
    do {
      studentId = newStudentId();
      const [existing] = await conn.query('SELECT id FROM users WHERE student_id=? LIMIT 1', [studentId]);
      if (!existing.length) break;
    } while (true);
    const password = `${crypto.randomBytes(20).toString('base64url')}!Aa1`;
    const hash = await bcrypt.hash(password, 12);
    const [result] = await conn.query(
      `INSERT INTO users (student_id, name, role, password, class_name, college_id, is_first_login, is_archived)
       VALUES (?, ?, 'super_admin', ?, NULL, NULL, 1, 0)`,
      [studentId, '平台超级管理员', hash]
    );
    await conn.query(
      `INSERT INTO audit_events
       (event_type, actor_id, tenant_id, request_id, ip, user_agent, outcome, target_type, target_id, metadata, actor_role)
       VALUES ('platform.admin_bootstrapped', NULL, NULL, ?, NULL, 'bootstrap-script', 'success', 'user', ?, ?, 'system')`,
      [crypto.randomUUID(), String(result.insertId), JSON.stringify({ first_login_required: true, temporary: true })]
    );
    await conn.commit();
    console.log(JSON.stringify({ student_id: studentId, password, first_login_required: true }));
  } catch (error) {
    try { await conn.rollback(); } catch (_) { /* best effort */ }
    throw error;
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('[bootstrap-platform-admin] failed:', error.message || error);
  process.exitCode = 1;
});
