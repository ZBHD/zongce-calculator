const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const fileType = require('file-type');

const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.webp': 'image/webp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(16).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.pdf', '.heic', '.heif', '.webp', '.docx'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      return cb(new Error('仅支持 JPG/PNG/PDF/HEIC/WebP/DOCX 格式'));
    }
    // 校验 MIME 类型（HEIC/HEIF 跳过，因其 MIME 不统一）
    const expectedMime = ALLOWED_MIME[ext];
    if (expectedMime && file.mimetype !== expectedMime) {
      return cb(new Error('文件类型与扩展名不匹配'));
    }
    cb(null, true);
  },
});

// Magic Bytes 校验中间件：验证已上传文件的实际内容类型
const ALLOWED_MAGIC_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

async function validateFileContent(req, res, next) {
  if (!req.file) return next();

  const ext = path.extname(req.file.originalname).toLowerCase();
  // HEIC/HEIF 无标准 Magic Bytes，跳过内容校验
  if (['.heic', '.heif'].includes(ext)) return next();

  try {
    const type = await fileType.fromFile(req.file.path);
    if (!type || !ALLOWED_MAGIC_TYPES.has(type.mime)) {
      // 删除无效文件
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ success: false, message: '文件内容与扩展名不匹配，上传被拒绝' });
    }
    next();
  } catch (err) {
    fs.unlink(req.file.path, () => {});
    return res.status(400).json({ success: false, message: '文件内容校验失败' });
  }
}

module.exports = upload;
module.exports.validateFileContent = validateFileContent;
