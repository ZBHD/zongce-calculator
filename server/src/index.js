require('dotenv').config();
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

const rateLimit = require('express-rate-limit');
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) cb(null, true);
    else cb(new Error('CORS 不允许此来源'));
  },
  credentials: true,
}));
app.use(express.json());

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { success: false, message: '请求过于频繁，请15分钟后重试' },
  standardHeaders: true,
  legacyHeaders: false,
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
// /uploads 需要登录后才能访问，防止未授权直接下载附件
const { requireAuth } = require('./middleware/auth');
app.use('/uploads', requireAuth, express.static(path.join(__dirname, '../uploads')));

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
