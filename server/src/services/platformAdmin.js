const pool = require('../config/db');
const crypto = require('crypto');

const DEFAULT_SETTINGS = {
  maintenance_mode: false,
  default_session_hours: 168,
  login_failure_window_minutes: 15,
  audit_retention_days: 180,
  upload_max_bytes: 10 * 1024 * 1024,
};
const SETTING_LIMITS = {
  maintenance_mode: { type: 'boolean' },
  default_session_hours: { type: 'integer', min: 1, max: 720 },
  login_failure_window_minutes: { type: 'integer', min: 1, max: 1440 },
  audit_retention_days: { type: 'integer', min: 1, max: 3650 },
  upload_max_bytes: { type: 'integer', min: 1024, max: 1024 * 1024 * 1024 },
};

async function getOverview() {
  const [[[users]], [[colleges]], [[semesters]], [[applications]], [[audit]]] = await Promise.all([
    pool.query("SELECT COUNT(*) AS total, SUM(is_archived=0) AS active FROM users"),
    pool.query('SELECT COUNT(*) AS total FROM colleges'),
    pool.query('SELECT COUNT(*) AS total, SUM(is_active=1) AS active FROM semesters'),
    pool.query("SELECT COUNT(*) AS total, SUM(status='pending') AS pending, SUM(status='approved') AS approved, SUM(status='rejected') AS rejected, SUM(status='appealing') AS appealing FROM applications"),
    pool.query("SELECT COUNT(*) AS last24h, SUM(outcome='failure') AS failures, SUM(outcome='denied') AS denied FROM audit_events WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)"),
  ]);
  const [byRole] = await pool.query('SELECT role, COUNT(*) AS count FROM users GROUP BY role');
  return {
    users: { total: Number(users?.total || 0), active: Number(users?.active || 0), by_role: byRole || [] },
    colleges: { total: Number(colleges?.total || 0) },
    semesters: { total: Number(semesters?.total || 0), active: Number(semesters?.active || 0) },
    applications: Object.fromEntries(['total', 'pending', 'approved', 'rejected', 'appealing'].map((key) => [key, Number(applications?.[key] || 0)])),
    audit: { last24h: Number(audit?.last24h || 0), failures: Number(audit?.failures || 0), denied: Number(audit?.denied || 0) },
  };
}

async function getRegistry() {
  const [[row]] = await pool.query('SELECT id, instance_name, platform_domain, status, created_at, updated_at FROM platform_registry WHERE id=1');
  return row || { id: 1, instance_name: '', platform_domain: '', status: 'enabled' };
}

async function updateRegistry(values) {
  const allowed = ['instance_name', 'platform_domain', 'status'];
  const inputKeys = Object.keys(values || {});
  if (inputKeys.some((key) => !allowed.includes(key))) throw Object.assign(new Error('仅允许修改平台注册白名单字段'), { status: 400 });
  const updates = allowed.filter((key) => Object.prototype.hasOwnProperty.call(values || {}, key));
  if (!updates.length) return getRegistry();
  const statusValues = ['enabled', 'maintenance', 'readonly', 'archived'];
  for (const key of updates) {
    if (key === 'status' && !statusValues.includes(values[key])) throw Object.assign(new Error('注册状态无效'), { status: 400 });
    if (key !== 'status' && (typeof values[key] !== 'string' || values[key].length > 255)) throw Object.assign(new Error('注册信息无效'), { status: 400 });
  }
  const sets = updates.map((key) => `${key}=?`).join(', ');
  await pool.query(`UPDATE platform_registry SET ${sets} WHERE id=1`, updates.map((key) => values[key]));
  return getRegistry();
}

async function listAccounts({ page = 1, pageSize = 20, role, archived } = {}) {
  const where = ["role='super_admin'"];
  const params = [];
  if (role && role === 'super_admin') { where.push('role=?'); params.push(role); }
  if (archived !== undefined) { where.push('is_archived=?'); params.push(archived ? 1 : 0); }
  const clause = `WHERE ${where.join(' AND ')}`;
  const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM users ${clause}`, params);
  const [rows] = await pool.query(`SELECT id, student_id, name, role, college_id, class_name, is_first_login, is_archived, created_at, updated_at FROM users ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return { rows, total: Number(count?.total || 0), page, page_size: pageSize };
}

