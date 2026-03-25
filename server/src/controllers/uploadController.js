const upload = require('../middleware/upload');

// POST /api/upload - 上传附件
function uploadFile(req, res) {
  if (!req.file) return res.status(400).json({ success: false, message: '未收到文件' });
  const url = `/uploads/${req.file.filename}`;
  res.json({ success: true, url, originalName: req.file.originalname });
}

module.exports = { upload, uploadFile };
