const express = require('express');
const router = express.Router();
const c = require('../controllers/metricsController');
const { requireAuth } = require('../middleware/auth');
const { requireMetricsWrite } = require('../middleware/metricsWrite');

// 读接口不设角色限制（范围由 metricsController 按 college_id 裁剪）。
// 写接口的权限规则见 middleware/metricsWrite.js：写权限归院级，校级只读。
router.use(requireAuth);
router.get('/', c.listWithCategories);
router.get('/simple-list', c.simpleList);
router.get('/:id', c.get);
router.post('/', requireMetricsWrite, c.create);
router.put('/:id', requireMetricsWrite, c.update);
router.delete('/:id', requireMetricsWrite, c.remove);

// 批量操作接口（需要指标写权限）
router.post('/batch-update', requireMetricsWrite, c.batchUpdate);
router.post('/batch-delete', requireMetricsWrite, c.batchDelete);
router.post('/batch-enable', requireMetricsWrite, c.batchEnable);
router.post('/batch-disable', requireMetricsWrite, c.batchDisable);

module.exports = router;
