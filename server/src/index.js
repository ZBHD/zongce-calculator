require('dotenv').config();

// 弱密钥检测
const WEAK_SECRETS = ['your_jwt_secret', 'CHANGE_ME_TO_A_RANDOM_64_CHAR_STRING', 'secret', 'jwt_secret', 'password', '123456', 'changeme'];
if (WEAK_SECRETS.includes(process.env.JWT_SECRET) || (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 32)) {
  if (process.env.NODE_ENV === 'production') {
    console.error('[FATAL] JWT_SECRET 强度不足，服务器拒绝启动');
    process.exit(1);
  } else {
    console.warn('[WARNING] JWT_SECRET 强度不足，生产环境必须更换');
  }
}

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const pool = require('./config/db');
const { originalNameForPreview } = require('./services/imagePreview');

const calculateRouter = require('./routes/calculate');
const authRouter = require('./routes/auth');
const usersRouter = require('./routes/users');
const metricsRouter = require('./routes/metrics');
const applicationsRouter = require('./routes/applications');
const appealsRouter = require('./routes/appeals');
const uploadRouter = require('./routes/upload');
const semestersRouter = require('./routes/semesters');
const draftsRouter = require('./routes/drafts');
const exportRouter = require('./routes/export');
const exportJobsRouter = require('./routes/exportJobs');
const announcementsRouter = require('./routes/announcements');
const reportRouter = require('./routes/report');
const collegesRouter = require('./routes/colleges');
const counselorClassesRouter = require('./routes/counselorClasses');
const workflowRouter = require('./routes/workflow');
const metricsImportRouter = require('./routes/metricsImport');
const importHistoryRouter = require('./routes/importHistory');
const auditEventsRouter = require('./routes/auditEvents');
const platformRouter = require('./routes/platform');
const path = require('path');
const { normalizeRequestId } = require('./middleware/requestId');

const app = express();
app.use((req, res, next) => {
  // Accept only interoperable trace identifiers. Arbitrary client values can
  // collide with or obscure audit trails, so invalid/missing values are
  // replaced with a server-generated UUID.
  req.requestId = normalizeRequestId(req.get('x-request-id'));
  res.set('X-Request-Id', req.requestId);
  res.once('finish', () => {
    if (res.statusCode >= 400) {
      recordAudit('http.request', req, {
        method: req.method, path: req.originalUrl?.slice(0, 300), status: res.statusCode,
      }, { outcome: res.statusCode >= 500 ? 'failure' : 'denied' });
    }
  });
  // 把请求上下文放进 AsyncLocalStorage，后续所有安全日志自动带上同一个
  // request_id，与 audit_events 可以按请求对应起来（详见 middleware/requestContext.js）。
  // res.once('finish') 的回调也在该上下文中，因此上面那条审计同样能被串起来。
  runWithRequestContext({
    requestId: req.requestId,
    ip: req.ip || null,
    path: (req.originalUrl || req.path || '').slice(0, 300),
  }, next);
});
// Controllers keep their existing error handling, but never expose raw
// database, filesystem, or dependency messages on production 5xx responses.
// The request id remains available in headers and audit logs for investigation.
app.use((req, res, next) => {
  const sendJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500 && body && body.success === false) {
      return sendJson({ ...body, message: '服务器暂时无法处理请求' });
    }
    return sendJson(body);
  };
  next();
});
// Nginx is the only trusted reverse proxy; this enables correct client-IP
// handling for rate limiting without trusting forwarded headers from the LAN.
app.set('trust proxy', 'loopback');
const PORT = process.env.PORT || 3000;

