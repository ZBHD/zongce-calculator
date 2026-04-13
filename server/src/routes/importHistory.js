const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const c = require('../controllers/importHistoryController');

// 所有导入历史接口都需要认证
router.use(requireAuth);

// GET /api/import-histories - 获取导入历史列表
router.get('/', c.list);

// GET /api/import-histories/:id - 获取单个导入历史详情
router.get('/:id', c.detail);

// GET /api/import-histories/statistics - 获取导入统计报告
router.get('/statistics', c.statistics);

module.exports = router;