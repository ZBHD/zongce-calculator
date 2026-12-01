'use strict';

/**
 * 异步导出任务的创建、执行与清理。
 *
 * 背景（真实故障）：班委点「导出佐证材料」，浏览器报
 *   timeout of 20000ms exceeded
 * 前端 axios 全局超时是 20 秒（client/src/main.js），而一个班的佐证包实测
 * 136MB、296 个附件；服务器打包只要 8.7 秒，**瓶颈是出口带宽（约 0.43MB/s），
 * 传完要 6 分钟**。20 秒必然超时。就算调大超时，用户点完也没有任何反馈，
 * 无法判断是在跑还是卡死。
 *
 * 所以改成三段式：POST 建任务（立即返回）→ GET 轮询进度 → GET 下载。
 * 下载走浏览器原生 <a download>，不经过 axios，不受超时约束。
 *
 * 并发：同一 scope_key 同时只跑一个任务。scope_key 按「班级」粒度分组
 * （辅导员包按辅导员、学院包按学院）。两个任务抢同一条出口带宽只会互相拖慢，
 * 结果是谁都传不完，还会把整个站点的页面加载一起拖下水。
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const archiver = require('archiver');
const pool = require('../config/db');
const { safeMetadata } = require('./auditLogger');

// 产物落在一个独立目录，不要混进 uploads —— uploads 会被静态路由暴露，
// 而导出包含全班所有人的佐证材料与成绩，绝不能被猜到 URL 就能下载。
const EXPORT_DIR = path.join(__dirname, '../../exports');

// 产物保留 6 小时。导出包里是全班学生的成绩与佐证材料，属于敏感数据，
// 留在磁盘上的时间越短越好；而用户拿到通知后基本会立刻下载。
const RETENTION_HOURS = 6;

// 清理循环间隔：留短一点，避免过期文件在盘上多躺太久。
const CLEANUP_INTERVAL_MS = 15 * 60 * 1000;

// 同一 scope 的任务排队上限。一个人反复点会堆出一串任务，每个都要跑一遍
// 打包、产出一份 100MB+ 的文件。超过就拒绝，提示他等前面的跑完。
const MAX_QUEUED_PER_SCOPE = 3;

const STATUS = {
  QUEUED: 'queued',
  RUNNING: 'running',
  DONE: 'done',
  FAILED: 'failed',
  CANCELED: 'canceled',
};

function ensureExportDir() {
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
}

/** 随机文件名：URL 里只有 job id（UUID），再加一层随机串防止遍历猜测。 */
function newJobId() {
  return crypto.randomUUID();
}

function artifactPathFor(jobId) {
  return path.join(EXPORT_DIR, `${jobId}.zip`);
}

// ── 任务创建 ────────────────────────────────────────────────────────────────

/**
 * 建一个导出任务。立即返回，不执行打包。
 *
 * @param {object} opts
 * @param {number} opts.userId
 * @param {number|null} opts.collegeId
 * @param {string} opts.kind    任务类型（materials / college-package / …）
 * @param {string} opts.label   展示用名称，如「2025级网络工程1班_佐证材料.zip」
 * @param {string} opts.scopeKey 并发分组键
 * @param {object} opts.params  执行时需要的参数（semesterId / className / collegeId …）
 * @returns {Promise<{ok: boolean, reason?: string, job?: object}>}
 */
async function createJob({ userId, collegeId, kind, label, scopeKey, params }) {
  // 同一 scope 同时只跑一个：排队超过上限就没必要再收，直接告诉用户等前面的。
  const [[{ active }]] = await pool.query(
    `SELECT COUNT(*) AS active FROM export_jobs
     WHERE scope_key = ? AND status IN ('queued','running')`,
    [scopeKey]
  );
  if (active >= MAX_QUEUED_PER_SCOPE) {
    return {
      ok: false,
      reason: 'too_many_pending',
      message: '该项目已有导出任务在进行中，请等它完成后再试',
    };
  }

  const id = newJobId();
  await pool.query(
    `INSERT INTO export_jobs (id, user_id, college_id, kind, label, params, scope_key, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'queued')`,
    [id, userId, collegeId ?? null, kind, label, safeMetadata(params) || JSON.stringify(params), scopeKey]
  );

  const job = await getJob(id);
  // 入队即尝试调度：不依赖轮询来"唤醒"队列，否则用户不刷新页面任务就永远不动。
  setImmediate(() => { void pump(); });
  return { ok: true, job };
}

async function getJob(id) {
  const [[row]] = await pool.query('SELECT * FROM export_jobs WHERE id = ?', [id]);
  return row || null;
}

async function listJobs(userId, limit = 20) {
  const [rows] = await pool.query(
    `SELECT id, kind, label, status, progress, processed, total,
            file_size, error, created_at, started_at, finished_at, expires_at
     FROM export_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`,
    [userId, Math.min(Number(limit) || 20, 100)]
  );
  return rows;
}

