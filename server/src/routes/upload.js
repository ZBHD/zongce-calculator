const express = require('express');
const router = express.Router();
const { upload, uploadFile } = require('../controllers/uploadController');
const { requireAuth } = require('../middleware/auth');
const { validateFileContent } = require('../middleware/upload');
const { recordAudit } = require('../services/auditLogger');

function handleUploadError(err, req, res, next) {
  if (!err) return next();
  recordAudit('attachment.rejected', req, { reason: err.message }, { outcome: 'denied' });
  return res.status(400).json({
    success: false,
    message: err.message || '上传文件无效',
  });
}

router.use(requireAuth);
router.post('/', upload.single('file'), validateFileContent, uploadFile);
router.use(handleUploadError);

module.exports = router;
module.exports.handleUploadError = handleUploadError;
