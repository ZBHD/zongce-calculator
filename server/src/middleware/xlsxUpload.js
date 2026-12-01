const multer = require('multer');
const { securityLog } = require('./securityLog');
const { recordAudit } = require('../services/auditLogger');

// 辅导员-班级批量导入专用上传。
//
// 为什么不能复用 middleware/upload.js 的 validateFileContent：
//   1. 它的魔数白名单只覆盖图片/PDF/docx，没有 xlsx（xlsx 是 ZIP 容器，file-type
//      会报 OOXML 类型），直接套用会把所有正常表格拒掉；
//   2. 它读 req.file.path，而这里用 memoryStorage，根本没有 path。
//
// 这里做三件事：ZIP 容器魔数、必须是真正的工作簿（中央目录里有 xl/workbook.xml）、
// 以及解压规模上限。最后一条是重点：multer 只能限制压缩后的 5MB，而高压缩比 ZIP
// 解压后可以放大几个数量级，在单一 PM2 进程里把整实例拖垮。
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const MAX_UNCOMPRESSED_BYTES = 120 * 1024 * 1024;
const MAX_COMPRESSION_RATIO = 120;
const ZIP64_SENTINEL = 0xffffffff;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 20, parts: 25 },
  fileFilter: (_req, file, cb) => {
    const ext = require('path').extname(file.originalname || '').toLowerCase();
    if (ext !== '.xlsx'
      || !['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/octet-stream'].includes(file.mimetype)) {
      return cb(new Error('仅支持 XLSX 文件'));
    }
    cb(null, true);
  },
});

function hasZipMagic(buffer) {
  if (!buffer || buffer.length < 4) return false;
  // PK\x03\x04 普通条目；PK\x05\x06 空归档；PK\x07\x08 跨卷续段
  const signature = buffer.readUInt32LE(0);
  return signature === 0x04034b50 || signature === 0x06054b50 || signature === 0x08074b50;
}

/** 定位 End of Central Directory 记录。注释最长 65535 字节。 */
function findEndOfCentralDirectory(buffer) {
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

/**
 * 读取中央目录，返回 { entries, uncompressedBytes, names }。
 * 遇到 Zip64 标记或越界即返回 null —— 对 5MB 以内的表格来说 Zip64 属于异常，
 * 而 Zip64 恰好是伪造「解压后很小」的方式，宁可拒绝。
 */
function readCentralDirectory(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  if (eocd < 0) return null;
  const entries = buffer.readUInt16LE(eocd + 10);
  const directorySize = buffer.readUInt32LE(eocd + 12);
  const directoryOffset = buffer.readUInt32LE(eocd + 16);
  if (entries === 0xffff || directorySize === ZIP64_SENTINEL || directoryOffset === ZIP64_SENTINEL) return null;
  if (directoryOffset + directorySize > buffer.length) return null;
  if (entries === 0) return null;

  let cursor = directoryOffset;
  let uncompressedBytes = 0;
  const names = [];
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) return null;
    const uncompressed = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    if (uncompressed === ZIP64_SENTINEL) return null;
    names.push(buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8'));
    uncompressedBytes += uncompressed;
    cursor += 46 + nameLength + extraLength + commentLength;
    if (uncompressedBytes > MAX_UNCOMPRESSED_BYTES) return null;
  }
  return { entries, uncompressedBytes, names };
}

function reject(req, res, reason) {
  securityLog('XLSX_UPLOAD_REJECTED', {
    ip: req.ip, path: req.path, userId: req.user?.id, reason,
  });
  recordAudit('counselor_classes.import_rejected', req, { reason }, { outcome: 'denied' });
  return res.status(400).json({ success: false, message: '文件不是有效的 XLSX 工作簿' });
}

function validateXlsxUpload(req, res, next) {
  if (!req.file) return reject(req, res, 'missing_file');
  const buffer = req.file.buffer;
  if (!hasZipMagic(buffer)) return reject(req, res, 'not_a_zip_container');

  const directory = readCentralDirectory(buffer);
  if (!directory) return reject(req, res, 'unreadable_or_zip64_directory');
  if (directory.entries > MAX_ENTRIES) return reject(req, res, `too_many_entries:${directory.entries}`);
  if (directory.uncompressedBytes > MAX_UNCOMPRESSED_BYTES) {
    return reject(req, res, `uncompressed_too_large:${directory.uncompressedBytes}`);
  }
  const ratio = directory.uncompressedBytes / Math.max(1, buffer.length);
  if (ratio > MAX_COMPRESSION_RATIO) return reject(req, res, `compression_ratio:${Math.round(ratio)}`);
  // 真正的 xlsx 一定有 workbook.xml；这一条把「随便一个 zip」和「工作簿」区分开
  if (!directory.names.includes('xl/workbook.xml')) return reject(req, res, 'missing_workbook_part');

  return next();
}

module.exports = { upload, validateXlsxUpload, readCentralDirectory, hasZipMagic };