/** 学生/班委只能看自己的任务；管理端按学院可见（用于排查）。 */
async function canAccessJob(job, user) {
  if (!job || !user) return false;
  if (String(job.user_id) === String(user.id)) return true;
  if (user.role === 'super_admin') return true;
  if (user.role === 'college_admin') {
    return job.college_id != null && user.college_id != null
      && String(job.college_id) === String(user.college_id);
  }
  return false;
}

function publicJob(job) {
  if (!job) return null;
  let params = null;
  try {
    params = typeof job.params === 'string' ? JSON.parse(job.params) : (job.params || null);
  } catch { params = null; }
  return {
    id: job.id,
    kind: job.kind,
    label: job.label,
    // 带上原始参数，失败时前端才能「重试」——否则用户只能从头再选一次班级。
    params,
    status: job.status,
    progress: Number(job.progress) || 0,
    processed: Number(job.processed) || 0,
    total: Number(job.total) || 0,
    file_size: job.file_size == null ? null : Number(job.file_size),
    error: job.error || null,
    created_at: job.created_at,
    started_at: job.started_at,
    finished_at: job.finished_at,
    expires_at: job.expires_at,
  };
}

// ── 队列调度 ────────────────────────────────────────────────────────────────

// 正在执行的任务 id 集合。用它保证同一 scope 只有一个在跑，同时避免
// 一次 pump 重复捞起同一个任务（轮询很密集，几秒一次）。
const inFlight = new Set();
let pumping = false;

/**
 * 取出可执行的任务并串行跑。
 *
 * 只挑「scope 上当前没有 running 任务」的 queued 任务，按创建时间先到先得。
 * 一次只启动一个，跑完再 pump —— 出口带宽是唯一的稀缺资源，并行只会互相拖慢。
 */
async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const [rows] = await pool.query(
        `SELECT j.* FROM export_jobs j
         WHERE j.status = 'queued'
           AND NOT EXISTS (
             SELECT 1 FROM export_jobs r
             WHERE r.scope_key = j.scope_key AND r.status = 'running'
           )
         ORDER BY j.created_at ASC
         LIMIT 1`
      );
      if (!rows.length) break;
      const job = rows[0];
      if (inFlight.has(job.id)) break;   // 理论上不会发生，防御性判断

      inFlight.add(job.id);
      // 不 await：让本次 pump 立刻回去找下一个可跑的任务（不同 scope 可以并行，
      // 同 scope 因为上面的 NOT EXISTS 自然被挡住）。
      void runJob(job).finally(() => {
        inFlight.delete(job.id);
        setImmediate(() => { void pump(); });
      });
      // 一次只放一个，避免瞬间拉起一堆 archiver 把内存和 IO 打满
      break;
    }
  } catch (error) {
    console.error('[exportJobs] 调度失败:', error.message);
  } finally {
    pumping = false;
  }
}

/**
 * 标记运行中的任务为失败。
 *
 * 进程被 kill（部署、OOM）时任务会永远停在 running，用户界面就一直转圈。
 * 启动时把它们收尾成失败，并给出可操作的说法。
 */
async function failStrandedJobs() {
  const [result] = await pool.query(
    `UPDATE export_jobs
     SET status='failed', error='服务重启导致任务中断，请重新导出',
         finished_at=NOW(), progress=0
     WHERE status='running'`
  );
  if (result.affectedRows) {
    console.log(`[exportJobs] 收尾 ${result.affectedRows} 个因重启中断的导出任务`);
  }
  return result.affectedRows || 0;
}

