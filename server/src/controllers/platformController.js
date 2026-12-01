const service = require('../services/platformAdmin');
const { recordAudit } = require('../services/auditLogger');
const { securityLog } = require('../middleware/securityLog');
const { MIN_RETENTION_DAYS } = require('../services/auditRetention');

function fail(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ success: false, message: status === 500 ? fallback : error.message });
}

async function getOverview(req, res) {
  try { const data = await service.getOverview(); await recordAudit('platform.overview.view', req, {}); return res.json({ success: true, data }); }
  catch (error) { return fail(res, error, '平台总览查询失败'); }
}

async function getRegistry(req, res) {
  try { const data = await service.getRegistry(); await recordAudit('platform.registry.view', req, {}); return res.json({ success: true, data }); }
  catch (error) { return fail(res, error, '平台注册信息查询失败'); }
}

async function updateRegistry(req, res) {
  try {
    const before = await service.getRegistry();
    const data = await service.updateRegistry(req.body || {});
    await recordAudit('platform.registry.updated', req, {}, { targetType: 'platform_registry', targetId: 1, beforeState: before, afterState: data });
    return res.json({ success: true, data });
  } catch (error) { return fail(res, error, '平台注册信息更新失败'); }
}

async function listAccounts(req, res) {
  try {
    const page = Math.max(Number.parseInt(req.query.page || '1', 10) || 1, 1);
    const pageSize = Math.min(Math.max(Number.parseInt(req.query.page_size || '20', 10) || 20, 1), 100);
    const archived = req.query.archived === undefined ? undefined : req.query.archived === 'true' || req.query.archived === '1';
    const result = await service.listAccounts({ page, pageSize, role: req.query.role, archived });
    await recordAudit('platform.accounts.view', req, { page, page_size: pageSize });
    return res.json({ success: true, data: result.rows, pagination: { page, page_size: pageSize, total: result.total } });
  } catch (error) { return fail(res, error, '平台账号查询失败'); }
}

async function updateAccountStatus(req, res) {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0 || typeof req.body?.archived !== 'boolean') return res.status(400).json({ success: false, message: '参数无效' });
  if (String(id) === String(req.user?.id)) return res.status(400).json({ success: false, message: '当前登录账号状态不可修改' });
  try {
    const data = await service.setAccountArchived(id, req.body.archived, req.user?.id);
    if (!data) return res.status(404).json({ success: false, message: '平台账号不存在' });
    await recordAudit('platform.account.status_changed', req, { archived: req.body.archived }, { targetType: 'user', targetId: id, afterState: { is_archived: data.is_archived } });
    return res.json({ success: true, data });
  } catch (error) { return fail(res, error, '平台账号状态更新失败'); }
}

async function revokeAccountSessions(req, res) {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: '账号编号无效' });
  try {
    const data = await service.revokeSessions(id, req.user?.id);
    if (!data) return res.status(404).json({ success: false, message: '平台账号不存在' });
    await recordAudit('platform.account.sessions_revoked', req, {}, { targetType: 'user', targetId: id });
    return res.json({ success: true, data });
  } catch (error) { return fail(res, error, '平台账号会话注销失败'); }
}

async function listAudit(req, res) {
  try { const data = await service.listAudit(req.query); await recordAudit('platform.audit.view', req, { query: req.query }); return res.json({ success: true, data: data.rows, pagination: { page: data.page, page_size: data.page_size, total: data.total } }); }
  catch (error) { return fail(res, error, '审计日志查询失败'); }
}

async function getAuditById(req, res) {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: '日志编号无效' });
  try {
    const data = await service.getAuditById(id);
    if (!data) return res.status(404).json({ success: false, message: '审计日志不存在' });
    await recordAudit('platform.audit.detail_view', req, { audit_id: id }, { targetType: 'audit_event', targetId: id });
    return res.json({ success: true, data });
  } catch (error) { return fail(res, error, '审计日志查询失败'); }
}

async function getSettings(req, res) {
  try { const data = await service.getSettings(); await recordAudit('platform.settings.view', req, {}); return res.json({ success: true, data }); }
  catch (error) { return fail(res, error, '平台设置查询失败'); }
}

async function updateSettings(req, res) {
  const allowed = new Set(['maintenance_mode', 'default_session_hours', 'login_failure_window_minutes', 'audit_retention_days', 'upload_max_bytes']);
  const keys = Object.keys(req.body || {});
  if (!keys.length || keys.some((key) => !allowed.has(key))) {
    return res.status(400).json({ success: false, message: '仅允许修改平台白名单配置' });
  }
  // 保留期不得短于下限。它是「操作痕迹能留多久」的开关，把它调到 1 天等于让清理
  // 循环替自己擦痕迹，因此这里与 auditRetention 的读取侧用同一个下限常量。
  if (Object.prototype.hasOwnProperty.call(req.body, 'audit_retention_days')) {
    const days = Number(req.body.audit_retention_days);
    if (!Number.isSafeInteger(days) || days < MIN_RETENTION_DAYS) {
      return res.status(400).json({
        success: false,
        message: `审计保留期不得少于 ${MIN_RETENTION_DAYS} 天`,
      });
    }
    // 修改保留期本身是敏感动作：单独写一条安全日志，避免它只淹没在
    // platform.settings.updated 的通用记录里。
    securityLog('AUDIT_RETENTION_CHANGED', {
      requested_days: days,
      actor_id: req.user?.id ?? null,
      actor_role: req.user?.role ?? null,
    });
  }
  try {
    const before = await service.getSettings();
    const data = await service.updateSettings(req.body, req.user?.id);
    await recordAudit('platform.settings.updated', req, {}, { targetType: 'platform_settings', targetId: 1, beforeState: before, afterState: data });
    return res.json({ success: true, data });
  } catch (error) { return fail(res, error, '平台设置更新失败'); }
}

