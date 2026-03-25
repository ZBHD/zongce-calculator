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
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// 健康检查
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected', message: err.message });
  }
});

// 路由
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
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
});