async function runJob(job) {
  const startedAt = Date.now();
  const artifact = artifactPathFor(job.id);
  let params = {};
  try {
    params = typeof job.params === 'string' ? JSON.parse(job.params) : (job.params || {});
  } catch { params = {}; }

  try {
    await pool.query(
      `UPDATE export_jobs SET status='running', started_at=NOW(), progress=1 WHERE id=? AND status='queued'`,
      [job.id]
    );

    ensureExportDir();
    const builder = BUILDERS[job.kind];
    if (!builder) throw new Error(`未知的导出类型：${job.kind}`);

    const { build, describe } = builder;
    const out = fs.createWriteStream(artifact);
    const archive = archiver('zip', { zlib: { level: 6 } });

    // 进度：按已写入的条目数汇报。总条目数在打包前算不出来（要先把所有附件
    // 列一遍），所以用"已知总数"（describe 先查一次）而不是流式估算。
    const total = await describe(params);

    let processed = 0;
    let lastFlush = 0;
    archive.on('entry', () => {
      processed += 1;
      const now = Date.now();
      // 每 2 秒最多写一次库：条目可能有几千个，逐条 UPDATE 会把 DB 打满。
      if (now - lastFlush < 2000) return;
      lastFlush = now;
      const pct = total ? Math.min(99, Math.max(1, Math.round((processed / total) * 100))) : 50;
      pool.query('UPDATE export_jobs SET processed=?, total=?, progress=? WHERE id=?',
        [processed, total, pct, job.id]).catch(() => {});
    });

    // 断线/磁盘满等错误必须让任务落到 failed，否则会一直挂在 running
    const fatal = new Promise((_, reject) => {
      archive.on('error', reject);
      out.on('error', reject);
    });

    archive.pipe(out);

    await Promise.race([
      (async () => {
        await build(archive, params);
        await archive.finalize();
        await new Promise((resolve, reject) => {
          out.on('close', resolve);
          out.on('error', reject);
        });
      })(),
      fatal,
    ]);

    const stat = fs.statSync(artifact);
    await pool.query(
      `UPDATE export_jobs
       SET status='done', progress=100, processed=?, total=?, file_path=?, file_size=?,
           finished_at=NOW(), expires_at=DATE_ADD(NOW(), INTERVAL ? HOUR)
       WHERE id=?`,
      [processed, total, artifact, stat.size, RETENTION_HOURS, job.id]
    );
    console.log(`[exportJobs] ${job.id} 完成 ${job.kind} ${(stat.size / 1048576).toFixed(1)}MB 用时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  } catch (error) {
    try { fs.existsSync(artifact) && fs.unlinkSync(artifact); } catch { /* 清理失败不掩盖原始错误 */ }
    await pool.query(
      `UPDATE export_jobs SET status='failed', error=?, finished_at=NOW(), progress=0 WHERE id=?`,
      [String(error.message || error).slice(0, 500), job.id]
    ).catch(() => {});
    console.error(`[exportJobs] ${job.id} 失败:`, error.message);
  }
}

// ── 打包实现 ────────────────────────────────────────────────────────────────
//
// 各类导出的 builder 在 exportBuilders.js 里，逻辑与 exportController 的同步版
// 逐字一致（产物结构「班级/学号_姓名/项目/附件」班委已在用，不能变）。
//
// 每个 builder 提供：
//   describe(params) -> 预计条目总数（用于进度百分比；算不出就返回 0）
//   build(archive, params) -> 往 archive 里塞内容
const BUILDERS = require('./exportBuilders');

// ── 清理 ────────────────────────────────────────────────────────────────────

/**
 * 删除过期产物并标记任务过期。
 *
 * 只删文件、保留任务行：用户回头看「我导出过什么」时还需要这条历史，
 * 只是不能再下载。文件本身含全班成绩与佐证，必须真正删掉。
 */
async function purgeExpired() {
  const [rows] = await pool.query(
    `SELECT id, file_path FROM export_jobs
     WHERE status='done' AND expires_at IS NOT NULL AND expires_at < NOW()`
  );
  let removed = 0;
  for (const row of rows) {
    if (row.file_path) {
      try {
        const target = path.resolve(row.file_path);
        // 只删 EXPORT_DIR 内的文件，避免误删（file_path 是库里的值，需防御）
        if (target.startsWith(path.resolve(EXPORT_DIR) + path.sep) && fs.existsSync(target)) {
          fs.unlinkSync(target);
          removed += 1;
        }
      } catch { /* 单个删不掉不影响其余 */ }
    }
    await pool.query(
      `UPDATE export_jobs SET status='canceled', error='导出文件已过期（保留 6 小时）', file_path=NULL WHERE id=?`,
      [row.id]
    ).catch(() => {});
  }
  // 失败任务不占磁盘，但历史行攒多了也没意义，一并清理 30 天前的终态记录
  const [pruned] = await pool.query(
    `DELETE FROM export_jobs
     WHERE status IN ('done','failed','canceled')
       AND finished_at IS NOT NULL AND finished_at < DATE_SUB(NOW(), INTERVAL 30 DAY)`
  );
  return { filesRemoved: removed, rowsPruned: pruned.affectedRows || 0 };
}

let cleanupTimer = null;

function startExportJobLoop() {
  ensureExportDir();
  // 先收尾上次进程留下的 running，再开始调度排队中的任务
  void failStrandedJobs().then(() => pump());
  if (cleanupTimer) clearInterval(cleanupTimer);
  cleanupTimer = setInterval(() => {
    void purgeExpired().catch(e => console.error('[exportJobs] 清理失败:', e.message));
  }, CLEANUP_INTERVAL_MS);
  if (cleanupTimer.unref) cleanupTimer.unref();
}

function stopExportJobLoop() {
  if (cleanupTimer) { clearInterval(cleanupTimer); cleanupTimer = null; }
}

module.exports = {
  STATUS,
  EXPORT_DIR,
  RETENTION_HOURS,
  createJob,
  getJob,
  listJobs,
  canAccessJob,
  publicJob,
  artifactPathFor,
  pump,
  failStrandedJobs,
  purgeExpired,
  startExportJobLoop,
  stopExportJobLoop,
};
