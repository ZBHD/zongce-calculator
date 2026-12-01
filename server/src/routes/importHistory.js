const express = require('express');
const router = express.Router();
const { requireAuth, requireRole } = require('../middleware/auth');
const c = require('../controllers/importHistoryController');

// 所有导入历史接口都需要认证
router.use(requireAuth);
// 导入历史是评分标准维护的附带产物，随评分标准一起归院级。
// 注意 importHistoryService.canViewImportHistory 仍保留校级分支：那是记录级过滤，
// 作为纵深防御留下，但路由层已不再放校级进来。
router.use(requireRole('college_admin'));

// GET /api/import-histories - 获取导入历史列表
router.get('/', c.list);

// GET /api/import-histories/statistics - 获取导入统计报告
router.get('/statistics', c.statistics);

// POST /api/import-histories/:id/rollback - 回滚该次导入创建的指标
router.post('/:id/rollback', c.rollback);

// GET /api/import-histories/:id - 获取单个导入历史详情
router.get('/:id', c.detail);

module.exports = router;
