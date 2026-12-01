const { securityLog } = require('./securityLog');
const { recordAudit } = require('../services/auditLogger');

// 评分标准（指标）的写权限归院级：校级只保留只读视图，用于查看全校通用标准。
// 读接口不设角色限制（范围由 metricsController 按 college_id 裁剪），
// 所以校级仍然看得到「通用指标」，只是改不了。
//
// 例外出口：通用指标（college_id IS NULL）按设计只有校级能改，而本系统
// init.sql 预置的标准指标全部是通用指标。写权限下放后这批标准会被冻结，
// 因此保留一个显式命名的环境开关作为回退出口——回退动作可搜索、可审计，
// 不需要改代码或直接动数据库：
//   METRICS_SCHOOL_ADMIN_WRITE=true  →  临时恢复校级写入
const ALLOWED_ROLES = ['college_admin'];

function requireMetricsWrite(req, res, next) {
  if (!req.user) {
    securityLog('AUTH_NO_USER', { ip: req.ip, path: req.path });
    return res.status(401).json({ success: false, message: '未登录' });
  }
  const allowed = ALLOWED_ROLES.includes(req.user.role)
    || (req.user.role === 'school_admin' && process.env.METRICS_SCHOOL_ADMIN_WRITE === 'true');
  if (!allowed) {
    securityLog('AUTH_ROLE_DENIED', {
      ip: req.ip, path: req.path,
      userId: req.user.id, role: req.user.role,
      required: ALLOWED_ROLES,
    });
    recordAudit('authz.denied', req, { path: req.path, required: ALLOWED_ROLES }, { outcome: 'denied' });
    return res.status(403).json({ success: false, message: '权限不足' });
  }
  next();
}

module.exports = { requireMetricsWrite, ALLOWED_ROLES };
