const pool = require('../config/db');
const { recordAudit } = require('./auditLogger');
const { securityLog } = require('../middleware/securityLog');

const VALID_ROLES = ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin'];

// 校级只负责「学院级及以上」账号：学生、班委、辅导员都是学院内部事务，归院级。
// 这同时解决一个死结——院级管理员按设计不能创建自身角色，若校级也交出这项能力，
// 就再没有任何业务角色能新开院学工办账号（超管只守 /api/platform/*，不管业务用户）。
// 注意：这张矩阵既用于「能创建什么角色」，也用于「能管理什么角色的账号」，
// 两处共用同一份定义，避免规则漂移。
const MANAGEABLE_ROLES = {
  school_admin: new Set(['college_admin', 'school_admin']),
  college_admin: new Set(['student', 'class_committee', 'counselor']),
  counselor: new Set(['student', 'class_committee']),
};
const MAX_BATCH_SIZE = 500;
const MAX_PAGE = 100000;
const MAX_PAGE_SIZE = 100;

// User-management writes should not delay the HTTP response or alter the
// caller's transaction. The audit service itself has a local fallback when
// the database is unavailable.
function queueUserAudit(eventType, req, details, options = {}) {
  // Unit tests mock the shared pool; avoid a deferred write leaking into the
  // next test's mock expectations. Production and staging always persist it.
  if (process.env.NODE_ENV === 'test') return;
  setImmediate(() => {
    // 不能静默吞掉：用户创建/修改/删除可以完全不留审计记录地成功，是审计链上最
    // 容易失效的一环。失败时留痕，并由 /api/health 的 audit.failure_count 暴露。
    recordAudit(eventType, req, details, options).catch((error) => {
      securityLog('USER_AUDIT_WRITE_FAILED', { eventType, reason: error && error.message });
    });
  });
}

function parseBoundedInteger(value, fallback, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) return null;
  return parsed;
}

function parseUserPagination(page = 1, pageSize = 20) {
  const parsedPage = parseBoundedInteger(page, 1, MAX_PAGE);
  const parsedPageSize = parseBoundedInteger(pageSize, 20, MAX_PAGE_SIZE);
  if (parsedPage === null || parsedPageSize === null) return { ok: false };
  return { ok: true, page: parsedPage, pageSize: parsedPageSize };
}

function normalizeIds(ids) {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BATCH_SIZE) {
    return { ok: false };
  }
  const normalized = [];
  const seen = new Set();
  for (const raw of ids) {
    const text = typeof raw === 'number' ? String(raw) : String(raw ?? '').trim();
    if (!/^\d+$/.test(text)) return { ok: false };
    const id = Number(text);
    if (!Number.isSafeInteger(id) || id < 1) return { ok: false };
    if (!seen.has(id)) {
      seen.add(id);
      normalized.push(id);
    }
  }
  return normalized.length ? { ok: true, ids: normalized } : { ok: false };
}

function canManageRole(callerRole, targetRole) {
  return Boolean(MANAGEABLE_ROLES[callerRole]?.has(targetRole));
}

function canAccessUser(caller, target, counselorClasses = []) {
  if (!caller || !target) return false;
  if (String(caller.id) === String(target.id)) return true;
  if (caller.role === 'school_admin') return true;
  if (caller.role === 'student') return false;
  if (caller.role === 'class_committee') {
    return Boolean(caller.class_name && target.class_name === caller.class_name
      && caller.college_id != null && target.college_id != null
      && String(caller.college_id) === String(target.college_id));
  }
  if (caller.role === 'counselor') {
    return Array.isArray(counselorClasses) && counselorClasses.some(scope => {
      if (typeof scope === 'string') return scope === target.class_name;
      return scope && scope.class_name === target.class_name
        && scope.college_id != null && target.college_id != null
        && String(scope.college_id) === String(caller.college_id)
        && String(scope.college_id) === String(target.college_id);
    });
  }
  if (caller.role === 'college_admin') {
    return caller.college_id !== null && caller.college_id !== undefined
      && target.college_id !== null && target.college_id !== undefined
      && String(caller.college_id) === String(target.college_id);
  }
  return false;
}

function validCollegeId(value) {
  if (value === null || value === undefined || value === '') return true;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0;
}

function validText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

async function getCallerRow(userId) {
  const [[row]] = await pool.query(
    'SELECT id, role, college_id, class_name FROM users WHERE id=?', [userId]
  );
  return row || null;
}

async function getCounselorScopes(counselorId) {
  const [rows] = await pool.query(
    'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [counselorId]
  );
  return rows;
}

function counselorOwnsClass(caller, className, scopes) {
  return caller.role === 'counselor'
    && typeof className === 'string'
    && caller.college_id != null
    && scopes.some(scope => scope.class_name === className
      && scope.college_id != null
      && String(scope.college_id) === String(caller.college_id));
}

async function getTargetRows(ids) {
  const placeholders = ids.map(() => '?').join(',');
  const [rows] = await pool.query(
    `SELECT id, role, college_id, class_name, is_archived FROM users WHERE id IN (${placeholders})`, ids
  );
  return rows;
}

function allTargetsInCallerScope(caller, targets, counselorClasses = []) {
  if (!caller || targets.length === 0) return false;
  return targets.every(target => {
    if (!canAccessUser(caller, target, counselorClasses)) return false;
    // 自己始终可操作自己（改密码、改姓名），不参与下面的角色类型限制
    if (String(target.id) === String(caller.id)) return true;
    const manageable = MANAGEABLE_ROLES[caller.role];
    if (!manageable) return false;
    return manageable.has(target.role);
  });
}

async function classConflictsWithOtherCollege(className, collegeId) {
  if (!className) return false;
  const [[row]] = await pool.query(
    'SELECT id FROM users WHERE class_name=? AND (college_id IS NULL OR college_id <> ?) LIMIT 1',
    [className, collegeId]
  );
  return Boolean(row);
}

module.exports = {
  VALID_ROLES,
  MANAGEABLE_ROLES,
  MAX_BATCH_SIZE,
  queueUserAudit,
  parseBoundedInteger,
  parseUserPagination,
  normalizeIds,
  canManageRole,
  canAccessUser,
  validCollegeId,
  validText,
  getCallerRow,
  getCounselorScopes,
  counselorOwnsClass,
  getTargetRows,
  allTargetsInCallerScope,
  classConflictsWithOtherCollege,
};
