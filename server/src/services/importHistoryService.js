const pool = require('../config/db');

const MAX_PAGE = 100000;
const MAX_LIMIT = 100;
const VALID_STATUSES = new Set(['pending', 'completed', 'partial', 'failed']);

function normalizeScope(scopeOrUserId, legacyCollegeId = null) {
  if (scopeOrUserId && typeof scopeOrUserId === 'object') {
    return {
      role: scopeOrUserId.role || 'self',
      userId: scopeOrUserId.userId ?? scopeOrUserId.id ?? null,
      collegeId: scopeOrUserId.collegeId ?? scopeOrUserId.college_id ?? null,
    };
  }
  return {
    role: legacyCollegeId ? 'college_admin' : 'self',
    userId: scopeOrUserId ?? null,
    collegeId: legacyCollegeId ?? null,
  };
}

function normalizePagination(page = 1, limit = 20) {
  const p = Number(page);
  const l = Number(limit);
  if (!Number.isSafeInteger(p) || p < 1 || p > MAX_PAGE
    || !Number.isSafeInteger(l) || l < 1 || l > MAX_LIMIT) {
    throw new Error('分页参数无效');
  }
  return { page: p, limit: l, offset: (p - 1) * l };
}

function appendScope(where, params, scope) {
  if (scope.role === 'school_admin') {
    return;
  }
  if (scope.role === 'college_admin') {
    if (scope.collegeId === null || scope.collegeId === undefined) {
      where.push('ih.user_id = ?');
      params.push(scope.userId);
    } else {
      where.push('ih.college_id = ?');
      params.push(scope.collegeId);
    }
    return;
  }
  where.push('ih.user_id = ?');
  params.push(scope.userId);
}

