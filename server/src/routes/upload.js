const express = require('express');
const router = express.Router();
const { upload, uploadFile } = require('../controllers/uploadController');
const { requireAuth } = require('../middleware/auth');
const { validateFileContent } = require('../middleware/upload');

router.use(requireAuth);
router.post('/', upload.single('file'), validateFileContent, uploadFile);

module.exports = router;
