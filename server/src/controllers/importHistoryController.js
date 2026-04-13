const { getImportHistories, getImportHistoryById, getImportStatistics } = require('../services/importHistoryService');

/**
 * GET /api/import-histories - 获取导入历史列表
 */
async function list(req, res) {
  try {
    const userId = req.user?.id;
    const {
      page = 1,
      limit = 20,
      status,
      startDate,
      endDate,
      collegeId
    } = req.query;

    const filters = {};
    if (status) filters.status = status;
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;
    if (collegeId) filters.collegeId = collegeId;

    const result = await getImportHistories(
      userId,
      parseInt(page),
      parseInt(limit),
      filters
    );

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
    const history = await getImportHistoryById(historyId);

    if (!history) {
      return res.status(404).json({
        success: false,
        message: '导入历史记录不存在'
      });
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
    const userId = req.user?.id;
    const collegeId = req.user?.college_id || null;

    const stats = await getImportStatistics(userId, collegeId);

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

module.exports = {
  list,
  detail,
  statistics
};