function parseMetadata(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function formatHistory(history) {
  return {
    id: history.id,
    user_id: history.user_id,
    operator_name: history.operator_name,
    operator_role: history.operator_role,
    college_id: history.college_id,
    categories_count: history.categories_count,
    metrics_count: history.metrics_count,
    success_metrics: history.success_metrics,
    failed_metrics: history.failed_metrics,
    status: history.status,
    error_message: history.error_message,
    metadata: parseMetadata(history.metadata),
    created_at: history.created_at,
  };
}

/**
 * 创建导入历史记录
 */
async function createImportHistory(data) {
  try {
    const {
      user_id,
      college_id,
      categories_count = 0,
      metrics_count = 0,
      success_metrics = 0,
      failed_metrics = 0,
      status = 'completed',
      error_message = null,
      metadata = {}
      } = data;

    if (!Number.isSafeInteger(Number(user_id)) || Number(user_id) < 1) {
      throw new Error('操作用户ID无效');
    }
    if (!VALID_STATUSES.has(status)) throw new Error('导入状态无效');
    for (const count of [categories_count, metrics_count, success_metrics, failed_metrics]) {
      if (!Number.isSafeInteger(Number(count)) || Number(count) < 0 || Number(count) > 100000) {
        throw new Error('导入数量无效');
      }
    }

    const [result] = await pool.query(
      `INSERT INTO import_histories (
        user_id, college_id, categories_count, metrics_count,
        success_metrics, failed_metrics, status, error_message, metadata
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user_id,
        college_id,
        categories_count,
        metrics_count,
        success_metrics,
        failed_metrics,
        status,
        error_message,
        JSON.stringify(metadata)
      ]
    );

    return result.insertId;
  } catch (error) {
    console.error('[importHistoryService] createImportHistory error:', error);
    throw error;
  }
}

/**
 * 获取用户的导入历史列表
 */
async function getImportHistories(scopeOrUserId, page = 1, limit = 20, filters = {}) {
  try {
    const pagination = normalizePagination(page, limit);
    const scope = normalizeScope(scopeOrUserId);
    const where = ['1=1'];
    const params = [];
    appendScope(where, params, scope);
    let query = `
      SELECT ih.*,
             u.name as operator_name,
             u.role as operator_role
      FROM import_histories ih
      LEFT JOIN users u ON u.id = ih.user_id
      WHERE ${where.join(' AND ')}
    `;

    // 按状态筛选
    if (filters.status) {
      if (!VALID_STATUSES.has(filters.status)) throw new Error('状态参数无效');
      query += ' AND ih.status = ?';
      params.push(filters.status);
    }

    // 按时间范围筛选
    if (filters.startDate) {
      query += ' AND DATE(ih.created_at) >= ?';
      params.push(filters.startDate);
    }
    if (filters.endDate) {
      query += ' AND DATE(ih.created_at) <= ?';
      params.push(filters.endDate);
    }

    // 按学院筛选
    if (filters.collegeId) {
      query += ' AND ih.college_id = ?';
      params.push(filters.collegeId);
    }

    // 排序和分页
    query += ' ORDER BY ih.created_at DESC LIMIT ? OFFSET ?';
    params.push(pagination.limit, pagination.offset);

    const [histories] = await pool.query(query, params);

    // 获取总数
    const countWhere = ['1=1'];
    const countParams = [];
    appendScope(countWhere, countParams, scope);
    let countQuery = `SELECT COUNT(*) as total FROM import_histories ih WHERE ${countWhere.join(' AND ')}`;
    if (filters.status) {
      countQuery += ' AND ih.status = ?';
      countParams.push(filters.status);
    }
    if (filters.startDate) {
      countQuery += ' AND DATE(ih.created_at) >= ?';
      countParams.push(filters.startDate);
    }
    if (filters.endDate) {
      countQuery += ' AND DATE(ih.created_at) <= ?';
      countParams.push(filters.endDate);
    }
    if (filters.collegeId) {
      countQuery += ' AND ih.college_id = ?';
      countParams.push(filters.collegeId);
    }

    const [countResult] = await pool.query(countQuery, countParams);
    const total = countResult[0].total;

    // 格式化返回数据
    const formattedHistories = histories.map(formatHistory);

    return {
      histories: formattedHistories,
      total,
      page: pagination.page,
      limit: pagination.limit,
      pages: Math.ceil(total / pagination.limit)
    };
  } catch (error) {
    console.error('[importHistoryService] getImportHistories error:', error);
    throw error;
  }
}

/**
 * 获取单个导入历史的详细信息
 */
async function getImportHistoryById(id) {
  try {
    const [histories] = await pool.query(
      `SELECT ih.*,
       u.name as operator_name,
       u.role as operator_role
       FROM import_histories ih
       LEFT JOIN users u ON u.id = ih.user_id
       WHERE ih.id = ?`,
      [id]
    );

    if (!histories.length) {
      return null;
    }

    return formatHistory(histories[0]);
  } catch (error) {
    console.error('[importHistoryService] getImportHistoryById error:', error);
    throw error;
  }
}

/**
 * 更新导入历史状态
 */
async function updateImportHistoryStatus(id, status, error_message = null) {
  try {
    if (!VALID_STATUSES.has(status)) throw new Error('导入状态无效');
    const updates = ['status = ?'];
    const values = [status];

    if (error_message !== null) {
      updates.push('error_message = ?');
      values.push(error_message);
    }

    values.push(id);

    await pool.query(
      `UPDATE import_histories SET ${updates.join(', ')} WHERE id = ?`,
      values
    );

    return true;
  } catch (error) {
    console.error('[importHistoryService] updateImportHistoryStatus error:', error);
    throw error;
  }
}

/**
 * 统计导入历史报告
 */
async function getImportStatistics(scopeOrUserId = null, legacyCollegeId = null) {
  try {
    const scope = normalizeScope(scopeOrUserId, legacyCollegeId);
    let query = `
      SELECT
        COUNT(*) as total_imports,
        SUM(categories_count) as total_categories,
        SUM(metrics_count) as total_metrics,
        SUM(success_metrics) as successful_metrics,
        SUM(failed_metrics) as failed_metrics,
        AVG(success_metrics * 100.0 / NULLIF(metrics_count, 0)) as success_rate,
        COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed_count,
        COUNT(CASE WHEN status = 'partial' THEN 1 END) as partial_count,
        COUNT(CASE WHEN status = 'failed' THEN 1 END) as failed_count
      FROM import_histories ih
      WHERE 1=1
    `;
    const params = [];
    const scopeWhere = [];
    appendScope(scopeWhere, params, scope);
    if (scopeWhere.length) query += ` AND ${scopeWhere.join(' AND ')}`;

    const [stats] = await pool.query(query, params);

    // 获取最近7天的每日导入量
    let dailyQuery = `
      SELECT
        DATE(created_at) as date,
        COUNT(*) as count,
        SUM(metrics_count) as metrics_added
      FROM import_histories ih
      WHERE ih.created_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
    `;
    const dailyParams = [];
    const dailyScopeWhere = [];
    appendScope(dailyScopeWhere, dailyParams, scope);
    if (dailyScopeWhere.length) dailyQuery += ` AND ${dailyScopeWhere.join(' AND ')}`;

    dailyQuery += ' GROUP BY DATE(created_at) ORDER BY date DESC';

    const [dailyStats] = await pool.query(dailyQuery, dailyParams);

    return {
      overview: stats[0],
      daily_stats: dailyStats
    };
  } catch (error) {
    console.error('[importHistoryService] getImportStatistics error:', error);
    throw error;
  }
}

/**
 * 批量删除旧的导入历史记录
 */
async function deleteOldImportHistories(daysToKeep = 90) {
  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

    const [result] = await pool.query(
      'DELETE FROM import_histories WHERE created_at < ?',
      [cutoffDate]
    );

    return result.affectedRows;
  } catch (error) {
    console.error('[importHistoryService] deleteOldImportHistories error:', error);
    throw error;
  }
}

module.exports = {
  createImportHistory,
  getImportHistories,
  getImportHistoryById,
  updateImportHistoryStatus,
  getImportStatistics,
  deleteOldImportHistories
};
