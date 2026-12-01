const pool = require('../config/db');
const { recordAudit } = require('../services/auditLogger');
const { STAFF_ROLES } = require('../constants/roles');

// 与导入路径（metricsImportController.SCORE_TYPES）保持同一组取值。
// 此前手动创建/编辑只校验 name 与数值，score_type 可以塞任意字符串：前端表单里
// 还留着一个 DB 枚举里根本不存在的 'cumulative'，选了会直接撞 DB 枚举报错。
const SCORE_TYPES = ['fixed', 'tiered', 'formula'];
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_SCORE_CONFIG_LENGTH = 4000;

function validateMetricInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  if (input.name !== undefined && (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.length > 200)) return false;
  if (input.score_type !== undefined && !SCORE_TYPES.includes(input.score_type)) return false;
  if (input.description !== undefined && input.description !== null
    && (typeof input.description !== 'string' || input.description.length > MAX_DESCRIPTION_LENGTH)) return false;
  for (const key of ['score_value', 'score', 'max_score']) {
    if (input[key] !== undefined && input[key] !== null) {
      const n = Number(input[key]);
      if (!Number.isFinite(n) || (key === 'max_score' && n < 0)) return false;
    }
  }
  if (input.score_config !== undefined && input.score_config !== null) {
    let serialized;
    try {
      serialized = typeof input.score_config === 'string' ? input.score_config : JSON.stringify(input.score_config);
    } catch (_) {
      return false;   // 含循环引用等无法序列化的结构
    }
    if (typeof serialized !== 'string' || serialized.length > MAX_SCORE_CONFIG_LENGTH) return false;
  }
  if (input.sort_order !== undefined && (!Number.isInteger(Number(input.sort_order)) || Number(input.sort_order) < 0)) return false;
  if (input.is_one_time !== undefined && ![0, 1, '0', '1', true, false].includes(input.is_one_time)) return false;
  if (input.is_single_choice !== undefined && ![0, 1, '0', '1', true, false].includes(input.is_single_choice)) return false;
  return true;
}

// 构建学院过滤条件：通用指标 + 本学院指标（school_admin 看全部）
function buildCollegeFilter(collegeId, role) {
  if (role === 'school_admin') return { sql: '', params: [] };
  if (collegeId) return { sql: ' AND (m.college_id IS NULL OR m.college_id = ?)', params: [collegeId] };
  return { sql: ' AND m.college_id IS NULL', params: [] };
}

// 批量操作权限校验：college_admin 只能操作本学院指标
async function checkBatchPermission(pool, ids, role, collegeId) {
  // Bound batch size and IDs before constructing any SQL IN list.
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 500
    || !ids.every(id => (typeof id === 'number' || (typeof id === 'string' && /^\d+$/.test(id)))
      && Number.isSafeInteger(Number(id)) && Number(id) > 0)) {
    return { ok: false, invalid: true, forbidden: [] };
  }
  if (role === 'school_admin') return { ok: true };
  // 未绑定学院的院管必须拒绝，不能「无学院信息就放行」：collegeId 为 NULL 时下面的
  // 批量 UPDATE/DELETE 不带学院谓词，等于把全校指标（含其它学院专属与通用指标）
  // 交给一个越权账号。其它角色到不了这里，路由层 requireMetricsWrite 已拦掉。
  if (role !== 'college_admin') return { ok: true };
  if (!collegeId) return { ok: false, forbidden: ids, reason: 'college_not_bound' };

  const [owned] = await pool.query(
    'SELECT id FROM metrics WHERE id IN (?) AND college_id = ?',
    [ids, collegeId]
  );
  const ownedIds = new Set(owned.map(r => Number(r.id)));
  const forbidden = ids.filter(id => !ownedIds.has(Number(id)));
  if (forbidden.length > 0) {
    return { ok: false, forbidden };
  }
  return { ok: true };
}

// 批量写语句的学院谓词。checkBatchPermission 已经在写之前校验过全部 id 归属，
// 这里再带一次谓词属于纵深防御：避免日后有人调整了校验顺序或提前 return，
// 就留下一个不带租户条件的批量 UPDATE。
function batchCollegeClause(role, collegeId) {
  return role === 'college_admin' && collegeId
    ? { sql: ' AND college_id = ?', params: [collegeId] }
    : { sql: '', params: [] };
}

// 安全修复：学生角色隐藏的内部字段
const STUDENT_HIDDEN_FIELDS = ['college_id', 'created_by', 'deleted_at', 'sort_order'];

