require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { ensurePool } = require('./config/dbManager');
const { requireAuth } = require('./middleware/auth');
const dbRouter = require('./middleware/dbRouter');

const app = express();
const PORT = process.env.PORT || 3001;

// 安全头
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

// CORS
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) cb(null, true);
    else cb(new Error('CORS 不允许此来源'));
  },
  credentials: true,
}));

app.use(express.json({ limit: '10mb' }));

// 速率限制
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 200,
  message: { success: false, message: '请求过于频繁' },
});
app.use('/api', apiLimiter);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: { success: false, message: '登录请求过于频繁，请稍后重试' },
});

// 健康检查（无需 dbRouter）
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'zongce-mvp' });
});

// 路由注册
const authRouter = require('./routes/auth');
const studentRouter = require('./routes/student');
const studentsRouter = require('./routes/students');
const usersRouter = require('./routes/users');
const metricsRouter = require('./routes/metrics');
const applicationsRouter = require('./routes/applications');
const appealsRouter = require('./routes/appeals');
const semestersRouter = require('./routes/semesters');
const announcementsRouter = require('./routes/announcements');
const calculateRouter = require('./routes/calculate');
const exportRouter = require('./routes/export');
const draftsRouter = require('./routes/drafts');
const uploadRouter = require('./routes/upload');

// 公开路由（无需 auth 和 dbRouter）
app.use('/api/auth', loginLimiter, authRouter);
app.use('/api/student', studentRouter); // login 无中间件，change-password 路由内自带 auth+dbRouter

// users 路由（MVP 精简，只有 classes）
const { listClasses } = require('./controllers/authController');
app.get('/api/users/classes', requireAuth, listClasses);

// MVP 空接口（完整版前端组件调用，MVP 不需要）
app.get('/api/colleges', requireAuth, (req, res) => res.json({ success: true, data: [] }));

// 需要 auth + dbRouter 的路由
app.use('/api/students', requireAuth, dbRouter, studentsRouter);
app.use('/api/users', requireAuth, dbRouter, usersRouter);
app.use('/api/metrics', requireAuth, dbRouter, metricsRouter);
app.use('/api/applications', requireAuth, dbRouter, applicationsRouter);
app.use('/api/appeals', requireAuth, dbRouter, appealsRouter);
app.use('/api/semesters', requireAuth, dbRouter, semestersRouter);
app.use('/api/announcements', requireAuth, dbRouter, announcementsRouter);
app.use('/api/calculate', requireAuth, dbRouter, calculateRouter);
app.use('/api/export', requireAuth, dbRouter, exportRouter);
app.use('/api/drafts', requireAuth, dbRouter, draftsRouter);
app.use('/api/upload', requireAuth, dbRouter, uploadRouter);

// 附件静态服务
const uploadsDir = path.resolve(__dirname, '../uploads');
app.use('/uploads', express.static(uploadsDir, {
  setHeaders: (res) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'no-store');
  },
}));

// 全局错误处理
app.use((err, req, res, next) => {
  console.error('[Error]', err.message);
  res.status(err.status || 500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' ? '服务器内部错误' : err.message,
  });
});

// 启动
async function start() {
  // 初始化预分配数据库池
  try {
    await ensurePool(3);
    console.log('[dbPool] 数据库池检查完成');
  } catch (e) {
    console.error('[dbPool] 初始化失败:', e.message);
  }

  app.listen(PORT, () => {
    console.log(`MVP 服务器运行在 http://localhost:${PORT}`);
  });
}

start();
