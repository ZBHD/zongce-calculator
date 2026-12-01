const upload = require('../middleware/upload');
const pool = require('../config/db');
const fs = require('fs');
const path = require('path');
const { recordAudit } = require('../services/auditLogger');
const { createImagePreview } = require('../services/imagePreview');

const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');

// POST /api/upload - 上传附件
async function uploadFile(req, res) {
  if (!req.file) return res.status(400).json({ success: false, message: '未收到文件' });
  let metricId = null;
  let preview = null;
  try {
    // 申报页面显式绑定指标；申诉等通用附件可不绑定。
    const rawMetricId = req.body?.metric_id;
    if (rawMetricId !== undefined && rawMetricId !== null && rawMetricId !== '') {
      metricId = Number(rawMetricId);
      if (!Number.isInteger(metricId) || metricId <= 0) {
        fs.unlink(req.file.path, () => {});
        return res.status(400).json({ success: false, message: '指标归属无效' });
      }
      const [metrics] = await pool.query(
        `SELECT m.id FROM metrics m JOIN users u ON u.id=?
         WHERE m.id=? AND m.is_active=1 AND (m.college_id IS NULL OR m.college_id=u.college_id)`,
        [req.user.id, metricId]
      );
      if (!metrics.length) {
        fs.unlink(req.file.path, () => {});
        return res.status(400).json({ success: false, message: '指标不存在或已停用' });
      }
    }
    // 原图落盘后立刻生成一份预览图（长边 1600 的 JPEG）。原图保持不变，导出与
    // 归档仍取原图；审核端预览走预览图，避免 6MB 原图在大带宽瓶颈下等十几秒。
    // 生成失败（格式不支持/解码失败）返回 null，不影响上传本身。
    preview = await createImagePreview({
      uploadsDir: UPLOADS_DIR,
      filename: req.file.filename,
      mimeType: req.file.mimetype,
    });

    await pool.query(
      `INSERT INTO file_uploads (filename, preview_filename, original_name, mime_type, size_bytes, user_id, metric_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.file.filename, preview ? preview.filename : null, req.file.originalname,
        req.file.mimetype || null, req.file.size || 0, req.user.id, metricId]
    );
    const url = `/uploads/${req.file.filename}`;
    await recordAudit('attachment.uploaded', req, {
      original_name: req.file.originalname, mime_type: req.file.mimetype,
      size_bytes: req.file.size,
      preview_size_bytes: preview ? preview.sizeBytes : null,
      metric_id: metricId,
    }, { targetType: 'file_upload', targetId: req.file.filename });
    res.json({
      success: true,
      url,
      originalName: req.file.originalname,
      previewUrl: preview ? `/uploads/${preview.filename}` : null,
    });
  } catch (err) {
    fs.unlink(req.file.path, () => {});
    if (preview && preview.filename) {
      fs.unlink(path.join(UPLOADS_DIR, preview.filename), () => {});
    }
    await recordAudit('attachment.failed', req, {
      original_name: req.file.originalname,
      metric_id: metricId,
    }, {
      outcome: 'failure',
      failureReason: err.message,
      targetType: 'file_upload',
    }).catch(() => {});
    res.status(500).json({ success: false, message: '文件记录失败' });
  }
}

module.exports = { upload, uploadFile };