// 过滤指标字段，学生只看到必要的公开信息
function filterMetricForStudent(m) {
  const filtered = { ...m };
  for (const field of STUDENT_HIDDEN_FIELDS) {
    delete filtered[field];
  }
  return filtered;
}

// GET /api/metrics - 获取指标（含分类树，按学院过滤）
async function listWithCategories(req, res) {
  try {
    const collegeId = req.user?.college_id || null;
    const role = req.user?.role || '';
    const filter = buildCollegeFilter(collegeId, role);

    const [cats] = await pool.query('SELECT * FROM metric_categories ORDER BY level, sort_order');
    const [metrics] = await pool.query(
      `SELECT m.* FROM metrics m WHERE m.is_active = 1${filter.sql} ORDER BY m.sort_order`,
      filter.params
    );
    // 安全修复：对学生角色及非管理角色过滤内部字段
    const isStudent = !STAFF_ROLES.includes(role);
    const filteredMetrics = isStudent ? metrics.map(filterMetricForStudent) : metrics;

    // 构建树结构，只保留有指标的分类
    const catIdsWithMetrics = new Set(filteredMetrics.map(m => m.category_id));
    const l1 = cats.filter(c => c.level === 1).map(c => {
      const l2List = cats.filter(c2 => c2.parent_id === c.id && catIdsWithMetrics.has(c2.id));
      return {
        ...c,
        children: l2List.map(c2 => {
          const l2Metrics = filteredMetrics.filter(m => m.category_id === c2.id);
          return { ...c2, metrics: l2Metrics, children: l2Metrics };
        }),
      };
    }).filter(l1 => l1.children.length > 0);

    res.json({ success: true, data: l1 });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/metrics/simple-list - 获取指标列表（按学院过滤）
async function simpleList(req, res) {
  try {
    const collegeId = req.user?.college_id || null;
    const role = req.user?.role || '';
    const filter = buildCollegeFilter(collegeId, role);
    const [rows] = await pool.query(
      `SELECT m.id, m.name, m.category_id, m.score_type, m.score_value, m.max_score, m.is_deduction, m.is_one_time, m.is_single_choice, m.requires_proof, m.description, m.is_active, m.created_at FROM metrics m WHERE m.is_active = 1${filter.sql} ORDER BY m.sort_order`,
      filter.params
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics/batch-update - 批量更新指标
async function batchUpdate(req, res) {
  try {
    const { ids, updates } = req.body;
    const userId = req.user?.id || null;
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
    }

    // college_admin 权限校验
    const permCheck = await checkBatchPermission(pool, ids, role, collegeId);
    if (!permCheck.ok) {
      return res.status(permCheck.invalid ? 400 : 403).json({ success: false, message: permCheck.invalid ? '指标ID数组无效（最多500条）' : `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    if (!updates || typeof updates !== 'object' || Array.isArray(updates) || Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, message: '无更新字段' });
    }

    // 验证允许更新的字段
    const allowedFields = ['name', 'description', 'score_type', 'score_value', 'score_config', 'max_score',
                          'is_deduction', 'is_one_time', 'is_single_choice', 'requires_proof', 'sort_order', 'is_active'];
    const validUpdates = {};
    for (const key in updates) {
      if (allowedFields.includes(key)) {
        if (['name', 'description'].includes(key)
          && (typeof updates[key] !== 'string' || updates[key].trim().length === 0 || updates[key].length > 2000)) {
          return res.status(400).json({ success: false, message: `${key} 参数无效` });
        }
        if (['score_value', 'max_score'].includes(key)
          && (!Number.isFinite(Number(updates[key])) || Number(updates[key]) < 0)) {
          return res.status(400).json({ success: false, message: `${key} 参数无效` });
        }
        if (key === 'score_type' && !['fixed', 'tiered', 'formula'].includes(updates[key])) {
          return res.status(400).json({ success: false, message: 'score_type 参数无效' });
        }
        if (['is_deduction', 'is_one_time', 'is_single_choice', 'requires_proof', 'is_active'].includes(key)
          && ![0, 1, true, false].includes(updates[key])) {
          return res.status(400).json({ success: false, message: `${key} 参数无效` });
        }
        if (key === 'sort_order' && (!Number.isInteger(Number(updates[key])) || Number(updates[key]) < 0)) {
          return res.status(400).json({ success: false, message: 'sort_order 参数无效' });
        }
        if (key === 'score_config' && updates[key] !== null) {
          let serialized;
          try {
            if (typeof updates[key] === 'string') {
              JSON.parse(updates[key]);
              serialized = updates[key];
            } else if (typeof updates[key] === 'object') {
              serialized = JSON.stringify(updates[key]);
            } else {
              return res.status(400).json({ success: false, message: 'score_config 参数无效' });
            }
          } catch (_) {
            return res.status(400).json({ success: false, message: 'score_config 参数无效' });
          }
          if (typeof serialized !== 'string' || serialized.length > MAX_SCORE_CONFIG_LENGTH) {
            return res.status(400).json({ success: false, message: 'score_config 长度或格式无效' });
          }
        }
        validUpdates[key] = updates[key];
      }
    }

    if (Object.keys(validUpdates).length === 0) {
      return res.status(400).json({ success: false, message: '无可更新字段' });
    }

    // 构建更新SQL
    const fields = [];
    const values = [];
    for (const key in validUpdates) {
      if (key === 'score_config') {
        fields.push(`${key} = ?`);
        const cfg = validUpdates[key];
        values.push(cfg === null ? null : (typeof cfg === 'string' ? cfg : JSON.stringify(cfg)));
      } else {
        fields.push(`${key} = ?`);
        values.push(validUpdates[key]);
      }
    }
    values.push(...ids);
    const batchScope = batchCollegeClause(role, collegeId);

    // 执行批量更新（学院谓词见 batchCollegeClause）
    const [result] = await pool.query(
      `UPDATE metrics SET ${fields.join(', ')} WHERE id IN (${ids.map(() => '?').join(',')}) AND is_active = 1${batchScope.sql}`,
      [...values, ...batchScope.params]
    );

    // 记录审计日志
    if (userId) {
      await logBatchOperation('BATCH_UPDATE', ids, validUpdates, userId);
      await recordAudit('metrics.batch_updated', req, { ids, updates: validUpdates }, { targetType: 'metric', targetId: ids.join(',') });
    }

    res.json({
      success: true,
      affectedRows: result.affectedRows,
      message: `成功更新 ${result.affectedRows} 条指标`
    });

  } catch (e) {
    console.error('[metricsController] batchUpdate error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics/batch-delete - 批量删除指标（软删除）
async function batchDelete(req, res) {
  try {
    const { ids } = req.body;
    const userId = req.user?.id || null;
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
    }

    const permCheck = await checkBatchPermission(pool, ids, role, collegeId);
    if (!permCheck.ok) {
      return res.status(permCheck.invalid ? 400 : 403).json({ success: false, message: permCheck.invalid ? '指标ID数组无效（最多500条）' : `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    const batchScope = batchCollegeClause(role, collegeId);
    const [result] = await pool.query(
      `UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id IN (?) AND is_active = 1${batchScope.sql}`,
      [ids, ...batchScope.params]
    );

    if (userId) {
      await logBatchOperation('BATCH_DELETE', ids, {}, userId);
      await recordAudit('metrics.batch_deleted', req, { ids }, { targetType: 'metric', targetId: ids.join(',') });
    }

    res.json({
      success: true,
      affectedRows: result.affectedRows,
      message: `成功删除 ${result.affectedRows} 条指标`
    });

  } catch (e) {
    console.error('[metricsController] batchDelete error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics/batch-enable - 批量启用指标
async function batchEnable(req, res) {
  try {
    const { ids } = req.body;
    const userId = req.user?.id || null;
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
    }

    const permCheck = await checkBatchPermission(pool, ids, role, collegeId);
    if (!permCheck.ok) {
      return res.status(permCheck.invalid ? 400 : 403).json({ success: false, message: permCheck.invalid ? '指标ID数组无效（最多500条）' : `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    const batchScope = batchCollegeClause(role, collegeId);
    const [result] = await pool.query(
      `UPDATE metrics SET is_active = 1, deleted_at = NULL WHERE id IN (?) AND is_active = 0${batchScope.sql}`,
      [ids, ...batchScope.params]
    );

    if (userId) {
      await logBatchOperation('BATCH_ENABLE', ids, {}, userId);
      await recordAudit('metrics.batch_enabled', req, { ids }, { targetType: 'metric', targetId: ids.join(',') });
    }

    res.json({
      success: true,
      affectedRows: result.affectedRows,
      message: `成功启用 ${result.affectedRows} 条指标`
    });

  } catch (e) {
    console.error('[metricsController] batchEnable error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics/batch-disable - 批量禁用指标
async function batchDisable(req, res) {
  try {
    const { ids } = req.body;
    const userId = req.user?.id || null;
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
    }

    const permCheck = await checkBatchPermission(pool, ids, role, collegeId);
    if (!permCheck.ok) {
      return res.status(permCheck.invalid ? 400 : 403).json({ success: false, message: permCheck.invalid ? '指标ID数组无效（最多500条）' : `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    const batchScope = batchCollegeClause(role, collegeId);
    const [result] = await pool.query(
      `UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id IN (?) AND is_active = 1${batchScope.sql}`,
      [ids, ...batchScope.params]
    );

    if (userId) {
      await logBatchOperation('BATCH_DISABLE', ids, {}, userId);
      await recordAudit('metrics.batch_disabled', req, { ids }, { targetType: 'metric', targetId: ids.join(',') });
    }

    res.json({
      success: true,
      affectedRows: result.affectedRows,
      message: `成功禁用 ${result.affectedRows} 条指标`
    });

  } catch (e) {
    console.error('[metricsController] batchDisable error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/metrics/:id
async function get(req, res) {
  try {
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id ?? null;
    const filter = buildCollegeFilter(collegeId, role);
    const activeClause = ['school_admin', 'college_admin'].includes(role) ? '' : ' AND is_active = 1';
    const detailFilter = filter.sql.replace(/m\./g, '');
    const [rows] = await pool.query(
      `SELECT * FROM metrics WHERE id = ?${activeClause}${detailFilter}`,
      [req.params.id, ...filter.params]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '指标不存在' });
    const data = !STAFF_ROLES.includes(role) ? filterMetricForStudent(rows[0]) : rows[0];
    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics - 创建指标（管理员）
async function create(req, res) {
  try {
    // 前端可能传 parent_id（对应 category_id）或 score（对应 score_value）
    if (!validateMetricInput(req.body)) return res.status(400).json({ success: false, message: '指标参数无效' });
    const category_id = req.body.category_id || req.body.parent_id || null;
    const score_value = req.body.score_value ?? req.body.score ?? null;
    const { name, description, score_type, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order } = req.body;
    const userId = req.user?.id || null;
    const role = req.user?.role || '';

    // college_id 处理：school_admin 可创建通用指标（NULL）或指定学院；college_admin 只能创建本学院指标
    let metricCollegeId = null;
    if (role === 'school_admin') {
      metricCollegeId = req.body.college_id || null; // 允许指定或留空（通用）
    } else if (role === 'college_admin') {
      // 院级必须已绑定学院：否则会写出 college_id=NULL 的全局指标，把本该只属于
      // 校级的跨租户写能力交给一个越权账号（该指标对全校学生可见并可用于申报）。
      if (!req.user?.college_id) {
        return res.status(403).json({ success: false, message: '当前学院管理员未绑定学院' });
      }
      metricCollegeId = req.user.college_id;
    }
    if (metricCollegeId !== null) {
      const [[college]] = await pool.query('SELECT id FROM colleges WHERE id=?', [metricCollegeId]);
      if (!college) return res.status(400).json({ success: false, message: '指定学院不存在' });
    }

    const [result] = await pool.query(
      // 13 列必须对应 13 个占位符。此前多写了一个 ?（14 个），MySQL 会直接报
      // 「Column count doesn't match value count at row 1」，使手动创建指标恒为 500。
      'INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [metricCollegeId, category_id, name, description, score_type, score_value, score_config ? JSON.stringify(score_config) : null, max_score, is_deduction||0, is_one_time||0, is_single_choice||0, requires_proof!==undefined?requires_proof:1, sort_order||0, userId]
    );

    // 记录审计日志
    if (userId) {
      await logAuditEvent('INSERT', 'metrics', result.insertId, null, { ...req.body, college_id: metricCollegeId }, userId);
      await recordAudit('metric.created', req, { college_id: metricCollegeId, name: req.body.name }, { targetType: 'metric', targetId: result.insertId });
    }

    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/:id
async function update(req, res) {
  try {
    if (!validateMetricInput(req.body)) return res.status(400).json({ success: false, message: '指标参数无效' });
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;
    const userId = req.user?.id || null;

    // 先获取指标数据检查权限
    const [oldData] = await pool.query('SELECT * FROM metrics WHERE id = ?', [req.params.id]);
    if (!oldData.length) {
      return res.status(404).json({ success: false, message: '指标不存在' });
    }

    // college_admin 只能操作本学院的指标（通用指标 college_id=NULL 只能由 school_admin 操作）。
    // 必须先要求自身已绑定学院：只写 `target !== caller` 时，双方同为 NULL 会让
    // `null !== null === false` 而放行，未绑定学院的院管即可编辑通用指标。
    if (role === 'college_admin'
      && (!collegeId || oldData[0].college_id === null || oldData[0].college_id !== collegeId)) {
      return res.status(403).json({ success: false, message: '无权操作该指标' });
    }

    const fields = [];
    const values = [];
    const allowed = ['name','description','score_type','score_value','max_score','is_deduction','is_one_time','is_single_choice','requires_proof','sort_order','is_active'];

    // 前端传 score 映射到 score_value
    if (req.body.score !== undefined && req.body.score_value === undefined) {
      fields.push('score_value = ?');
      values.push(req.body.score);
    }

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        if (['score_value', 'max_score'].includes(key)) {
          const value = Number(req.body[key]);
          if (!Number.isFinite(value) || (key === 'max_score' && value < 0)) {
            return res.status(400).json({ success: false, message: `${key} 数值无效` });
          }
        }
        fields.push(`${key} = ?`);
        values.push(req.body[key]);
      }
    }
    if (req.body.score_config !== undefined) {
      fields.push('score_config = ?');
      values.push(JSON.stringify(req.body.score_config));
    }

    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });

    values.push(req.params.id);
    await pool.query(`UPDATE metrics SET ${fields.join(', ')} WHERE id = ?`, values);

    // 记录审计日志
    await logAuditEvent('UPDATE', 'metrics', req.params.id, oldData[0], req.body, userId);
    await recordAudit('metric.updated', req, { fields: Object.keys(req.body || {}) }, { targetType: 'metric', targetId: req.params.id });

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/metrics/:id（软删除：设 is_active=0）
async function remove(req, res) {
  try {
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;
    const userId = req.user?.id || null;

    // 先获取旧数据用于审计和权限校验
    const [oldData] = await pool.query('SELECT * FROM metrics WHERE id = ? AND is_active = 1', [req.params.id]);
    if (!oldData.length) {
      return res.status(404).json({ success: false, message: '指标不存在' });
    }

    // college_admin 只能删除本学院的指标（判定理由同 update：双方同为 NULL 会误放行）
    if (role === 'college_admin'
      && (!collegeId || oldData[0].college_id === null || oldData[0].college_id !== collegeId)) {
      return res.status(403).json({ success: false, message: '无权删除该指标' });
    }

    await pool.query('UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [req.params.id]);

    // 记录审计日志
    await logAuditEvent('DELETE', 'metrics', req.params.id, oldData[0], null, userId);
    await recordAudit('metric.deleted', req, {}, { targetType: 'metric', targetId: req.params.id });

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// 辅助函数：记录批量操作审计日志
async function logBatchOperation(operation, recordIds, changes, operatorId) {
  try {
    const auditLog = {
      table_name: 'metrics',
      operation: operation,
      record_ids: recordIds,
      changes: changes,
      operator_id: operatorId,
      created_at: new Date()
    };

    await pool.query(
      'INSERT INTO audit_logs (table_name, record_id, operation, new_data, operator_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ['metrics', JSON.stringify(recordIds), operation, JSON.stringify(changes), operatorId, auditLog.created_at]
    );
  } catch (error) {
    console.error('[audit] Failed to log batch operation:', error);
  }
}

// 辅助函数：记录单个操作的审计日志
async function logAuditEvent(operation, tableName, recordId, oldData, newData, operatorId) {
  try {
    await pool.query(
      'INSERT INTO audit_logs (table_name, record_id, operation, old_data, new_data, operator_id) VALUES (?, ?, ?, ?, ?, ?)',
      [
        tableName,
        recordId,
        operation,
        oldData ? JSON.stringify(oldData) : null,
        newData ? JSON.stringify(newData) : null,
        operatorId
      ]
    );
  } catch (error) {
    console.error('[audit] Failed to log audit event:', error);
  }
}

module.exports = {
  listWithCategories,
  simpleList,
  get,
  create,
  update,
  remove,
  batchUpdate,
  batchDelete,
  batchEnable,
  batchDisable,
  validateMetricInput
};
