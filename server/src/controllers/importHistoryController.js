const { getImportHistories, getImportHistoryById, getImportStatistics } = require('../services/importHistoryService');
const pool = require('../config/db');
const { recordAudit } = require('../services/auditLogger');

const MAX_PAGE = 100000;
const MAX_LIMIT = 100;
const VALID_STATUSES = new Set(['pending', 'completed', 'partial', 'failed']);

function parsePositiveInteger(value, fallback, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) return null;
  return parsed;
}

function normalizeHistoryPagination(page = 1, limit = 20) {
  const normalizedPage = parsePositiveInteger(page, 1, MAX_PAGE);
  const normalizedLimit = parsePositiveInteger(limit, 20, MAX_LIMIT);
  if (normalizedPage === null || normalizedLimit === null) return { ok: false };
  return { ok: true, page: normalizedPage, limit: normalizedLimit };
}

function canViewImportHistory(caller, history) {
  if (!caller || !history) return false;
  if (caller.role === 'school_admin') return true;
  if (caller.role === 'college_admin') {
    return caller.college_id !== null && caller.college_id !== undefined
      && history.college_id !== null && history.college_id !== undefined
      && String(caller.college_id) === String(history.college_id);
  }
  return String(caller.id) === String(history.user_id);
}

function validateDate(value) {
  if (value === undefined || value === null || value === '') return true;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value));
}

function buildScope(user) {
  if (user?.role === 'school_admin') return { role: 'school_admin', userId: user.id };
  if (user?.role === 'college_admin') {
    return { role: 'college_admin', userId: user.id, collegeId: user.college_id ?? null };
  }
  return { role: 'self', userId: user?.id ?? null };
}

function parseRollbackMetricIds(metadata) {
  const ids = metadata && typeof metadata === 'object' && Array.isArray(metadata.created_metric_ids)
    ? metadata.created_metric_ids : [];
  return [...new Set(ids.filter(id => Number.isSafeInteger(Number(id)) && Number(id) > 0).map(Number))];
}

/**
 * GET /api/import-histories - 获取导入历史列表
 */
async function list(req, res) {
  try {
    const {
      page = 1,
      limit = 20,
      status,
      startDate,
      endDate,
      collegeId
    } = req.query;

    const pagination = normalizeHistoryPagination(page, limit);
    if (!pagination.ok) {
      return res.status(400).json({ success: false, message: '分页参数无效（limit 最大100）' });
    }
    if (status && !VALID_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: '状态参数无效' });
    }
    if (!validateDate(startDate) || !validateDate(endDate)) {
      return res.status(400).json({ success: false, message: '日期参数无效' });
    }
    if (collegeId !== undefined && collegeId !== '' && (!/^\d+$/.test(String(collegeId)) || Number(collegeId) < 1)) {
      return res.status(400).json({ success: false, message: '学院ID参数无效' });
    }

    const filters = {};
    if (status) filters.status = status;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;
    if (collegeId) filters.collegeId = collegeId;

    const caller = req.user || {};
    const scope = buildScope(caller);
    // 院管理员只能查看本学院，不能通过查询参数切换租户；校管理员可按学院筛选。
    if (caller.role === 'college_admin') delete filters.collegeId;
    const result = await getImportHistories(scope, pagination.page, pagination.limit, filters);

    res.json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('[importHistoryController] list error:', error);
    res.status(500).json({
      success: false,
      message: '获取导入历史失败'
    });
  }
}

/**
 * GET /api/import-histories/:id - 获取单个导入历史详情
 */
async function detail(req, res) {
  try {
    const historyId = parseInt(req.params.id);
    if (!Number.isSafeInteger(historyId) || historyId < 1) {
      return res.status(400).json({ success: false, message: '导入历史ID无效' });
    }
    const history = await getImportHistoryById(historyId);

    if (!history) {
      return res.status(404).json({
        success: false,
        message: '导入历史记录不存在'
      });
    }

    if (!canViewImportHistory(req.user, history)) {
      return res.status(403).json({ success: false, message: '无权查看该导入历史' });
    }

    res.json({
      success: true,
      data: history
    });
  } catch (error) {
    console.error('[importHistoryController] detail error:', error);
    res.status(500).json({
      success: false,
      message: '获取导入历史详情失败'
    });
  }
}

/**
 * GET /api/import-histories/statistics - 获取导入统计报告
 */
async function statistics(req, res) {
  try {
    const stats = await getImportStatistics(buildScope(req.user || {}));

    res.json({
      success: true,
      data: stats
    });
  } catch (error) {
    console.error('[importHistoryController] statistics error:', error);
    res.status(500).json({
      success: false,
      message: '获取导入统计数据失败'
    });
  }
}

/**
 * POST /api/import-histories/:id/rollback
 * 仅回滚该次导入实际创建的指标。历史记录和分类保留，避免误删被其他导入复用的数据。
 */
async function rollback(req, res) {
  const historyId = Number(req.params.id);
  if (!Number.isSafeInteger(historyId) || historyId < 1) {
    return res.status(400).json({ success: false, message: '导入历史ID无效' });
  }
  try {
    const history = await getImportHistoryById(historyId);
    if (!history) return res.status(404).json({ success: false, message: '导入历史记录不存在' });
    if (!canViewImportHistory(req.user, history)) {
      return res.status(403).json({ success: false, message: '无权回滚该导入历史' });
    }
    if (!['completed', 'partial'].includes(history.status)) {
      return res.status(409).json({ success: false, message: '当前状态不支持回滚' });
    }
    const metadata = history.metadata && typeof history.metadata === 'object' ? history.metadata : {};
    if (metadata.rolled_back_at) {
      return res.json({ success: true, affectedRows: 0, message: '该导入已回滚' });
    }
    const ids = parseRollbackMetricIds(metadata);
    if (!ids.length) {
      return res.status(409).json({ success: false, message: '该历史缺少可回滚的指标记录' });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const placeholders = ids.map(() => '?').join(',');
      const isCollegeScoped = req.user.role === 'college_admin' && req.user.college_id != null;
      const scopeSql = isCollegeScoped ? ' AND college_id=?' : '';
      const scopeParams = isCollegeScoped ? [...ids, req.user.college_id] : ids;
      const [result] = await conn.query(
        `UPDATE metrics SET is_active=0, deleted_at=CURRENT_TIMESTAMP
         WHERE id IN (${placeholders}) AND is_active=1${scopeSql}`, scopeParams
      );
      const nextMetadata = { ...metadata, rolled_back_at: new Date().toISOString(), rolled_back_metric_ids: ids };
      await conn.query('UPDATE import_histories SET metadata=? WHERE id=?', [JSON.stringify(nextMetadata), historyId]);
      await conn.commit();
      await recordAudit('metrics_import.rolled_back', req, {
        history_id: historyId, metric_ids: ids, affected_rows: result.affectedRows,
      }, { targetType: 'import_history', targetId: historyId });
      return res.json({ success: true, affectedRows: result.affectedRows, message: `已回滚 ${result.affectedRows} 条指标` });
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  } catch (error) {
    console.error('[importHistoryController] rollback error:', error);
    return res.status(500).json({ success: false, message: '回滚导入失败' });
  }
}

module.exports = {
  list,
  detail,
  statistics,
  rollback,
  canViewImportHistory,
  normalizeHistoryPagination,
  parseRollbackMetricIds,
};
