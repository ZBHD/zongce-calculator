const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { recordAudit } = require('../services/auditLogger');
let fileTypeFromFile;

const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const ALLOWED_MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.webp': 'image/webp',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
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
  // Bound multipart metadata as well as the file body to prevent oversized
  // field/part floods from consuming parser memory and CPU.
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
    fields: 20,
    parts: 25,
    fieldSize: 64 * 1024,
  },
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.pdf', '.heic', '.heif', '.webp', '.docx'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowed.includes(ext)) {
      return cb(new Error('仅支持 JPG/PNG/PDF/HEIC/WebP/DOCX 格式'));
    }
    // 校验声明 MIME 类型；HEIC/HEIF 接受各自标准 MIME，不再跳过。
    const expectedMime = ALLOWED_MIME[ext];
    const validMime = expectedMime === 'image/heic' && ['image/heic', 'image/heif'].includes(file.mimetype)
      ? true : file.mimetype === expectedMime;
    if (expectedMime && !validMime) {
      return cb(new Error('文件类型与扩展名不匹配'));
    }
    cb(null, true);
  },
});

// Magic Bytes 校验中间件：验证已上传文件的实际内容类型
const ALLOWED_MAGIC_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'image/heic', 'image/heif',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const EXTENSION_MAGIC_TYPES = {
  '.jpg': new Set(['image/jpeg']), '.jpeg': new Set(['image/jpeg']),
  '.png': new Set(['image/png']), '.webp': new Set(['image/webp']),
  '.pdf': new Set(['application/pdf']),
  // HEIC/HEIF brands are both valid ISO-BMFF variants and file-type may
  // report either image/heic or image/heif depending on the major brand.
  '.heic': new Set(['image/heic', 'image/heif']),
  '.heif': new Set(['image/heic', 'image/heif']),
  '.docx': new Set(['application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
};

function detectBasicMagic(buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png' };
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mime: 'image/jpeg' };
  if (buffer.subarray(0, 4).toString() === '%PDF') return { mime: 'application/pdf' };
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return { mime: 'image/webp' };
  if (buffer.subarray(4, 8).toString() === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString();
    if (['heic', 'heix', 'hevc', 'hevx'].includes(brand)) return { mime: 'image/heic' };
    if (['mif1', 'msf1'].includes(brand)) return { mime: 'image/heif' };
  }
  return null;
}

async function validateFileContent(req, res, next) {
  if (!req.file) return next();

  const ext = path.extname(req.file.originalname).toLowerCase();
  try {
    let type;
    try {
      if (!fileTypeFromFile) ({ fileTypeFromFile } = await import('file-type'));
      type = await fileTypeFromFile(req.file.path);
    } catch (loadError) {
      // Jest/CommonJS runtimes without VM ESM support still get deterministic
      // signature validation; production uses file-type@22 above.
      type = detectBasicMagic(await fs.promises.readFile(req.file.path));
    }
    const expected = EXTENSION_MAGIC_TYPES[ext];
    const mimeMatches = Boolean(type && expected && expected.has(type.mime));
    if (!type || !ALLOWED_MAGIC_TYPES.has(type.mime) || !mimeMatches) {
      // 删除无效文件
      await fs.promises.unlink(req.file.path).catch(() => {});
      await recordAudit('attachment.rejected', req, {
        reason: 'magic_mismatch',
        original_name: req.file.originalname,
        declared_mime: req.file.mimetype,
        detected_mime: type?.mime || null,
        size_bytes: req.file.size,
      }, { outcome: 'denied', targetType: 'file_upload' });
      return res.status(400).json({ success: false, message: '文件内容与扩展名不匹配，上传被拒绝' });
    }
    next();
  } catch (err) {
    await fs.promises.unlink(req.file.path).catch(() => {});
    await recordAudit('attachment.rejected', req, {
      reason: 'magic_validation_error',
      original_name: req.file.originalname,
      declared_mime: req.file.mimetype,
      size_bytes: req.file.size,
    }, { outcome: 'failure', targetType: 'file_upload', failureReason: err.message });
    return res.status(400).json({ success: false, message: '文件内容校验失败' });
  }
}

module.exports = upload;
module.exports.validateFileContent = validateFileContent;
