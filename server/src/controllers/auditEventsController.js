const pool = require('../config/db');

function validDate(value) {
  if (!value) return null;
  const text = String(value).slice(0, 32);
  return /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(text) ? text : null;
}

async function list(req, res) {
  try {
    const page = Math.min(Math.max(Number.parseInt(req.query.page || '1', 10) || 1, 1), 10000);
    const pageSize = Math.min(Math.max(Number.parseInt(req.query.page_size || '50', 10) || 50, 1), 200);
    const where = [];
    const values = [];
    if (req.user?.role === 'school_admin') {
      where.push("event_type NOT LIKE 'platform.%'");
      where.push("(actor_role IS NULL OR actor_role <> 'super_admin')");
    }
    if (req.query.event_type) { where.push('event_type=?'); values.push(String(req.query.event_type).slice(0, 80)); }
    if (req.query.outcome && ['success', 'denied', 'failure'].includes(req.query.outcome)) { where.push('outcome=?'); values.push(req.query.outcome); }
    if (req.query.actor_id && /^\d+$/.test(String(req.query.actor_id))) { where.push('actor_id=?'); values.push(Number(req.query.actor_id)); }
    if (req.query.tenant_id && /^\d+$/.test(String(req.query.tenant_id))) { where.push('tenant_id=?'); values.push(Number(req.query.tenant_id)); }
    if (req.query.actor_role) { where.push('actor_role=?'); values.push(String(req.query.actor_role).slice(0, 32)); }
    if (req.query.target_type) { where.push('target_type=?'); values.push(String(req.query.target_type).slice(0, 50)); }
    if (req.query.target_id) { where.push('target_id=?'); values.push(String(req.query.target_id).slice(0, 100)); }
    if (req.query.request_id) { where.push('request_id=?'); values.push(String(req.query.request_id).slice(0, 64)); }
    const from = validDate(req.query.from);
    const to = validDate(req.query.to);
    if (from) { where.push('created_at >= ?'); values.push(from); }
    if (to) { where.push('created_at <= ?'); values.push(to); }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [[count]] = await pool.query(`SELECT COUNT(*) AS total FROM audit_events ${clause}`, values);
    const [rows] = await pool.query(
      `SELECT id, event_type, actor_id, actor_role, tenant_id, request_id, ip, user_agent,
              outcome, failure_reason, target_type, target_id, metadata, before_state, after_state, created_at
       FROM audit_events ${clause} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...values, pageSize, (page - 1) * pageSize]
    );
    res.json({ success: true, data: rows, pagination: { page, page_size: pageSize, total: Number(count.total || 0) } });
  } catch (error) {
    res.status(500).json({ success: false, message: '审计日志查询失败' });
  }
}

async function getById(req, res) {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: '日志编号无效' });
  try {
    if (req.user?.role === 'school_admin') {
      const [[visible]] = await pool.query(
        "SELECT id FROM audit_events WHERE id=? AND event_type NOT LIKE 'platform.%' AND (actor_role IS NULL OR actor_role <> 'super_admin')",
        [id],
      );
      if (!visible) return res.status(404).json({ success: false, message: '审计日志不存在' });
    }
    const [[row]] = await pool.query(
      `SELECT id, event_type, actor_id, actor_role, tenant_id, request_id, ip, user_agent,
              outcome, failure_reason, target_type, target_id, metadata, before_state, after_state, created_at
       FROM audit_events WHERE id=?`, [id]
    );
    if (!row) return res.status(404).json({ success: false, message: '审计日志不存在' });
    res.json({ success: true, data: row });
  } catch (_) {
    res.status(500).json({ success: false, message: '审计日志查询失败' });
  }
}

module.exports = { list, getById };
