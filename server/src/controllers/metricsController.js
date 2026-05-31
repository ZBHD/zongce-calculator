const pool = require('../config/db');

// 构建学院过滤条件：通用指标 + 本学院指标（school_admin 看全部）
function buildCollegeFilter(collegeId, role) {
  if (role === 'school_admin') return { sql: '', params: [] };
  if (collegeId) return { sql: ' AND (m.college_id IS NULL OR m.college_id = ?)', params: [collegeId] };
  return { sql: ' AND m.college_id IS NULL', params: [] };
}

// 批量操作权限校验：college_admin 只能操作本学院指标
async function checkBatchPermission(pool, ids, role, collegeId) {
  if (role === 'school_admin') return { ok: true };
  if (role !== 'college_admin' || !collegeId) return { ok: true }; // 非管理员或无学院信息，放行（由中间件控制）

  const [owned] = await pool.query(
    'SELECT id FROM metrics WHERE id IN (?) AND college_id = ?',
    [ids, collegeId]
  );
  const ownedIds = new Set(owned.map(r => r.id));
  const forbidden = ids.filter(id => !ownedIds.has(id));
  if (forbidden.length > 0) {
    return { ok: false, forbidden };
  }
  return { ok: true };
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
    // 安全修复：对学生角色过滤内部字段
    const isStudent = !['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(role);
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
      `SELECT m.id, m.name, m.category_id, m.score_type, m.score_value, m.max_score, m.is_deduction, m.is_one_time, m.requires_proof, m.description, m.is_active, m.created_at FROM metrics m WHERE m.is_active = 1${filter.sql} ORDER BY m.sort_order`,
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
      return res.status(403).json({ success: false, message: `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, message: '无更新字段' });
    }

    // 验证允许更新的字段
    const allowedFields = ['name', 'description', 'score_type', 'score_value', 'max_score',
                          'is_deduction', 'is_one_time', 'requires_proof', 'sort_order', 'is_active'];
    const validUpdates = {};
    for (const key in updates) {
      if (allowedFields.includes(key)) {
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
        values.push(JSON.stringify(validUpdates[key]));
      } else {
        fields.push(`${key} = ?`);
        values.push(validUpdates[key]);
      }
    }
    values.push(...ids);

    // 执行批量更新
    const [result] = await pool.query(
      `UPDATE metrics SET ${fields.join(', ')} WHERE id IN (${ids.map(() => '?').join(',')}) AND is_active = 1`,
      values
    );

    // 记录审计日志
    if (userId) {
      await logBatchOperation('BATCH_UPDATE', ids, validUpdates, userId);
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
      return res.status(403).json({ success: false, message: `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    const [result] = await pool.query(
      'UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id IN (?) AND is_active = 1',
      [ids]
    );

    if (userId) {
      await logBatchOperation('BATCH_DELETE', ids, {}, userId);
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
      return res.status(403).json({ success: false, message: `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    const [result] = await pool.query(
      'UPDATE metrics SET is_active = 1, deleted_at = NULL WHERE id IN (?) AND is_active = 0',
      [ids]
    );

    if (userId) {
      await logBatchOperation('BATCH_ENABLE', ids, {}, userId);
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
      return res.status(403).json({ success: false, message: `无权操作 ${permCheck.forbidden.length} 条非本学院指标` });
    }

    const [result] = await pool.query(
      'UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id IN (?) AND is_active = 1',
      [ids]
    );

    if (userId) {
      await logBatchOperation('BATCH_DISABLE', ids, {}, userId);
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
    const [rows] = await pool.query('SELECT * FROM metrics WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ success: false, message: '指标不存在' });
    res.json({ success: true, data: rows[0] });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics - 创建指标（管理员）
async function create(req, res) {
  try {
    // 前端可能传 parent_id（对应 category_id）或 score（对应 score_value）
    const category_id = req.body.category_id || req.body.parent_id || null;
    const score_value = req.body.score_value ?? req.body.score ?? null;
    const { name, description, score_type, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order } = req.body;
    const userId = req.user?.id || null;
    const role = req.user?.role || '';

    // college_id 处理：school_admin 可创建通用指标（NULL）或指定学院；college_admin 只能创建本学院指标
    let metricCollegeId = null;
    if (role === 'school_admin') {
      metricCollegeId = req.body.college_id || null; // 允许指定或留空（通用）
    } else {
      metricCollegeId = req.user?.college_id || null; // college_admin 自动归属本学院
    }

    const [result] = await pool.query(
      'INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [metricCollegeId, category_id, name, description, score_type, score_value, score_config ? JSON.stringify(score_config) : null, max_score, is_deduction||0, is_one_time||0, requires_proof!==undefined?requires_proof:1, sort_order||0, userId]
    );

    // 记录审计日志
    if (userId) {
      await logAuditEvent('INSERT', 'metrics', result.insertId, null, { ...req.body, college_id: metricCollegeId }, userId);
    }

    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/:id
async function update(req, res) {
  try {
    const role = req.user?.role || '';
    const collegeId = req.user?.college_id || null;
    const userId = req.user?.id || null;

    // 先获取指标数据检查权限
    const [oldData] = await pool.query('SELECT * FROM metrics WHERE id = ?', [req.params.id]);
    if (!oldData.length) {
      return res.status(404).json({ success: false, message: '指标不存在' });
    }

    // college_admin 只能操作本学院的指标（通用指标 college_id=NULL 只能由 school_admin 操作）
    if (role === 'college_admin' && oldData[0].college_id !== collegeId) {
      return res.status(403).json({ success: false, message: '无权操作该指标' });
    }

    const fields = [];
    const values = [];
    const allowed = ['name','description','score_type','score_value','max_score','is_deduction','is_one_time','requires_proof','sort_order','is_active'];

    // 前端传 score 映射到 score_value
    if (req.body.score !== undefined && req.body.score_value === undefined) {
      fields.push('score_value = ?');
      values.push(req.body.score);
    }

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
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

    // college_admin 只能删除本学院的指标
    if (role === 'college_admin' && oldData[0].college_id !== collegeId) {
      return res.status(403).json({ success: false, message: '无权删除该指标' });
    }

    await pool.query('UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [req.params.id]);

    // 记录审计日志
    await logAuditEvent('DELETE', 'metrics', req.params.id, oldData[0], null, userId);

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
  batchDisable
};