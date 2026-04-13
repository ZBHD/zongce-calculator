const express = require('express');
const router = express.Router();
const c = require('../controllers/metricsController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/', c.listWithCategories);
router.get('/simple-list', c.simpleList);
router.get('/:id', c.get);
router.post('/', requireRole('school_admin', 'college_admin'), c.create);
router.put('/:id', requireRole('school_admin', 'college_admin'), c.update);
router.delete('/:id', requireRole('school_admin', 'college_admin'), c.remove);

// 批量操作接口（需要管理员权限）
router.post('/batch-update', requireRole('school_admin', 'college_admin'), c.batchUpdate);
router.post('/batch-delete', requireRole('school_admin', 'college_admin'), c.batchDelete);
router.post('/batch-enable', requireRole('school_admin', 'college_admin'), c.batchEnable);
router.post('/batch-disable', requireRole('school_admin', 'college_admin'), c.batchDisable);

module.exports = router;
