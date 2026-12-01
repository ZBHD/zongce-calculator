const express = require('express');
const router = express.Router();
const c = require('../controllers/usersController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { upload, validateXlsxUpload } = require('../middleware/xlsxUpload');

router.use(requireAuth);
router.get('/classes', c.getClasses);
router.get('/', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.list);
router.post('/batch-parse', requireRole('school_admin', 'college_admin', 'counselor'), upload.single('file'), validateXlsxUpload, c.parseBatchExcel);
router.post('/batch', requireRole('school_admin', 'college_admin', 'counselor'), c.batchImport);
router.put('/batch-update', requireRole('school_admin', 'college_admin', 'counselor'), c.batchUpdate);
router.put('/batch-archive', requireRole('school_admin', 'college_admin', 'counselor'), c.batchArchive);
router.put('/batch-restore', requireRole('school_admin', 'college_admin', 'counselor'), c.batchRestore);
router.get('/:id', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.get);
router.post('/', requireRole('school_admin', 'college_admin', 'counselor'), c.create);
router.put('/:id', requireRole('school_admin', 'college_admin', 'counselor'), c.update);
router.delete('/:id', requireRole('school_admin', 'college_admin', 'counselor'), c.remove);

module.exports = router;
