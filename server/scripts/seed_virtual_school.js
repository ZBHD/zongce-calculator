#!/usr/bin/env node
/*
 * Deterministic virtual-school fixture for end-to-end testing.
 * Safe by default: --dry-run is the default, --apply is required to write,
 * and --reset only removes rows carrying this fixture's prefixes.
 */
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const pool = require('../src/config/db');

const PREFIX = 'VIRT26';
const COLLEGE_PREFIX = '综测演练学院';
const PASSWORD = process.env.VIRTUAL_FIXTURE_PASSWORD || `${crypto.randomBytes(18).toString('base64url')}!A1`;
const args = new Set(process.argv.slice(2));
const apply = args.has('--apply');
const reset = args.has('--reset');
const withApplications = args.has('--with-applications');
const credentialsArg = process.argv.find(value => value.startsWith('--credentials-file='));
const credentialsFile = credentialsArg ? credentialsArg.slice('--credentials-file='.length) : null;

const colleges = ['信息工程学院', '经济管理学院', '人文艺术学院', '智能制造学院', '公共基础学院'];
const majors = ['计算机科学与技术', '数据科学与大数据技术', '软件工程'];
const classCount = colleges.length * majors.length * 2;
const studentCount = classCount * 30;
const committeeCount = classCount * 2;
const counselorCount = colleges.length * 2;

function idFor(kind, number) { return `${PREFIX}${kind}${String(number).padStart(4, '0')}`; }
function className(collegeIndex, majorIndex, classIndex) {
  return `2026级${majors[majorIndex]}${classIndex + 1}班`;
}
function committeeIndexes(seed) {
  let value = 2166136261;
  for (const ch of seed) value = Math.imul(value ^ ch.charCodeAt(0), 16777619) >>> 0;
  const first = value % 30;
  const second = ((value >>> 8) % 29 + first + 1) % 30;
  return new Set([first, second]);
}
function fixtureCollegeName(index) { return `${COLLEGE_PREFIX}${index + 1}-${colleges[index]}`; }
function usage() {
  console.log('用法: node server/scripts/seed_virtual_school.js [--dry-run] [--apply] [--reset] [--with-applications] [--credentials-file=PATH]');
  console.log('默认 dry-run；写入需 --apply；--reset 仅清理本脚本前缀数据，不能单独执行。');
}

async function countExisting() {
  const [[user]] = await pool.query('SELECT COUNT(*) AS count FROM users WHERE student_id LIKE ?', [`${PREFIX}%`]);
  const [[college]] = await pool.query('SELECT COUNT(*) AS count FROM colleges WHERE name LIKE ?', [`${COLLEGE_PREFIX}%`]);
  return { users: Number(user.count), colleges: Number(college.count) };
}

async function resetFixture(conn) {
  const [collegeRows] = await conn.query('SELECT id FROM colleges WHERE name LIKE ?', [`${COLLEGE_PREFIX}%`]);
  const [userRows] = await conn.query('SELECT id FROM users WHERE student_id LIKE ?', [`${PREFIX}%`]);
  const collegeIds = collegeRows.map(row => row.id);
  const userIds = userRows.map(row => row.id);
  if (userIds.length) {
    const p = userIds.map(() => '?').join(',');
    const [applicationRows] = await conn.query(`SELECT id FROM applications WHERE user_id IN (${p})`, userIds);
    const applicationIds = applicationRows.map(row => row.id);
    if (applicationIds.length) {
      const ap = applicationIds.map(() => '?').join(',');
      await conn.query(`DELETE FROM appeals WHERE application_id IN (${ap})`, applicationIds);
      await conn.query(`DELETE FROM application_logs WHERE application_id IN (${ap})`, applicationIds);
    }
    // Delete children explicitly because legacy schemas do not cascade every FK.
    for (const table of ['applications', 'draft_submissions', 'score_summaries', 'login_logs', 'file_uploads']) {
      try { await conn.query(`DELETE FROM ${table} WHERE user_id IN (${p})`, userIds); } catch (_) { /* table may not have user_id */ }
    }
    try { await conn.query(`DELETE FROM audit_events WHERE actor_id IN (${p})`, userIds); } catch (_) { /* optional on legacy schemas */ }
    // 公告发布者外键阻止用户删除；保留生产数据时只清理本 fixture 发布的公告。
    try { await conn.query(`DELETE FROM announcements WHERE created_by IN (${p})`, userIds); } catch (_) { /* optional on legacy schemas */ }
    await conn.query(`DELETE FROM counselor_classes WHERE counselor_id IN (${p})`, userIds);
    await conn.query(`DELETE FROM users WHERE id IN (${p})`, userIds);
  }
  if (collegeIds.length) {
    const p = collegeIds.map(() => '?').join(',');
    await conn.query(`DELETE FROM workflow_states WHERE college_id IN (${p})`, collegeIds);
    await conn.query(`DELETE FROM metrics WHERE college_id IN (${p})`, collegeIds);
    await conn.query(`DELETE FROM colleges WHERE id IN (${p})`, collegeIds);
  }
  // Remove the fixture semester by its stable name, after dependent rows.
  const [[semester]] = await conn.query('SELECT id FROM semesters WHERE name=?', [`${PREFIX}-2026-2027-1`]);
  if (semester) {
    await conn.query('DELETE FROM workflow_states WHERE semester_id=?', [semester.id]);
    await conn.query('DELETE FROM applications WHERE semester_id=?', [semester.id]);
    await conn.query('DELETE FROM score_summaries WHERE semester_id=?', [semester.id]);
    await conn.query('DELETE FROM draft_submissions WHERE semester_id=?', [semester.id]);
    await conn.query('DELETE FROM semesters WHERE id=?', [semester.id]);
  }
}

