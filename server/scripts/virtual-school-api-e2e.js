#!/usr/bin/env node
/* Black-box API matrix for the VIRT26 fixture. Credentials come from env only. */
const assert = require('node:assert/strict');
const BASE = (process.env.E2E_BASE_URL || 'http://127.0.0.1:3001/api').replace(/\/$/, '');
const PREFIX = process.env.E2E_PREFIX || 'VIRT26';
const PASSWORD = process.env.E2E_PASSWORD;
if (!PASSWORD) throw new Error('E2E_PASSWORD is required');
const changedPassword = process.env.E2E_CHANGED_PASSWORD || `Tmp-${Date.now()}!Qz`;
const cookieJar = new Map();
let csrfToken = '';
const out = message => process.stdout.write(`[api-e2e] ${message}\n`);
function captureCookies(response) {
  const values = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie() : (response.headers.get('set-cookie') || '').split(/,(?=[^;]+=[^;]+)/);
  for (const value of values) {
    const pair = String(value).split(';', 1)[0];
    const index = pair.indexOf('=');
    if (index < 0) continue;
    const name = pair.slice(0, index);
    const content = pair.slice(index + 1);
    if (!content) cookieJar.delete(name); else cookieJar.set(name, content);
    if (name === 'zongce_csrf') csrfToken = decodeURIComponent(content || '');
  }
}
function cookieHeader() { return [...cookieJar].map(([name, value]) => `${name}=${value}`).join('; '); }
async function request(path, token, options = {}) {
  const method = options.method || 'GET';
  const headers = { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const cookie = cookieHeader();
  if (cookie) headers.cookie = cookie;
  if (csrfToken && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) headers['x-csrf-token'] = csrfToken;
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  captureCookies(response);
  let body = {}; try { body = await response.json(); } catch (_) { /* non-JSON */ }
  return { status: response.status, body };
}
async function multipart(path, token, fileName, bytes, mime = 'application/octet-stream', field = 'file') {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type: mime }), fileName);
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const cookie = cookieHeader();
  if (cookie) headers.cookie = cookie;
  if (csrfToken) headers['x-csrf-token'] = csrfToken;
  const response = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: form });
  captureCookies(response);
  let body = {}; try { body = await response.json(); } catch (_) { /* non-JSON */ }
  return { status: response.status, body };
}
function status(result, expected, label) {
  assert.equal(result.status, expected, `${label}: ${result.status} ${JSON.stringify(result.body)}`);
}
async function login(id, password = PASSWORD) {
  const result = await request('/auth/login', null, { method: 'POST', body: { student_id: id, password } });
  status(result, 200, `login ${id}`); assert.ok(result.body.token || cookieJar.has('zongce_session')); return result.body.token || null;
}
async function main() {
  const school = await login(`${PREFIX}SA0001`);
  const firstUsersPage = await request('/users?page=1&pageSize=100', school);
  status(firstUsersPage, 200, 'school user list');
  const users = [...(firstUsersPage.body.data || [])];
  const totalUsers = Number(firstUsersPage.body.total || users.length);
  for (let page = 2; users.length < totalUsers; page += 1) {
    const pageResult = await request(`/users?page=${page}&pageSize=100`, school);
    status(pageResult, 200, `school user list page ${page}`);
    users.push(...(pageResult.body.data || []));
    if (!(pageResult.body.data || []).length) break;
  }
  assert.ok(users.length >= 900, `expected >=900 users, got ${users.length}`);
  const semesters = await request('/semesters', school); status(semesters, 200, 'semester list');
  const fixtureSemester = (semesters.body.data || []).find(item => item.name === `${PREFIX}-2026-2027-1`);
  assert.ok(fixtureSemester, 'fixture semester missing');
  const semesterId = fixtureSemester.id;
  const metrics = await request('/metrics', school); status(metrics, 200, 'metrics');
  const flatMetrics = [];
  for (const category of metrics.body.data || []) for (const child of category.children || []) flatMetrics.push(...(child.metrics || []));
  const metric = flatMetrics.find(item => Number(item.requires_proof) === 0 && item.score_type === 'fixed' && Number(item.score_value) > 0);
  assert.ok(metric, 'no fixed metric without proof available');

  const classes = [...new Map(users.filter(u => u.role === 'student' && u.class_name)
    .map(u => [`${u.college_id}:${u.class_name}`, { collegeId: u.college_id, className: u.class_name }])).values()];
  assert.equal(classes.length, 30, `expected 30 classes, got ${classes.length}`);
  // Pick a class with a fresh student so the runner remains repeatable after prior runs.
  let first; let own; let student; let committee;
  for (const candidate of classes) {
    const members = users.filter(u => String(u.college_id) === String(candidate.collegeId) && u.class_name === candidate.className);
    const available = members.filter(u => u.role === 'student');
    for (const candidateStudent of available) {
      const existing = await request(`/applications?user_id=${candidateStudent.id}&semester_id=${semesterId}`, school);
      const workflow = await request(`/workflow/status?semester_id=${semesterId}&class_name=${encodeURIComponent(candidate.className)}&college_id=${candidate.collegeId}`, school);
      if (existing.status === 200 && !(existing.body.data || []).length && workflow.status === 200 && workflow.body.data?.stage === 'student_filling') { first = candidate; own = members; student = candidateStudent; break; }
    }
    if (first) { committee = members.find(u => u.role === 'class_committee'); break; }
  }
  assert.ok(first && student && committee, 'no fresh student/class available; reset fixture before rerun');
  const other = classes.find(item => String(item.collegeId) !== String(first.collegeId) && item.className === first.className);
  assert.ok(other, 'fixture must include same-name class in another college');
  const counselorCandidates = [...new Set(users.filter(u => u.role === 'counselor' && String(u.college_id) === String(first.collegeId)).map(u => u.student_id))];
  assert.ok(student && committee && counselorCandidates.length, 'fixture role records missing');
  let counselorId;
  for (const id of counselorCandidates) {
    const t = await login(id);
    const links = await request(`/counselor-classes?counselor_id=${encodeURIComponent(users.find(u => u.student_id === id).id)}`, school);
    if (links.status === 200 && (links.body.data || []).some(row => row.class_name === first.className && String(row.college_id) === String(first.collegeId))) { counselorId = id; break; }
    void t;
  }
  assert.ok(counselorId, 'no counselor mapped to representative class');
  const collegeAdmin = users.find(u => u.role === 'college_admin' && String(u.college_id) === String(first.collegeId));
  assert.ok(collegeAdmin, 'college admin missing');

  let studentToken = await login(student.student_id);
  let result = await request('/auth/change-password', studentToken, { method: 'POST', body: { old_password: PASSWORD, new_password: changedPassword } });
  status(result, 200, 'change password'); studentToken = result.body.token;
  result = await request('/auth/logout', studentToken, { method: 'POST' }); status(result, 200, 'logout');
  result = await request('/semesters', studentToken); status(result, 401, 'revoked token');
  studentToken = await login(student.student_id, changedPassword);

  result = await request('/applications', studentToken, { method: 'POST', body: { semester_id: semesterId, metric_id: metric.id, score_claimed: Number(metric.score_value), remark: 'API E2E' } });
  status(result, 201, 'student create application'); const appId = result.body.data.id;
  result = await request('/applications', studentToken, { method: 'POST', body: { semester_id: semesterId, metric_id: metric.id, score_claimed: Number(metric.score_value) } }); status(result, 409, 'duplicate application');

  const committeeToken = await login(committee.student_id);
  result = await request(`/applications/${appId}/review`, committeeToken, { method: 'PUT', body: { status: 'approved', score_approved: Number(metric.score_value), review_remark: 'API E2E 通过' } }); status(result, 200, 'committee review');
  const classApps = await request(`/applications?semester_id=${semesterId}`, committeeToken);
  if (classApps.status === 200) {
    for (const pending of classApps.body.data || []) {
      if (pending.status !== 'pending' || String(pending.user_id) === String(committee.id) || String(pending.id) === String(appId)) continue;
      const review = await request(`/applications/${pending.id}/review`, committeeToken, { method: 'PUT', body: { status: 'approved', score_approved: Number(pending.score_claimed) } });
      status(review, 200, `settle existing application ${pending.id}`);
    }
  }
  result = await request('/workflow/submit', committeeToken, { method: 'POST', body: { semester_id: semesterId } }); status(result, 200, 'class submit');
  const counselorToken = await login(counselorId);
  result = await request('/workflow/counselor-confirm', counselorToken, { method: 'POST', body: { semester_id: semesterId, class_name: first.className } }); status(result, 200, 'counselor confirm');
  const collegeToken = await login(collegeAdmin.student_id);
  result = await request('/workflow/college-submit', collegeToken, { method: 'POST', body: { semester_id: semesterId, class_name: first.className } }); status(result, 200, 'college submit');
  result = await request('/workflow/finalize', school, { method: 'POST', body: { semester_id: semesterId, class_name: first.className, college_id: first.collegeId } }); status(result, 200, 'school finalize');

  const otherStudent = users.find(u => String(u.college_id) === String(other.collegeId) && u.class_name === other.className && u.role === 'student');
  assert.ok(otherStudent);
  const otherToken = await login(otherStudent.student_id);
  result = await request('/applications', otherToken, { method: 'POST', body: { semester_id: semesterId, metric_id: metric.id, score_claimed: Number(metric.score_value) } });
  status(result, 201, 'other-college application');
  result = await request(`/applications/${result.body.data.id}`, collegeToken); status(result, 403, 'cross-college application read');
  result = await request(`/workflow/status?semester_id=${semesterId}&class_name=${encodeURIComponent(other.className)}&college_id=${other.collegeId}`, counselorToken); status(result, 403, 'cross-college workflow read');

  // Rejected application -> student appeal -> counselor decision.
  let appealStudent;
  for (const candidate of own.filter(u => u.role === 'student' && u.id !== student.id)) {
    const existing = await request(`/applications?user_id=${candidate.id}&semester_id=${semesterId}`, school);
    if (existing.status === 200 && !(existing.body.data || []).length) { appealStudent = candidate; break; }
  }
  assert.ok(appealStudent, 'appeal student missing');
  const appealToken = await login(appealStudent.student_id);
  result = await request('/applications', appealToken, { method: 'POST', body: { semester_id: semesterId, metric_id: metric.id, score_claimed: Number(metric.score_value) } });
  status(result, 201, 'appeal application create'); const appealAppId = result.body.data.id;
  result = await request(`/applications/${appealAppId}/review`, committeeToken, { method: 'PUT', body: { status: 'rejected', review_remark: '请补充材料' } }); status(result, 200, 'reject application');
  result = await request('/appeals', appealToken, { method: 'POST', body: { application_id: appealAppId, reason: '补充证明材料并请求复核该项申报' } }); status(result, 201, 'create appeal');
  result = await request(`/appeals/${result.body.data.id}/handle`, counselorToken, { method: 'PUT', body: { status: 'approved', handler_remark: '复核通过', score_approved: Number(metric.score_value) } }); status(result, 200, 'handle appeal');

  // Report scope, upload content validation and metrics-import role/content gates.
  result = await request(`/report/${appealStudent.id}/${semesterId}`, studentToken); status(result, 403, 'student cross-user report denied');
  result = await request(`/report/${student.id}/${semesterId}`, collegeToken); status(result, 200, 'college report');
  result = await multipart('/upload', studentToken, 'fake.png', Buffer.from('not-an-image')); status(result, 400, 'spoofed upload rejected');
  result = await request('/metrics-import/parse', studentToken, { method: 'POST', body: {} }); status(result, 403, 'student metrics import denied');
  result = await multipart('/metrics-import/parse', collegeToken, 'metrics.xlsx', Buffer.from('not-an-xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'document'); status(result, 400, 'spoofed metrics import rejected');

  // Concurrent duplicate submissions: exactly one request may create a row.
  const raceStudent = own.find(u => u.role === 'student' && u.id !== student.id && u.id !== appealStudent.id);
  const raceMetric = flatMetrics.find(item => item.id !== metric.id && Number(item.requires_proof) === 0 && item.score_type === 'fixed' && Number(item.score_value) > 0);
  if (raceStudent && raceMetric) {
    const raceToken = await login(raceStudent.student_id);
    const attempts = await Promise.all(Array.from({ length: 5 }, () => request('/applications', raceToken, { method: 'POST', body: { semester_id: semesterId, metric_id: raceMetric.id, score_claimed: Number(raceMetric.score_value) } })));
    assert.equal(attempts.filter(item => item.status === 201).length, 1, 'concurrent duplicate submission was not serialized');
    assert.equal(attempts.filter(item => item.status === 409).length, 4, 'concurrent duplicate submission returned unexpected statuses');
  }

  result = await request('/audit-events?page=1&page_size=200', school); status(result, 200, 'audit query');
  const eventTypes = new Set((result.body.data || []).map(row => row.event_type));
  for (const expected of ['auth.login', 'auth.logout', 'application.created', 'workflow.transitioned']) assert.ok(eventTypes.has(expected), `audit missing ${expected}`);
  result = await request(`/semesters/${semesterId}/lock`, school, { method: 'PUT' }); status(result, 200, 'lock semester');
  result = await request('/applications', studentToken, { method: 'POST', body: { semester_id: semesterId, metric_id: metric.id, score_claimed: Number(metric.score_value) } }); status(result, 400, 'locked semester rejects writes');
  out(`PASS: ${users.length} users, ${classes.length} classes; workflow/isolation/audit/logout/lock verified (semester=${semesterId}, metric=${metric.id})`);
}
main().catch(error => { console.error(`[api-e2e] FAILED: ${error.stack || error}`); process.exitCode = 1; });