const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { securityLog } = require('./middleware/securityLog');
const { requireAuth } = require('./middleware/auth');
const { requireUploadAccess } = require('./middleware/uploadAccess');
const { recordAudit, getAuditHealth } = require('./services/auditLogger');
const { createHostBoundary } = require('./middleware/hostBoundary');
const { runWithRequestContext } = require('./middleware/requestContext');
const { startAuditRetentionLoop } = require('./services/auditRetention');
const { startExportJobLoop } = require('./services/exportJobs');

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(helmet({
  // HSTS is opt-in because the temporary IP endpoint is HTTP-only. Enable
  // ENABLE_HSTS=true only after a valid HTTPS certificate is in production.
  hsts: process.env.ENABLE_HSTS === 'true',
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      imgSrc: ["'self'", "data:", "blob:"],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      // The temporary deployment is HTTP-only; Helmet's default upgrade
      // directive would rewrite module URLs to HTTPS and blank the SPA.
      upgradeInsecureRequests: process.env.ENABLE_HSTS === 'true' ? [] : null,
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) cb(null, true);
    else cb(new Error('CORS 不允许此来源'));
  },
  credentials: true,
}));
// JSON 体上限收到 256kb：最大的正常请求是批量审核的 100 个 id（几 KB）。
// 原先 1mb 等于允许单个学生往 remark/extra_data 里塞近 1MB 文本，是存储滥用面。
// 附件走 multipart，不受此限制。
app.use(express.json({ limit: '256kb' }));

// 全局 API 速率限制：每分钟 200 次
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 200,
  message: { success: false, message: '请求过于频繁，请稍后重试' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

// Keep the platform control plane on its dedicated host. The public business
// host remains available for normal school workflows, while the admin host
// exposes only authentication, platform APIs and platform SPA routes.
function configuredHostname(value) {
  try {
    const raw = String(value || '').trim();
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password || url.port) return '';
    if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname)) return '';
    if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') return '';
    return url.hostname.toLowerCase();
  } catch (_) { return ''; }
}
const configuredBusinessHost = configuredHostname(process.env.BUSINESS_DOMAIN || '');
const configuredAdminHost = configuredHostname(process.env.PLATFORM_DOMAIN || '');
if (process.env.NODE_ENV === 'production' && (!configuredBusinessHost || !configuredAdminHost || configuredBusinessHost === configuredAdminHost)) {
  throw new Error('生产环境必须配置不同的 BUSINESS_DOMAIN 和 PLATFORM_DOMAIN');
}
app.use(createHostBoundary({
  businessHost: configuredBusinessHost,
  adminHost: configuredAdminHost,
}));

// 登录专用速率限制：15 分钟 100 次
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { success: false, message: '请求过于频繁，请15分钟后重试' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    // IP白名单绕过速率限制
    const whitelistIPs = (process.env.RATE_LIMIT_WHITELIST_IPS || '').split(',').map(s => s.trim()).filter(Boolean);
    const clientIP = req.ip || req.connection.remoteAddress;
    return whitelistIPs.includes(clientIP);
  },
});

// 健康检查
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    // 审计写入降级必须在这里可见：audit_events 写失败时业务照常返回成功，若只在
    // 本地文件留痕，管理界面与监控都看不到（此前正是这样静默丢了审计）。
    // 仍然返回 200：审计降级不该让负载均衡把节点摘掉，但必须显式暴露状态。
    const audit = getAuditHealth();
    res.json({
      status: audit.degraded ? 'degraded' : 'ok',
      db: 'connected',
      audit,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected', message: '数据库连接失败' });
  }
});