async function getAccount(id) {
  const [[row]] = await pool.query('SELECT id, student_id, name, role, is_archived, is_first_login FROM users WHERE id=? AND role=\'super_admin\'', [id]);
  return row || null;
}

async function setAccountArchived(id, archived, actorId) {
  const before = await getAccount(id);
  if (!before) return null;
  await pool.query('UPDATE users SET is_archived=? WHERE id=? AND role=\'super_admin\'', [archived ? 1 : 0, id]);
  await pool.query(
    `INSERT INTO platform_session_revocations (user_id, revoked_at, revoked_by)
     VALUES (?, CURRENT_TIMESTAMP, ?)
     ON DUPLICATE KEY UPDATE revoked_at=CURRENT_TIMESTAMP, revoked_by=VALUES(revoked_by)`,
    [id, actorId || null],
  );
  return { ...before, is_archived: archived ? 1 : 0 };
}

async function revokeSessions(id, actorId) {
  const account = await getAccount(id);
  if (!account) return null;
  await pool.query(
    `INSERT INTO platform_session_revocations (user_id, revoked_at, revoked_by)
     VALUES (?, CURRENT_TIMESTAMP, ?)
     ON DUPLICATE KEY UPDATE revoked_at=CURRENT_TIMESTAMP, revoked_by=VALUES(revoked_by)`,
    [id, actorId || null],
  );
  return { id: account.id, revoked: true };
}

function parseSettingValue(key, value) {
  const spec = SETTING_LIMITS[key];
  if (!spec) return null;
  if (spec.type === 'boolean') return typeof value === 'boolean' ? value : null;
  if (!Number.isInteger(value) || value < spec.min || value > spec.max) return null;
  return value;
}

async function getSettings() {
  const [rows] = await pool.query('SELECT setting_key, setting_value FROM platform_settings');
  const settings = { ...DEFAULT_SETTINGS };
  for (const row of rows || []) {
    if (Object.prototype.hasOwnProperty.call(settings, row.setting_key)) {
      try {
        settings[row.setting_key] = typeof row.setting_value === 'string'
          ? JSON.parse(row.setting_value)
          : row.setting_value;
      } catch (_) { /* retain default */ }
    }
  }
  return settings;
}