async function listSchools(req, res) {
  try {
    const page = Math.max(Number.parseInt(req.query.page || '1', 10) || 1, 1);
    const pageSize = Math.min(Math.max(Number.parseInt(req.query.page_size || '20', 10) || 20, 1), 100);
    const data = await service.listSchools({ page, pageSize, status: req.query.status });
    return res.json({ success: true, data: data.rows, pagination: { page, page_size: pageSize, total: data.total } });
  } catch (error) { return fail(res, error, '学校列表查询失败'); }
}

async function createSchool(req, res) {
  try {
    const data = await service.createSchool(req.body || {}, req.user?.id);
    await recordAudit('platform.school.created', req, { school_id: data.school_id }, { targetType: 'platform_school', targetId: data.id, afterState: { status: data.status } });
    return res.status(201).json({ success: true, data });
  } catch (error) { return fail(res, error, '学校创建失败'); }
}

async function listAuthorizations(req, res) {
  try {
    const page = Math.max(Number.parseInt(req.query.page || '1', 10) || 1, 1);
    const pageSize = Math.min(Math.max(Number.parseInt(req.query.page_size || '20', 10) || 20, 1), 100);
    const data = await service.listAuthorizations({ page, pageSize, schoolId: req.query.school_id });
    return res.json({ success: true, data: data.rows, pagination: { page, page_size: pageSize, total: data.total } });
  } catch (error) { return fail(res, error, '授权列表查询失败'); }
}

async function createAuthorization(req, res) {
  try {
    const data = await service.createAuthorization(req.body || {}, req.user?.id);
    await recordAudit('platform.authorization.created', req, { school_id: data.school_id, license_id: data.license_id }, { targetType: 'school_authorization', targetId: data.id, afterState: { status: data.status } });
    return res.status(201).json({ success: true, data });
  } catch (error) { return fail(res, error, '授权创建失败'); }
}

async function createDeployment(req, res) {
  try {
    const schoolRecordId = Number.parseInt(req.params?.id, 10);
    if (!Number.isInteger(schoolRecordId) || schoolRecordId <= 0) return res.status(400).json({ success: false, message: '学校编号无效' });
    const key = req.get('Idempotency-Key') || req.body?.idempotency_key;
    if (!key || typeof key !== 'string' || key.length > 128) return res.status(400).json({ success: false, message: 'Idempotency-Key 必填' });
    const data = await service.createDeployment({ ...(req.body || {}), school_record_id: schoolRecordId, idempotency_key: key }, req.user?.id);
    await recordAudit('platform.deployment.requested', req, { school_id: data.row.school_id, job_id: data.row.id }, { targetType: 'deployment_job', targetId: data.row.id });
    return res.status(data.created ? 202 : 200).json({ success: true, data: data.row, idempotent_replay: !data.created });
  } catch (error) { return fail(res, error, '部署作业创建失败'); }
}

async function getDeployment(req, res) {
  try {
    const id = Number.parseInt(req.params.id, 10); if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: '作业编号无效' });
    const after = Math.max(Number.parseInt(req.query.after || '0', 10) || 0, 0);
    const data = await service.getDeployment(id, after); if (!data) return res.status(404).json({ success: false, message: '部署作业不存在' });
    return res.json({ success: true, data });
  } catch (error) { return fail(res, error, '部署作业查询失败'); }
}

async function listSecurityAlerts(req, res) {
  try {
    const page = Math.max(Number.parseInt(req.query.page || '1', 10) || 1, 1);
    const pageSize = Math.min(Math.max(Number.parseInt(req.query.page_size || '50', 10) || 50, 1), 100);
    const data = await service.listSecurityAlerts({ page, pageSize, schoolId: req.query.school_id, status: req.query.status });
    return res.json({ success: true, data: data.rows, pagination: { page, page_size: pageSize, total: data.total } });
  } catch (error) { return fail(res, error, '安全预警查询失败'); }
}

module.exports = { getOverview, getRegistry, updateRegistry, listAccounts, updateAccountStatus, revokeAccountSessions, listAudit, getAuditById, getSettings, updateSettings, listSchools, createSchool, listAuthorizations, createAuthorization, createDeployment, getDeployment, listSecurityAlerts };
