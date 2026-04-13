const pool = require('../config/db');

// GET /api/metrics - 获取所有指标（含分类树）- 优化版本
async function listWithCategories(req, res) {
  try {
    // 使用JOIN一次性获取所有数据，避免N+1查询问题
    const [results] = await pool.query(`
      SELECT
        mc.*,
        m.id as metric_id,
        m.name as metric_name,
        m.score_value,
        m.score_type,
        m.is_deduction,
        m.is_one_time,
        m.requires_proof,
        m.sort_order as metric_sort_order,
        m.is_active as metric_active,
        u.username as created_by_username
      FROM metric_categories mc
      LEFT JOIN metrics m ON m.category_id = mc.id AND m.is_active = 1
      LEFT JOIN users u ON u.id = m.created_by
      WHERE mc.level IN (1, 2)
      ORDER BY mc.level, mc.sort_order, mc.id, m.sort_order
    `);

    // 在内存中构建树结构
    const tree = buildMetricTree(results);
    res.json({ success: true, data: tree });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/metrics/simple-list - 获取简单的指标列表（用于批量操作）
async function simpleList(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, category_id, score_type, score_value, is_active, created_at FROM metrics WHERE is_active = 1 ORDER BY sort_order'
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
    const userId = req.user?.id || null; // 从认证中间件获取用户ID

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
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

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
    }

    // 执行软删除
    const [result] = await pool.query(
      'UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id IN (?) AND is_active = 1',
      [ids]
    );

    // 记录审计日志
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

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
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

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: '缺少ID数组' });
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
    const { category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order } = req.body;
    const userId = req.user?.id || null;

    const [result] = await pool.query(
      'INSERT INTO metrics (category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [category_id, name, description, score_type, score_value, score_config ? JSON.stringify(score_config) : null, max_score, is_deduction||0, is_one_time||0, requires_proof!==undefined?requires_proof:1, sort_order||0, userId]
    );

    // 记录审计日志
    if (userId) {
      await logAuditEvent('INSERT', 'metrics', result.insertId, null, req.body, userId);
    }

    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/:id
async function update(req, res) {
  try {
    const fields = [];
    const values = [];
    const allowed = ['name','description','score_type','score_value','max_score','is_deduction','is_one_time','requires_proof','sort_order','is_active'];
    const userId = req.user?.id || null;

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
    if (req.body.created_by !== undefined) {
      fields.push('created_by = ?');
      values.push(userId);
    }

    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });

    values.push(req.params.id);

    // 先获取旧数据用于审计
    const [oldData] = await pool.query('SELECT * FROM metrics WHERE id = ?', [req.params.id]);

    await pool.query(`UPDATE metrics SET ${fields.join(', ')} WHERE id = ?`, values);

    // 记录审计日志
    if (userId && oldData.length > 0) {
      await logAuditEvent('UPDATE', 'metrics', req.params.id, oldData[0], req.body, userId);
    }

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/metrics/:id（软删除：设 is_active=0）
async function remove(req, res) {
  try {
    const userId = req.user?.id || null;

    // 先获取旧数据用于审计
    const [oldData] = await pool.query('SELECT * FROM metrics WHERE id = ? AND is_active = 1', [req.params.id]);

    await pool.query('UPDATE metrics SET is_active = 0, deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [req.params.id]);

    // 记录审计日志
    if (userId && oldData.length > 0) {
      await logAuditEvent('DELETE', 'metrics', req.params.id, oldData[0], null, userId);
    }

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// 辅助函数：构建指标树结构
function buildMetricTree(results) {
  const map = new Map();
  const roots = [];

  // 首先将所有节点放入map
  results.forEach(row => {
    const node = {
      ...row,
      children: []
    };
    map.set(row.id || row.metric_id, node);
  });

  // 构建树结构
  results.forEach(row => {
    const node = map.get(row.id || row.metric_id);

    if (row.level === 1 || !row.parent_id) {
      // 一级分类
      if (row.metric_id) {
        node.children.push({
          id: row.metric_id,
          name: row.metric_name,
          score_value: row.score_value,
          score_type: row.score_type,
          is_deduction: Boolean(row.is_deduction),
          is_one_time: Boolean(row.is_one_time),
          requires_proof: Boolean(row.requires_proof),
          sort_order: row.metric_sort_order,
          is_active: Boolean(row.metric_active),
          children: [],
          created_at: row.created_at
        });
      }
    } else {
      // 二级分类的子指标
      const parentNode = map.get(row.parent_id);
      if (parentNode && parentNode.children) {
        if (row.metric_id) {
          parentNode.children.push({
            id: row.metric_id,
            name: row.metric_name,
            score_value: row.score_value,
            score_type: row.score_type,
            is_deduction: Boolean(row.is_deduction),
            is_one_time: Boolean(row.is_one_time),
            requires_proof: Boolean(row.requires_proof),
            sort_order: row.metric_sort_order,
            is_active: Boolean(row.metric_active),
            children: [],
            created_at: row.created_at
          });
        }
      }
    }
  });

  // 收集一级分类
  results.forEach(row => {
    if (row.level === 1) {
      const node = map.get(row.id);
      if (node && (!node.children || node.children.length === 0)) {
        roots.push(node);
      }
    }
  });

  return roots;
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