async function seed(conn) {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  let sampleMetricId = null;
  if (withApplications) {
    const [[metric]] = await conn.query('SELECT id FROM metrics WHERE is_active=1 AND requires_proof=0 ORDER BY id LIMIT 1');
    if (!metric) throw new Error('没有可用于样例申报的 active 且无需附件指标，请先初始化 metrics');
    sampleMetricId = metric.id;
  }
  const collegeIds = [];
  for (let i = 0; i < colleges.length; i += 1) {
    const [result] = await conn.query(
      'INSERT INTO colleges (name, short_name) VALUES (?, ?)',
      [fixtureCollegeName(i), `演练${i + 1}院`]
    );
    collegeIds.push(result.insertId);
  }
  const [semesterResult] = await conn.query(
    'INSERT INTO semesters (name, start_date, end_date, submit_deadline, is_active, is_archived) VALUES (?, ?, ?, ?, 1, 0)',
    [`${PREFIX}-2026-2027-1`, '2026-09-01', '2027-01-31', '2026-12-31']
  );
  const semesterId = semesterResult.insertId;
  const accounts = [];
  const schoolId = await insertUser(conn, {
    studentId: idFor('SA', 1), name: '演练校级管理员', role: 'school_admin', collegeId: null, className: null, passwordHash,
  });
  accounts.push({ role: 'school_admin', student_id: idFor('SA', 1), password: PASSWORD, id: schoolId });
  const counselorsByCollege = [];
  for (let i = 0; i < colleges.length; i += 1) {
    const adminId = await insertUser(conn, { studentId: idFor('CA', i + 1), name: `${colleges[i]}管理员`, role: 'college_admin', collegeId: collegeIds[i], className: null, passwordHash });
    accounts.push({ role: 'college_admin', student_id: idFor('CA', i + 1), password: PASSWORD, college_id: collegeIds[i], id: adminId });
    counselorsByCollege[i] = [];
    for (let c = 0; c < 2; c += 1) {
      const studentId = idFor('CO', i * 2 + c + 1);
      const counselorId = await insertUser(conn, { studentId, name: `${colleges[i]}辅导员${c + 1}`, role: 'counselor', collegeId: collegeIds[i], className: null, passwordHash });
      counselorsByCollege[i].push(counselorId);
      accounts.push({ role: 'counselor', student_id: studentId, password: PASSWORD, college_id: collegeIds[i], id: counselorId });
    }
  }
  const classes = [];
  let studentNo = 1;
  for (let ci = 0; ci < colleges.length; ci += 1) {
    const counselorClasses = [[], []];
    let classOrdinal = 0;
    for (let mi = 0; mi < majors.length; mi += 1) {
      for (let bi = 0; bi < 2; bi += 1) {
        const class_name = className(ci, mi, bi);
        const committeeIndexesForClass = committeeIndexes(class_name);
        classes.push({ class_name, college_id: collegeIds[ci], major: majors[mi] });
        counselorClasses[classOrdinal % 2].push(class_name);
        const ids = [];
        for (let si = 0; si < 30; si += 1) {
          const committee = committeeIndexesForClass.has(si);
          const studentId = idFor('ST', studentNo++);
          const userId = await insertUser(conn, { studentId, name: `${majors[mi]}学生${String(si + 1).padStart(2, '0')}`, role: committee ? 'class_committee' : 'student', collegeId: collegeIds[ci], className: class_name, passwordHash });
          ids.push({ userId, studentId, committee });
          if (accounts.length < 9 && (committee || si === 2)) accounts.push({ role: committee ? 'class_committee' : 'student', student_id: studentId, password: PASSWORD, college_id: collegeIds[ci], class_name, id: userId });
        }
        if (withApplications) {
          const sampleStudents = ids.filter(item => !item.committee);
          for (let si = 0; si < 2; si += 1) {
            const c = sampleStudents[si];
            const status = si === 0 ? 'pending' : 'approved';
            await conn.query('INSERT INTO applications (user_id, semester_id, metric_id, score_claimed, score_approved, status, workflow_stage, remark) VALUES (?, ?, ?, 1.00, IF(?=\'approved\', 1.00, NULL), ?, \'class_review\', ?)', [c.userId, semesterId, sampleMetricId, status, status, `虚拟演练样例-${class_name}`]);
          }
        }
        await conn.query('INSERT INTO workflow_states (semester_id, college_id, class_name, stage) VALUES (?, ?, ?, \'student_filling\')', [semesterId, collegeIds[ci], class_name]);
        classOrdinal += 1;
      }
    }
    for (let c = 0; c < 2; c += 1) {
      for (const class_name of counselorClasses[c]) await conn.query('INSERT INTO counselor_classes (counselor_id, class_name, college_id) VALUES (?, ?, ?)', [counselorsByCollege[ci][c], class_name, collegeIds[ci]]);
    }
  }
  return { collegeIds, semesterId, classes };
}

