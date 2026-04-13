const pool = require('../config/db');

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
async function getImportHistories(userId, page = 1, limit = 20, filters = {}) {
  try {
    const offset = (page - 1) * limit;
    let query = `
      SELECT ih.*,
             u.username as operator_name,
             u.role as operator_role
      FROM import_histories ih
      LEFT JOIN users u ON u.id = ih.user_id
      WHERE 1=1
    `;
    const params = [];

    // 按用户筛选
    if (userId) {
      query += ' AND ih.user_id = ?';
      params.push(userId);
    }

    // 按状态筛选
    if (filters.status) {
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
    params.push(parseInt(limit), parseInt(offset));

    const [histories] = await pool.query(query, params);

    // 获取总数
    let countQuery = 'SELECT COUNT(*) as total FROM import_histories WHERE 1=1';
    const countParams = [];

    if (userId) {
      countQuery += ' AND user_id = ?';
      countParams.push(userId);
    }
    if (filters.status) {
      countQuery += ' AND status = ?';
      countParams.push(filters.status);
    }
    if (filters.startDate) {
      countQuery += ' AND DATE(created_at) >= ?';
      countParams.push(filters.startDate);
    }
    if (filters.endDate) {
      countQuery += ' AND DATE(created_at) <= ?';
      countParams.push(filters.endDate);
    }
    if (filters.collegeId) {
      countQuery += ' AND college_id = ?';
      countParams.push(filters.collegeId);
    }

    const [countResult] = await pool.query(countQuery, countParams);
    const total = countResult[0].total;

    // 格式化返回数据
    const formattedHistories = histories.map(history => ({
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
      metadata: history.metadata ? JSON.parse(history.metadata) : {},
      created_at: history.created_at
    }));

    return {
      histories: formattedHistories,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit)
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
       u.username as operator_name,
       u.role as operator_role
       FROM import_histories ih
       LEFT JOIN users u ON u.id = ih.user_id
       WHERE ih.id = ?`,
      [id]
    );

    if (!histories.length) {
      return null;
    }

    const history = histories[0];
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
      metadata: history.metadata ? JSON.parse(history.metadata) : {},
      created_at: history.created_at
    };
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
async function getImportStatistics(userId = null, collegeId = null) {
  try {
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
      FROM import_histories
      WHERE 1=1
    `;
    const params = [];

    if (userId) {
      query += ' AND user_id = ?';
      params.push(userId);
    }
    if (collegeId) {
      query += ' AND college_id = ?';
      params.push(collegeId);
    }

    const [stats] = await pool.query(query, params);

    // 获取最近7天的每日导入量
    let dailyQuery = `
      SELECT
        DATE(created_at) as date,
        COUNT(*) as count,
        SUM(metrics_count) as metrics_added
      FROM import_histories
      WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
    `;
    const dailyParams = [];

    if (userId) {
      dailyQuery += ' AND user_id = ?';
      dailyParams.push(userId);
    }
    if (collegeId) {
      dailyQuery += ' AND college_id = ?';
      dailyParams.push(collegeId);
    }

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