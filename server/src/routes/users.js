const express = require('express');
const router = express.Router();
const c = require('../controllers/usersController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/classes', c.getClasses);
router.get('/', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.list);
router.post('/batch', requireRole('school_admin', 'college_admin'), c.batchImport);
router.put('/batch-update', requireRole('school_admin', 'college_admin'), c.batchUpdate);
router.put('/batch-archive', requireRole('school_admin', 'college_admin'), c.batchArchive);
router.put('/batch-restore', requireRole('school_admin', 'college_admin'), c.batchRestore);
router.get('/:id', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.get);
router.post('/', requireRole('school_admin', 'college_admin'), c.create);
router.put('/:id', requireRole('school_admin', 'college_admin'), c.update);
router.delete('/:id', requireRole('school_admin', 'college_admin'), c.remove);

module.exports = router;
