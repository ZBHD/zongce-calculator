const express = require('express');
const router = express.Router();
const upload = require('../middleware/upload');
const { validateFileContent } = upload;
const { requireAuth, requireRole } = require('../middleware/auth');
const { parse, confirm } = require('../controllers/metricsImportController');
const { recordAudit } = require('../services/auditLogger');

function handleImportUploadError(err, req, res, next) {
  if (!err) return next();
  recordAudit('metrics_import.rejected', req, { reason: err.message }, { outcome: 'denied' });
  return res.status(400).json({ success: false, message: err.message || '导入文件无效' });
}

router.use(requireAuth);
// 指标导入（AI 识别 + 模板应用）服务于评分标准维护，随评分标准一起归院级。
router.use(requireRole('college_admin'));

// AI 指标识别已封存，前端入口标为「敬请期待」。但界面隐藏不等于授权——必须同步
// 关闭能力本身，否则接口仍可被直接调用（这也是本项目的既有原则）。
//
// 只关闭 /parse（AI 文档识别）。/confirm 同时服务于「应用模板」流程：模板在客户端
// 解析后调用它写库，与 AI 无关，关掉会把模板导入一起打挂。
// 用 423 Locked 而不是 503：这不是故障而是有意封存。index.js 会把 5xx 响应的
// message 统一替换成「服务器暂时无法处理请求」，用 5xx 会让运维和学生都以为是
// 服务异常；423 是 4xx，提示语能如实到达调用方。
function aiImportShelved(req, res, next) {
  if (process.env.AI_METRICS_IMPORT_ENABLED === 'true') return next();
  recordAudit('metrics_import.shelved', req, { path: req.path }, { outcome: 'denied' });
  return res.status(423).json({ success: false, message: 'AI 指标识别功能暂时封存，敬请期待' });
}

router.post('/parse', aiImportShelved, upload.single('document'), validateFileContent, parse);
router.post('/confirm', confirm);
router.use(handleImportUploadError);

module.exports = router;
