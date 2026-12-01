#!/usr/bin/env node
/*
 * Reproducible black-box E2E runner for a synthetic five-college tenant.
 *
 * Usage (from server/):
 *   E2E_BASE_URL=http://127.0.0.1:3001/api E2E=1 node scripts/virtual-school-e2e.js --seed --run
 *   E2E_BASE_URL=https://HOST/api E2E=1 node scripts/virtual-school-e2e.js --run
 *   ... node scripts/virtual-school-e2e.js --cleanup
 *
 * DB_* values are read from the environment. No credentials are stored here.
 */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const BASE_URL = (process.env.E2E_BASE_URL || 'http://127.0.0.1:3001/api').replace(/\/$/, '');
const PREFIX = process.env.E2E_PREFIX || `E2E${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`;
const INITIAL_PASSWORD = process.env.E2E_PASSWORD || 'E2e!Initial-2026';
const CHANGED_PASSWORD = process.env.E2E_CHANGED_PASSWORD || 'E2e!Changed-2026';
const db = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'zongce_db',
  charset: 'utf8mb4',
  connectionLimit: 4,
});

const users = new Map();
const colleges = [];
const classes = [];
let semesterId;
let metricId;

// student_id is capped at 20 chars in the production schema. Keep the caller
// supplied prefix readable while appending a deterministic digest so labels
// such as s1 and s10 cannot truncate into the same identifier.
function uid(label) {
  const digest = crypto.createHash('sha256').update(`${PREFIX}:${label}`).digest('hex').slice(0, 6);
  const readable = `${PREFIX}_${label}`;
  return `${readable.slice(0, 13)}_${digest}`.slice(0, 20);
}
function log(message) { process.stdout.write(`[virtual-school] ${message}\n`); }
async function api(path, options = {}) {
  const headers = { 'content-type': 'application/json', ...(options.token ? { authorization: `Bearer ${options.token}` } : {}) };
  const response = await fetch(`${BASE_URL}${path}`, {
    method: options.method || 'GET', headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let body = null;
  try { body = await response.json(); } catch { body = {}; }
  return { status: response.status, body };
}
function expectStatus(result, expected, label) {
  assert.equal(result.status, expected, `${label}: expected ${expected}, got ${result.status}: ${JSON.stringify(result.body)}`);
}
async function login(studentId, password = INITIAL_PASSWORD) {
  const result = await api('/auth/login', { method: 'POST', body: { student_id: studentId, password } });
  expectStatus(result, 200, `login ${studentId}`);
  assert.ok(result.body.token, `login ${studentId} returned no token`);
  return result.body.token;
}
async function insertUser(conn, { studentId, name, role, collegeId = null, className = null, firstLogin = 1 }) {
  const hash = await bcrypt.hash(INITIAL_PASSWORD, 10);
  const [result] = await conn.query(
    'INSERT INTO users (student_id,name,role,password,class_name,college_id,is_first_login) VALUES (?,?,?,?,?,?,?)',
    [studentId, name, role, hash, className, collegeId, firstLogin],
  );
  users.set(studentId, { id: result.insertId, studentId, role, collegeId, className });
  return result.insertId;
}

async function seed() {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [existing] = await conn.query('SELECT id FROM colleges WHERE name LIKE ?', [`${PREFIX}%`]);
    if (existing.length) throw new Error(`prefix ${PREFIX} already exists; choose E2E_PREFIX or run --cleanup first`);
    const [sem] = await conn.query(
      'INSERT INTO semesters (name,start_date,end_date,submit_deadline,is_active,is_archived) VALUES (?,?,?,?,1,0)',
      [`${PREFIX}-semester`, new Date().toISOString().slice(0, 10), '2099-12-31', '2099-12-01'],
    );
    semesterId = sem.insertId;
    const [metricRows] = await conn.query(
      'SELECT id, score_value FROM metrics WHERE is_active=1 AND requires_proof=0 AND score_type="fixed" AND score_value > 0 LIMIT 1',
    );
    if (metricRows.length) metricId = metricRows[0].id;
    else {
      const [metric] = await conn.query(
        'INSERT INTO metrics (category_id,name,score_type,score_value,max_score,is_active,requires_proof) VALUES (4,?,?,?,?,1,0)',
        [`${PREFIX}-metric`, 'fixed', 1, 1],
      );
      metricId = metric.insertId;
    }
    await insertUser(conn, { studentId: uid('school'), name: `${PREFIX}校级`, role: 'school_admin' });
    for (let ci = 1; ci <= 5; ci += 1) {
      const [college] = await conn.query('INSERT INTO colleges (name,short_name) VALUES (?,?)', [`${PREFIX}学院${ci}`, `E${ci}`]);
      const collegeId = college.insertId;
      colleges.push(collegeId);
      await insertUser(conn, { studentId: uid(`college${ci}`), name: `${PREFIX}院管${ci}`, role: 'college_admin', collegeId });
      const counselorIds = [];
      for (let k = 1; k <= 2; k += 1) {
        counselorIds.push(await insertUser(conn, { studentId: uid(`c${ci}c${k}`), name: `${PREFIX}辅导员${ci}-${k}`, role: 'counselor', collegeId }));
      }
      for (let pi = 1; pi <= 3; pi += 1) for (let ki = 1; ki <= 2; ki += 1) {
        const className = `${PREFIX}专业${pi}-${ki}`;
        classes.push({ collegeId, className, ci, pi, ki });
        const studentIds = [];
        for (let si = 1; si <= 30; si += 1) {
          const studentId = uid(`c${ci}p${pi}k${ki}s${si}`);
          const role = si <= 2 ? 'class_committee' : 'student';
          studentIds.push(await insertUser(conn, { studentId, name: `${PREFIX}学生${ci}-${pi}-${ki}-${si}`, role, collegeId, className }));
        }
        const counselorId = counselorIds[(pi * 2 + ki - 1) % counselorIds.length];
        await conn.query('INSERT INTO counselor_classes (counselor_id,class_name,college_id) VALUES (?,?,?)', [counselorId, className, collegeId]);
        classes[classes.length - 1].studentId = studentIds[2];
        classes[classes.length - 1].committeeId = studentIds[0];
      }
    }
    await conn.commit();
    log(`seeded ${colleges.length} colleges, 15 majors, 30 classes, 900 students; semester=${semesterId}, metric=${metricId}`);
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}

async function runFlow() {
  const school = await login(uid('school'));
  const first = classes[0];
  const other = classes.find(item => item.collegeId !== first.collegeId && item.className === first.className) || classes[6];
  const studentRecord = [...users.values()].find(u => u.id === first.studentId);
  const committeeRecord = [...users.values()].find(u => u.id === first.committeeId);
  const counselorRecord = [...users.values()].find(u => u.role === 'counselor' && u.collegeId === first.collegeId);
  const collegeAdmin = [...users.values()].find(u => u.role === 'college_admin' && u.collegeId === first.collegeId);
  const otherStudent = [...users.values()].find(u => u.id === other.studentId);

  let student = await login(studentRecord.studentId);
  let result = await api('/auth/change-password', { method: 'POST', token: student, body: { old_password: INITIAL_PASSWORD, new_password: CHANGED_PASSWORD } });
  expectStatus(result, 200, 'first-login password change');
  student = result.body.token;
  result = await api('/auth/logout', { method: 'POST', token: student });
  expectStatus(result, 200, 'student logout');
  result = await api('/semesters', { token: student });
  expectStatus(result, 401, 'revoked student token');
  student = await login(studentRecord.studentId, CHANGED_PASSWORD);

  const otherStudentToken = await login(otherStudent.studentId);
  result = await api('/applications', { method: 'POST', token: student, body: { semester_id: semesterId, metric_id: metricId, score_claimed: 1, remark: `${PREFIX}-申报` } });
  expectStatus(result, 201, 'student application');
  const applicationId = result.body.data.id;
  result = await api('/applications', { method: 'POST', token: student, body: { semester_id: semesterId, metric_id: metricId, score_claimed: 1 } });
  expectStatus(result, 409, 'duplicate application');

  const committee = await login(committeeRecord.studentId);
  result = await api(`/applications/${applicationId}/review`, { method: 'PUT', token: committee, body: { status: 'approved', score_approved: 1, review_remark: '通过' } });
  expectStatus(result, 200, 'committee review');
  result = await api('/workflow/submit', { method: 'POST', token: committee, body: { semester_id: semesterId } });
  expectStatus(result, 200, 'class submit');
  const counselor = await login(counselorRecord.studentId);
  result = await api('/workflow/counselor-confirm', { method: 'POST', token: counselor, body: { semester_id: semesterId, class_name: first.className } });
  expectStatus(result, 200, 'counselor confirm');
  const college = await login(uid(`college${first.ci}`));
  result = await api('/workflow/college-submit', { method: 'POST', token: college, body: { semester_id: semesterId, class_name: first.className } });
  expectStatus(result, 200, 'college submit');
  result = await api('/workflow/finalize', { method: 'POST', token: school, body: { semester_id: semesterId, class_name: first.className, college_id: first.collegeId } });
  expectStatus(result, 200, 'school finalize');

  result = await api('/applications', { token: college, query: '' });
  expectStatus(result, 200, 'college application listing');
  const ownUserIds = new Set([...users.values()].filter(row => row.collegeId === first.collegeId).map(row => row.id));
  assert.ok(result.body.data.every(row => ownUserIds.has(Number(row.user_id))), 'college scope leaked');
  result = await api('/users?class_name=' + encodeURIComponent(first.className), { token: college });
  expectStatus(result, 200, 'college class isolation');
  assert.ok(result.body.data.every(row => Number(row.college_id) === first.collegeId), 'same-name class leaked across colleges');
  const otherApp = await api('/applications', { method: 'POST', token: otherStudentToken, body: { semester_id: semesterId, metric_id: metricId, score_claimed: 1 } });
  expectStatus(otherApp, 201, 'other college application');
  result = await api(`/applications/${otherApp.body.data.id}`, { token: college });
  expectStatus(result, 403, 'cross-college application read');
  result = await api(`/workflow/status?semester_id=${semesterId}&class_name=${encodeURIComponent(other.className)}&college_id=${other.collegeId}`, { token: counselor });
  expectStatus(result, 403, 'cross-college workflow access');

  result = await api('/audit-events?limit=100', { token: school });
  expectStatus(result, 200, 'audit query');
  const eventTypes = new Set((result.body.data || []).map(row => row.event_type));
  assert.ok(eventTypes.has('application.created') && eventTypes.has('workflow.transitioned') && eventTypes.has('auth.logout'), 'audit events missing');
  result = await api(`/semesters/${semesterId}/lock`, { method: 'PUT', token: school });
  expectStatus(result, 200, 'semester lock');
  result = await api('/applications', { method: 'POST', token: student, body: { semester_id: semesterId, metric_id: metricId, score_claimed: 1 } });
  expectStatus(result, 400, 'locked semester write');
  log('all representative workflow, isolation, audit, logout and lock assertions passed');
}

async function cleanup() {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [userRows] = await conn.query('SELECT id FROM users WHERE student_id LIKE ?', [`${PREFIX}%`]);
    const ids = userRows.map(row => row.id);
    if (ids.length) {
      const marks = ids.map(() => '?').join(',');
      await conn.query(`DELETE FROM application_logs WHERE operator_id IN (${marks})`, ids);
      await conn.query(`DELETE FROM appeals WHERE user_id IN (${marks}) OR handler_id IN (${marks})`, [...ids, ...ids]);
      await conn.query(`DELETE FROM applications WHERE user_id IN (${marks}) OR reviewer_id IN (${marks})`, [...ids, ...ids]);
      await conn.query(`DELETE FROM counselor_classes WHERE counselor_id IN (${marks})`, ids);
      await conn.query(`DELETE FROM audit_events WHERE actor_id IN (${marks})`, ids);
      await conn.query(`DELETE FROM users WHERE id IN (${marks})`, ids);
    }
    await conn.query('DELETE FROM workflow_states WHERE class_name LIKE ?', [`${PREFIX}%`]);
    await conn.query('DELETE FROM semesters WHERE name=?', [`${PREFIX}-semester`]);
    await conn.query('DELETE FROM colleges WHERE name LIKE ?', [`${PREFIX}%`]);
    await conn.commit();
    log(`cleaned prefix ${PREFIX}`);
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (!args.has('--seed') && !args.has('--run') && !args.has('--cleanup')) {
    console.error('usage: node scripts/virtual-school-e2e.js [--seed] [--run] [--cleanup]'); process.exitCode = 2; return;
  }
  try {
    if (args.has('--cleanup')) await cleanup();
    if (args.has('--seed')) await seed();
    if (args.has('--run')) {
      if (!semesterId) {
        const [semesters] = await db.query('SELECT id FROM semesters WHERE name=?', [`${PREFIX}-semester`]);
        semesterId = semesters[0]?.id;
        const [metrics] = await db.query('SELECT id FROM metrics WHERE id IS NOT NULL AND is_active=1 LIMIT 1');
        metricId = metrics[0]?.id;
        const [rows] = await db.query('SELECT id,student_id,role,college_id,class_name FROM users WHERE student_id LIKE ?', [`${PREFIX}%`]);
        rows.forEach(row => users.set(row.student_id, { id: row.id, studentId: row.student_id, role: row.role, collegeId: row.college_id, className: row.class_name }));
        const [classRows] = await db.query('SELECT DISTINCT college_id,class_name FROM users WHERE student_id LIKE ? AND class_name IS NOT NULL', [`${PREFIX}%`]);
        classRows.forEach(row => classes.push({ collegeId: row.college_id, className: row.class_name }));
        for (const item of classes) {
          const members = [...users.values()].filter(row => row.collegeId === item.collegeId && row.className === item.className);
          item.studentId = members.find(row => row.role === 'student')?.id; item.committeeId = members.find(row => row.role === 'class_committee')?.id;
          item.ci = Number(String(item.className).match(/专业(\d+)/)?.[1] || 1);
        }
      }
      assert.ok(semesterId && metricId && classes.length, 'seed data not found; run --seed first');
      await runFlow();
    }
  } catch (error) { console.error(`[virtual-school] FAILED: ${error.stack || error}`); process.exitCode = 1; }
  finally { await db.end(); }
}
main();
