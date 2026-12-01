const mysql = require('mysql2/promise');
require('dotenv').config();

if (!process.env.DB_PASSWORD && process.env.NODE_ENV === 'production') {
  throw new Error('环境变量 DB_PASSWORD 未配置，服务器拒绝启动');
}

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'zongce_db',
  charset: 'utf8mb4',
  waitForConnections: true,
  // 连接池大小。原先固定 10，是整套系统最直接的吞吐瓶颈：Node 是 I/O 密集型、
  // 2 核远未跑满，但同一时刻只允许 10 个数据库操作，单请求又要 1-5 次查询，
  // QPS 因此被压在 50-100。提到 30 后吞吐约 3 倍，且不增加固定内存开销
  // （连接按需建立）。可用 DB_POOL_LIMIT 覆盖。
  connectionLimit: Number(process.env.DB_POOL_LIMIT) || 30,
  // 排队上限。queueLimit: 0 表示无限排队 —— 一旦真的排上长队，请求会一直挂着，
  // 而前端 20 秒后才超时，用户在这 20 秒里只能盯着「提交中…」。设成 50 之后，
  // 超过就直接返回错误，让用户更快得到明确反馈（而不是干等）。
  queueLimit: Number(process.env.DB_QUEUE_LIMIT) || 50,
  // 建连超时：数据库若因内存压力变慢，能更快失败而不是拖住整个请求
  connectTimeout: 10000,
});

module.exports = pool;
