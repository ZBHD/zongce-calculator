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
const pool = require('./config/db');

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
const announcementsRouter = require('./routes/announcements');
const reportRouter = require('./routes/report');
const collegesRouter = require('./routes/colleges');
const counselorClassesRouter = require('./routes/counselorClasses');
const workflowRouter = require('./routes/workflow');
const metricsImportRouter = require('./routes/metricsImport');
const importHistoryRouter = require('./routes/importHistory');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { securityLog } = require('./middleware/securityLog');

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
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
app.use(express.json({ limit: '1mb' }));

// 全局 API 速率限制：每分钟 200 次
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 200,
  message: { success: false, message: '请求过于频繁，请稍后重试' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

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
    res.json({ status: 'ok', db: 'connected' });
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
app.use('/api/export', exportRouter);
app.use('/api/announcements', announcementsRouter);
app.use('/api/report', reportRouter);
app.use('/api/colleges', collegesRouter);
app.use('/api/counselor-classes', counselorClassesRouter);
app.use('/api/workflow', workflowRouter);
app.use('/api/metrics-import', metricsImportRouter);
app.use('/api/import-histories', importHistoryRouter);
// /uploads 附件服务：路径穿越防护 + 安全响应头
const uploadsDir = path.resolve(__dirname, '../uploads');
app.use('/uploads', (req, res, next) => {
  const requested = path.resolve(uploadsDir, req.path.replace(/^\//, ''));
  if (!requested.startsWith(uploadsDir)) {
    securityLog('PATH_TRAVERSAL', { ip: req.ip, path: req.path, ua: req.get('user-agent') });
    return res.status(403).json({ success: false, message: '禁止访问' });
  }
  next();
}, express.static(uploadsDir, {
  setHeaders: (res) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Content-Disposition', 'attachment');
  },
}));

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

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