async function updateSettings(values, actorId) {
  const input = values || {};
  const keys = Object.keys(input);
  if (!keys.length || keys.some((key) => !Object.prototype.hasOwnProperty.call(SETTING_LIMITS, key))) {
    throw Object.assign(new Error('仅允许修改平台白名单配置'), { status: 400 });
  }
  const normalized = {};
  for (const key of keys) {
    const parsed = parseSettingValue(key, input[key]);
    if (parsed === null) throw Object.assign(new Error(`配置项 ${key} 无效`), { status: 400 });
    normalized[key] = parsed;
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const key of keys) {
      await connection.query('INSERT INTO platform_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value), updated_by=VALUES(updated_by)', [key, JSON.stringify(normalized[key]), actorId || null]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getSettings();
}

async function listAudit(query = {}) {
  const page = Math.max(Number.parseInt(query.page || 1, 10) || 1, 1);
  const pageSize = Math.min(Math.max(Number.parseInt(query.page_size || 50, 10) || 50, 1), 200);
  const where = []; const params = [];
  const fields = ['event_type', 'outcome', 'actor_role', 'request_id', 'target_type', 'target_id'];
  for (const field of fields) if (query[field]) { where.push(`${field}=?`); params.push(String(query[field]).slice(0, 255)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM audit_events ${clause}`, params);
  const [rows] = await pool.query(`SELECT id,event_type,actor_id,actor_role,tenant_id,request_id,ip,user_agent,outcome,failure_reason,target_type,target_id,metadata,before_state,after_state,created_at FROM audit_events ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return { rows, total: Number(count?.total || 0), page, page_size: pageSize };
}

async function getAuditById(id) {
  const [[row]] = await pool.query('SELECT id,event_type,actor_id,actor_role,tenant_id,request_id,ip,user_agent,outcome,failure_reason,target_type,target_id,metadata,before_state,after_state,created_at FROM audit_events WHERE id=?', [id]);
  return row || null;
}

function cleanText(value, max = 255) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function schoolIdFor(input) {
  const value = cleanText(input, 64);
  return value || `school_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

async function listSchools({ page = 1, pageSize = 20, status } = {}) {
  const where = []; const params = [];
  if (status) { where.push('status=?'); params.push(cleanText(status, 32)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM platform_schools ${clause}`, params);
  const [rows] = await pool.query(`SELECT id, school_id, instance_id, school_code, name, status, current_version, health_status, created_at, updated_at FROM platform_schools ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return { rows, total: Number(count?.total || 0), page, page_size: pageSize };
}

async function createSchool(input, actorId) {
  const schoolCode = cleanText(input?.school_code, 64);
  const name = cleanText(input?.name, 160);
  if (!schoolCode || !name) throw Object.assign(new Error('学校编码和名称不能为空'), { status: 400, code: 'SCHOOL_FIELDS_REQUIRED' });
  const schoolId = schoolIdFor(input?.school_id);
  const instanceId = cleanText(input?.instance_id, 96) || `instance_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  await pool.query('INSERT INTO platform_schools (school_id, instance_id, school_code, name, status, created_by, updated_by) VALUES (?, ?, ?, ?, \'draft\', ?, ?)', [schoolId, instanceId, schoolCode, name, actorId || null, actorId || null]);
  const [[row]] = await pool.query('SELECT id, school_id, instance_id, school_code, name, status, current_version, health_status, created_at, updated_at FROM platform_schools WHERE school_id=?', [schoolId]);
  return row;
}

async function listAuthorizations({ schoolId, page = 1, pageSize = 20 } = {}) {
  const where = []; const params = [];
  if (schoolId) { where.push('school_id=?'); params.push(schoolId); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM school_authorizations ${clause}`, params);
  const [rows] = await pool.query(`SELECT id, school_id, instance_id, license_id, license_version, modules, plan_version, package_sha256, key_id, status, not_before, expires_at, revoked_at, last_verified_at FROM school_authorizations ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return { rows, total: Number(count?.total || 0), page, page_size: pageSize };
}

async function createAuthorization(input, actorId) {
  const schoolId = cleanText(input?.school_id, 64); const instanceId = cleanText(input?.instance_id, 96);
  const licenseId = cleanText(input?.license_id, 96) || `lic_${crypto.randomUUID().replace(/-/g, '')}`;
  const version = Number.isInteger(input?.license_version) ? input.license_version : 1;
  if (!schoolId || !instanceId || version < 1) throw Object.assign(new Error('授权绑定信息无效'), { status: 400, code: 'AUTHORIZATION_FIELDS_INVALID' });
  const modules = JSON.stringify(Array.isArray(input?.modules) ? input.modules.map((x) => cleanText(x, 64)).filter(Boolean) : []);
  await pool.query('INSERT INTO school_authorizations (school_id, instance_id, license_id, license_version, modules, plan_version, package_sha256, key_id, signature, status, not_before, expires_at, issued_at, created_by, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3), ?, ?)', [schoolId, instanceId, licenseId, version, modules, cleanText(input?.plan_version, 96) || null, cleanText(input?.package_sha256, 64) || null, cleanText(input?.key_id, 96) || null, cleanText(input?.signature, 8192) || null, 'draft', input?.not_before || null, input?.expires_at || null, actorId || null, actorId || null]);
  const [[row]] = await pool.query('SELECT id, school_id, instance_id, license_id, license_version, modules, status, not_before, expires_at FROM school_authorizations WHERE license_id=?', [licenseId]);
  return row;
}

async function createDeployment(input, actorId) {
  let schoolId = cleanText(input?.school_id, 64); const idempotencyKey = cleanText(input?.idempotency_key, 128);
  if (input?.school_record_id) {
    const [[school]] = await pool.query('SELECT school_id, status FROM platform_schools WHERE id=?', [input.school_record_id]);
    if (!school) throw Object.assign(new Error('学校不存在'), { status: 404, code: 'SCHOOL_NOT_FOUND' });
    if (['archived', 'maintenance'].includes(String(school.status))) throw Object.assign(new Error('学校当前状态不允许创建部署'), { status: 409, code: 'SCHOOL_STATE_BLOCKED' });
    if (schoolId && schoolId !== school.school_id) throw Object.assign(new Error('学校范围不匹配'), { status: 409, code: 'SCHOOL_SCOPE_MISMATCH' });
    schoolId = school.school_id;
  }
  if (!schoolId || !idempotencyKey) throw Object.assign(new Error('school_id 和 Idempotency-Key 必填'), { status: 400, code: 'IDEMPOTENCY_KEY_REQUIRED' });
  const requestHash = crypto.createHash('sha256').update(JSON.stringify({ school_id: schoolId, server_id: input?.server_id || null, requested_version: cleanText(input?.requested_version, 96) || null })).digest('hex');
  const [[existing]] = await pool.query('SELECT id, school_id, server_id, idempotency_key, requested_version, request_hash, status, attempt, fencing_token, created_at, updated_at FROM deployment_jobs WHERE school_id=? AND idempotency_key=?', [schoolId, idempotencyKey]);
  if (existing) {
    if (existing.request_hash && existing.request_hash !== requestHash) throw Object.assign(new Error('Idempotency-Key 已用于不同请求'), { status: 409, code: 'IDEMPOTENCY_REUSE' });
    return { row: existing, created: false };
  }
  let result;
  try {
    [result] = await pool.query('INSERT INTO deployment_jobs (school_id, server_id, idempotency_key, requested_version, request_hash, status, created_by) VALUES (?, ?, ?, ?, ?, \'queued\', ?)', [schoolId, input?.server_id || null, idempotencyKey, cleanText(input?.requested_version, 96) || null, requestHash, actorId || null]);
  } catch (error) {
    if (error?.code !== 'ER_DUP_ENTRY') throw error;
    const [[replayed]] = await pool.query('SELECT id, school_id, server_id, idempotency_key, requested_version, request_hash, status, attempt, fencing_token, created_at, updated_at FROM deployment_jobs WHERE school_id=? AND idempotency_key=?', [schoolId, idempotencyKey]);
    if (replayed?.request_hash && replayed.request_hash !== requestHash) throw Object.assign(new Error('Idempotency-Key 已用于不同请求'), { status: 409, code: 'IDEMPOTENCY_REUSE' });
    return { row: replayed, created: false };
  }
  await pool.query('INSERT INTO deployment_events (job_id, sequence_no, event_type, payload) VALUES (?, 1, \'queued\', ?)', [result.insertId, JSON.stringify({ requested_by: actorId || null })]);
  const [[row]] = await pool.query('SELECT id, school_id, server_id, idempotency_key, requested_version, status, attempt, fencing_token, created_at, updated_at FROM deployment_jobs WHERE id=?', [result.insertId]);
  return { row, created: true };
}

async function getDeployment(id, afterSequence = 0) {
  const [[job]] = await pool.query('SELECT id, school_id, server_id, idempotency_key, requested_version, status, attempt, fencing_token, backup_ref, failure_code, created_at, updated_at FROM deployment_jobs WHERE id=?', [id]);
  if (!job) return null;
  const [events] = await pool.query('SELECT sequence_no, event_type, payload, created_at FROM deployment_events WHERE job_id=? AND sequence_no>? ORDER BY sequence_no ASC LIMIT 200', [id, afterSequence]);
  return { ...job, events };
}

async function listSecurityAlerts({ schoolId, status, page = 1, pageSize = 50 } = {}) {
  const where = []; const params = [];
  if (schoolId) { where.push('school_id=?'); params.push(schoolId); }
  if (status) { where.push('status=?'); params.push(cleanText(status, 24)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM security_alerts ${clause}`, params);
  const [rows] = await pool.query(`SELECT id, school_id, instance_id, dedupe_key, severity, status, title, details, occurrence_count, first_seen_at, last_seen_at, assignee_id, resolved_at, closed_at FROM security_alerts ${clause} ORDER BY last_seen_at DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return { rows, total: Number(count?.total || 0), page, page_size: pageSize };
}

module.exports = { DEFAULT_SETTINGS, getOverview, getRegistry, updateRegistry, listAccounts, getAccount, setAccountArchived, revokeSessions, getSettings, updateSettings, listAudit, getAuditById, listSchools, createSchool, listAuthorizations, createAuthorization, createDeployment, getDeployment, listSecurityAlerts };
