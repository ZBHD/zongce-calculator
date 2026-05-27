const path = require('path');

// POST /api/upload
function uploadFile(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: '未选择文件' });
    }
    const url = `/uploads/${req.file.filename}`;
    res.json({ success: true, data: { url, filename: req.file.originalname } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { uploadFile };
