const express = require('express');
const router = express.Router();
const upload = require('../middleware/upload');
const { requireAuth, requireRole } = require('../middleware/auth');
const { parse, confirm } = require('../controllers/metricsImportController');

router.use(requireAuth);
router.use(requireRole('college_admin', 'school_admin'));

router.post('/parse', upload.single('document'), parse);
router.post('/confirm', confirm);

module.exports = router;