// 路由
app.use('/api/auth/login', loginLimiter);
app.use('/api/auth', authRouter);
app.use('/api/calculate', calculateRouter);
app.use('/api/users', usersRouter);
app.use('/api/metrics', metricsRouter);
app.use('/api/applications', applicationsRouter);
app.use('/api/appeals', appealsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/semesters', semestersRouter);
app.use('/api/drafts', draftsRouter);
// 异步导出任务**必须先挂**：exportRouter 里有 GET /materials/:semesterId 这类
// 以路径段做参数的同步路由，若先挂它，/api/export/jobs 会被当成 semesterId="jobs"
// 落进同步导出，权限与限流口径都不对。
app.use('/api/export', exportJobsRouter);
app.use('/api/export', exportRouter);
app.use('/api/announcements', announcementsRouter);
app.use('/api/report', reportRouter);
app.use('/api/colleges', collegesRouter);
app.use('/api/counselor-classes', counselorClassesRouter);
app.use('/api/workflow', workflowRouter);
app.use('/api/metrics-import', metricsImportRouter);
app.use('/api/import-histories', importHistoryRouter);
app.use('/api/audit-events', auditEventsRouter);
app.use('/api/platform', platformRouter);
// /uploads 附件服务：路径穿越防护 + 安全响应头
const uploadsDir = path.resolve(__dirname, '../uploads');
app.use('/uploads', requireAuth, requireUploadAccess, (req, res, next) => {
  // 先百分号解码再判定：req.path 保留编码形式时，`..%2f` 之类的写法能绕过原本
  // 基于 startsWith 的守卫。包含关系改用 path.relative 判断，避免「uploads-evil/」
  // 这种同前缀目录被判为位于 uploads 之内。
  let decoded = '';
  try { decoded = decodeURIComponent(req.path.replace(/^\//, '')); } catch (_) { decoded = ''; }
  const relative = path.relative(uploadsDir, path.resolve(uploadsDir, decoded));
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    securityLog('PATH_TRAVERSAL', { ip: req.ip, path: req.path, ua: req.get('user-agent') });
    return res.status(403).json({ success: false, message: '禁止访问' });
  }
  next();
}, (req, res, next) => {
  // 预览缺失时回退原图。前端预览统一请求 <原文件名>.prev.jpg，服务端在预览图
  // 不存在时改写到原文件：PDF/Word、生成失败、以及迁移前的历史图片都能正常显示，
  // 不会因为多了一个后缀而 404。
  let decoded = '';
  try { decoded = decodeURIComponent(req.path.replace(/^\//, '')); } catch (_) { return next(); }
  const original = originalNameForPreview(path.basename(decoded));
  if (!original) return next();
  if (fs.existsSync(path.join(uploadsDir, path.basename(decoded)))) return next();
  req.url = `/${encodeURIComponent(original)}`;
  next();
}, express.static(uploadsDir, {
  setHeaders: (res, filePath) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', 'attachment');
    // 文件名含时间戳与随机串，内容不可变。此前一律 no-store，导致每次翻看附件都
    // 重新走一遍下载；预览图因此允许浏览器长期缓存（private，不进共享缓存）。
    if (filePath.endsWith('.prev.jpg')) {
      res.set('Cache-Control', 'private, max-age=31536000, immutable');
    } else {
      res.set('Cache-Control', 'private, max-age=86400');
    }
  },
}));

// Production SPA mount at the domain root. Nginx proxies the root here so
// history-mode deep links resolve through one deterministic fallback.
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist, { index: 'index.html', fallthrough: true }));
app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));

// 全局错误处理
app.use((err, req, res, next) => {
  console.error('[Unhandled Error]', err);
  const statusCode = err.status || err.statusCode || 500;
  const isProduction = process.env.NODE_ENV === 'production';
  res.status(statusCode).json({
    success: false,
    message: isProduction ? '服务器内部错误' : err.message,
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err);
  if (process.env.NODE_ENV === 'production') process.exit(1);
});

// 只监听回环：nginx 就在本机把 80/443 转发到 127.0.0.1:$PORT。绑 0.0.0.0 会让该端口
// 直接可达，从而完全绕过 nginx 这一层（TLS、限流、安全响应头、Host 白名单全部失效）。
app.listen(PORT, '127.0.0.1', () => {
  console.log(`服务器运行在 http://127.0.0.1:${PORT}`);
  // 审计保留期此前只是一个「存在但没人读」的配置（与登录失败窗口同类问题）。
  // 这里让它真正生效：按 audit_retention_days 归档清理，并顺带清掉过期的注销令牌。
  startAuditRetentionLoop();
  // 导出任务循环：先把上次进程留下的 running 收尾成 failed（否则用户界面一直
  // 转圈），再继续跑排队中的任务，并按 6 小时保留期清理过期产物。
  startExportJobLoop();
});