async function insertUser(conn, { studentId, name, role, collegeId, className, passwordHash }) {
  const [result] = await conn.query('INSERT INTO users (student_id, name, role, college_id, class_name, password, is_first_login) VALUES (?, ?, ?, ?, ?, ?, 1)', [studentId, name, role, collegeId, className, passwordHash]);
  return result.insertId;
}

async function main() {
  if (args.has('--help')) { usage(); return; }
  if (reset && !apply) throw new Error('--reset 必须与 --apply 一起使用');
  const target = { colleges: 5, majors: 15, classes: classCount, students: studentCount, class_committee: committeeCount, counselors: counselorCount };
  if (!apply) {
    console.log(JSON.stringify({ mode: 'dry-run', reset: false, withApplications, target }, null, 2));
    return;
  }
  const existing = await countExisting();
  console.log(JSON.stringify({ mode: 'apply', reset, withApplications, target, existing }, null, 2));
  if (!reset && (existing.users > 0 || existing.colleges > 0)) {
    throw new Error('检测到已有虚拟院校数据；如需重建请显式追加 --reset');
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    if (reset) await resetFixture(conn);
    const result = await seed(conn);
    await conn.commit();
    console.log('虚拟院校写入完成:', { colleges: result.collegeIds.length, classes: result.classes.length, students: studentCount, semester_id: result.semesterId });
    const credentials = {
      password: PASSWORD,
      accounts: {
        school_admin: `${PREFIX}SA0001`,
        college_admin: `${PREFIX}CA0001`,
        counselor: `${PREFIX}CO0001`,
        student: `${PREFIX}ST0001`,
      },
    };
    if (credentialsFile) {
      fs.writeFileSync(credentialsFile, `${JSON.stringify(credentials, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      try { fs.chmodSync(credentialsFile, 0o600); } catch (_) { /* Windows ACLs are managed by the caller */ }
      console.log('测试账号凭据已写入临时文件:', credentialsFile);
    } else {
      console.log(`测试账号密码统一为: ${PASSWORD}`);
      console.log('代表测试账号:', credentials.accounts);
    }
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally { conn.release(); }
}

main().catch(error => {
  console.error('[seed_virtual_school] 失败:', error.message || error.code || error);
  process.exitCode = 1;
}).finally(() => pool.end());
