const express = require('express');
const router = express.Router();
const { upload, uploadFile } = require('../controllers/uploadController');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);
router.post('/', upload.single('file'), uploadFile);

module.exports = router;
