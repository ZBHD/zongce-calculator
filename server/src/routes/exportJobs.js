'use strict';

/**
 * 异步导出任务的接口：建任务 / 查进度 / 下载 / 列历史 / 取消。
 *
 * 挂在 /api/export/jobs 下，与既有的同步导出接口（/api/export/materials 等）并存：
 * 同步接口保留给小文件（排名 xlsx 几十 KB，毫秒级返回，改成异步反而多两次往返），
 * 大包的 ZIP 走这里。
 *
 * 权限沿用与同步导出**完全相同**的口径 —— 作用域在 create 时按角色解析并写进
 * params，下载时只校验「这个任务是不是你自己的」，不再重新解析作用域，
 * 避免两处判定漂移出越权。
 */

const express = require('express');
const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { exportLimiter } = require('../middleware/exportLimit');
const { recordAudit } = require('../services/auditLogger');
const jobs = require('../services/exportJobs');

const router = express.Router();
router.use(requireAuth);

const ZIP_ROLES = ['school_admin', 'college_admin', 'counselor', 'class_committee'];

/** 数字化并校验路径参数。 */
function parseId(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const KINDS = {
  materials: {
    label: (ctx) => `${ctx.className || '全部班级'}_佐证材料.zip`,
    scope: (ctx) => ctx.className ? `class:${ctx.collegeId ?? '-'}:${ctx.className}` : `college:${ctx.collegeId ?? '-'}`,
  },
  'college-package': {
    label: (ctx) => `${ctx.collegeName}_综测材料包.zip`,
    scope: (ctx) => `college:${ctx.collegeId}`,
  },
  'counselor-package': {
    label: (ctx) => `${ctx.userName}_班级材料包.zip`,
    scope: (ctx) => `counselor:${ctx.userId}`,
  },
  'college-class-package': {
    label: (ctx) => `${ctx.className}_材料包.zip`,
    scope: (ctx) => `class:${ctx.collegeId ?? '-'}:${ctx.className}`,
  },
  'counselor-class-package': {
    label: (ctx) => `${ctx.className}_材料包.zip`,
    scope: (ctx) => `counselor:${ctx.userId}:${ctx.className}`,
  },
};

/**
 * POST /api/export/jobs
 * body: { kind, semester_id, class_name?, college_id? }
 *
 * 只建任务、立即返回。真正的打包在后台跑，前端拿 job_id 轮询。
 */
router.post('/jobs', exportLimiter, requireRole(...ZIP_ROLES), async (req, res) => {
  try {
    const { kind, semester_id: semesterId, class_name: className, college_id: collegeId } = req.body || {};
    const spec = KINDS[kind];
    if (!spec) return res.status(400).json({ success: false, message: '不支持的导出类型' });

    const semId = parseId(semesterId);
    if (semId === null) return res.status(400).json({ success: false, message: '缺少有效的学期' });
    const [[semester]] = await pool.query('SELECT id, name FROM semesters WHERE id=?', [semId]);
    if (!semester) return res.status(404).json({ success: false, message: '学期不存在' });

    const role = req.user.role;
    // 从库里重查调用者，防止拿旧 token 里过期的班级/学院
    const [[caller]] = await pool.query(
      'SELECT id, name, role, college_id, class_name FROM users WHERE id=?', [req.user.id]
    );
    if (!caller) return res.status(401).json({ success: false, message: '账号不存在' });

    const ctx = {
      userId: caller.id,
      userName: caller.name,
      collegeId: caller.college_id,
      className: caller.class_name,
    };
    let params = {};
    let scopeKey;

    if (kind === 'materials') {
      // 班委只能导自己的班；院级/校级可按 ?class_name 或 ?college_id 收窄
      if (role === 'class_committee') {
        if (!caller.class_name) return res.status(403).json({ success: false, message: '账号未绑定班级' });
        ctx.className = caller.class_name;
      } else if (role === 'counselor') {
        if (!className) return res.status(400).json({ success: false, message: '请选择要导出的班级' });
        const [[cc]] = await pool.query(
          `SELECT id FROM counselor_classes
           WHERE counselor_id=? AND class_name=? AND (college_id=? OR college_id IS NULL)`,
          [caller.id, className, caller.college_id]
        );
        if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });
        ctx.className = className;
      } else if (role === 'college_admin') {
        if (className) {
          const [[check]] = await pool.query(
            'SELECT id FROM users WHERE class_name=? AND college_id=? LIMIT 1',
            [className, caller.college_id]
          );
          if (!check) return res.status(403).json({ success: false, message: '该班级不属于本学院' });
          ctx.className = className;
        } else {
          ctx.className = '';   // 全院
        }
      } else {
        // school_admin
        ctx.className = className || '';
        if (!className && collegeId) ctx.collegeId = parseId(collegeId);
      }
      params = { semesterId: semId, className: ctx.className || null, collegeId: ctx.collegeId ?? null };
    } else if (kind === 'college-package') {
      if (!['college_admin', 'school_admin'].includes(role)) {
        return res.status(403).json({ success: false, message: '权限不足' });
      }
      const requested = collegeId == null || collegeId === '' ? null : parseId(collegeId);
      let colId = caller.college_id;
      if (role === 'college_admin') {
        // 院级只能导本院，传了别的学院一律拒绝
        if (requested !== null && Number(requested) !== Number(caller.college_id)) {
          return res.status(403).json({ success: false, message: '无权导出该学院' });
        }
        if (caller.college_id == null) return res.status(403).json({ success: false, message: '账号未绑定学院' });
        colId = caller.college_id;
      } else if (requested !== null) {
        colId = requested;
      }
      if (colId == null) return res.status(400).json({ success: false, message: '缺少学院' });
      const [[college]] = await pool.query('SELECT name FROM colleges WHERE id=?', [colId]);
      if (!college) return res.status(404).json({ success: false, message: '学院不存在' });
      const [classRows] = await pool.query(
        `SELECT DISTINCT class_name FROM users
         WHERE college_id=? AND class_name IS NOT NULL AND class_name!=''
           AND class_name NOT IN (SELECT name FROM colleges) ORDER BY class_name`,
        [colId]
      );
      ctx.collegeId = colId;
      ctx.collegeName = college.name;
      params = {
        semesterId: semId, collegeId: colId, collegeName: college.name,
        classes: classRows.map(r => r.class_name),
      };
    } else if (kind === 'counselor-package') {
      if (role !== 'counselor') return res.status(403).json({ success: false, message: '权限不足' });
      const [ccRows] = await pool.query(
        'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [caller.id]
      );
      if (!ccRows.length) return res.status(400).json({ success: false, message: '暂无管辖班级' });
      const scopePairs = ccRows
        .map(() => '(u.class_name=? AND ((u.college_id=?) OR (u.college_id IS NULL AND ? IS NULL)))')
        .join(' OR ');
      const scopeParams = ccRows.flatMap(r => [r.class_name, r.college_id, r.college_id]);
      params = {
        semesterId: semId, classes: ccRows, scopePairs, scopeParams,
        counselorCollegeId: caller.college_id ?? null,
      };
    } else if (kind === 'college-class-package' || kind === 'counselor-class-package') {
      if (!className) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
      if (kind === 'college-class-package') {
        if (role !== 'college_admin') return res.status(403).json({ success: false, message: '权限不足' });
        if (caller.college_id == null) return res.status(403).json({ success: false, message: '账号未绑定学院' });
        const [[check]] = await pool.query(
          'SELECT id FROM users WHERE class_name=? AND college_id=? LIMIT 1',
          [className, caller.college_id]
        );
        if (!check) return res.status(403).json({ success: false, message: '该班级不属于本学院' });
        ctx.className = className;
        params = { semesterId: semId, className, collegeId: caller.college_id };
      } else {
        if (role !== 'counselor') return res.status(403).json({ success: false, message: '权限不足' });
        const [[cc]] = await pool.query(
          `SELECT id, college_id FROM counselor_classes
           WHERE counselor_id=? AND class_name=? AND (college_id=? OR college_id IS NULL)`,
          [caller.id, className, caller.college_id]
        );
        if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });
        ctx.className = className;
        params = { semesterId: semId, className, collegeId: cc.college_id ?? caller.college_id ?? null };
      }
    }

    const label = spec.label(ctx);
    scopeKey = spec.scope(ctx);

    const created = await jobs.createJob({
      userId: caller.id,
      collegeId: ctx.collegeId ?? null,
      kind,
      label,
      scopeKey,
      params,
    });
    if (!created.ok) {
      return res.status(429).json({ success: false, message: created.message || '已有导出任务在进行中' });
    }

    await recordAudit('export.job_created', req, {
      kind, label, scope_key: scopeKey, semester_id: semId,
    }, { targetType: 'export_job', targetId: created.job.id });

    res.status(201).json({ success: true, data: jobs.publicJob(created.job) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/** GET /api/export/jobs — 我的导出历史 */
router.get('/jobs', async (req, res) => {
  try {
    const rows = await jobs.listJobs(req.user.id);
    res.json({ success: true, data: rows.map(jobs.publicJob) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/** GET /api/export/jobs/:id — 轮询进度 */
router.get('/jobs/:id', async (req, res) => {
  try {
    const job = await jobs.getJob(req.params.id);
    if (!job) return res.status(404).json({ success: false, message: '任务不存在' });
    if (!await jobs.canAccessJob(job, req.user)) {
      return res.status(403).json({ success: false, message: '无权查看该任务' });
    }
    res.json({ success: true, data: jobs.publicJob(job) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

/**
 * GET /api/export/jobs/:id/download — 取产物。
 *
 * 走这个接口的是浏览器原生下载（<a download>），不经过 axios，因此不受
 * 前端 20 秒全局超时约束 —— 这正是整件事的解法。
 */
router.get('/jobs/:id/download', async (req, res) => {
  try {
    const job = await jobs.getJob(req.params.id);
    if (!job) return res.status(404).json({ success: false, message: '任务不存在' });
    if (!await jobs.canAccessJob(job, req.user)) {
      return res.status(403).json({ success: false, message: '无权下载该任务' });
    }
    if (job.status !== 'done') {
      return res.status(409).json({ success: false, message: `任务尚未完成（当前状态：${job.status}）` });
    }
    if (!job.file_path) {
      return res.status(410).json({ success: false, message: '导出文件已过期，请重新导出' });
    }
    // 只允许读 EXPORT_DIR 内的文件：file_path 来自库，按不可信值处理
    const target = path.resolve(job.file_path);
    if (!target.startsWith(path.resolve(jobs.EXPORT_DIR) + path.sep)) {
      return res.status(500).json({ success: false, message: '导出路径非法' });
    }
    if (!fs.existsSync(target)) {
      return res.status(410).json({ success: false, message: '导出文件已过期，请重新导出' });
    }
    const stat = fs.statSync(target);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(job.label)}`);

    await recordAudit('export.file_downloaded', req, {
      kind: job.kind, label: job.label, size: stat.size,
    }, { targetType: 'export_job', targetId: job.id });

    const stream = fs.createReadStream(target);
    stream.on('error', () => { if (!res.headersSent) res.status(500).end(); else res.end(); });
    stream.pipe(res);
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
});

/** DELETE /api/export/jobs/:id — 取消排队中/运行中的任务，或删除自己的产物 */
router.delete('/jobs/:id', async (req, res) => {
  try {
    const job = await jobs.getJob(req.params.id);
    if (!job) return res.status(404).json({ success: false, message: '任务不存在' });
    if (!await jobs.canAccessJob(job, req.user)) {
      return res.status(403).json({ success: false, message: '无权操作该任务' });
    }
    if (job.status === 'running') {
      return res.status(409).json({ success: false, message: '任务正在打包，无法取消，请稍候' });
    }
    if (job.status === 'queued') {
      const [r] = await pool.query(
        `UPDATE export_jobs SET status='canceled', error='已取消', finished_at=NOW()
         WHERE id=? AND status='queued'`, [job.id]
      );
      if (!r.affectedRows) return res.status(409).json({ success: false, message: '任务状态已变化' });
      await recordAudit('export.job_canceled', req, { kind: job.kind, label: job.label },
        { targetType: 'export_job', targetId: job.id });
      return res.json({ success: true, message: '已取消' });
    }
    // 终态：删产物、删记录
    if (job.file_path) {
      try {
        const target = path.resolve(job.file_path);
        if (target.startsWith(path.resolve(jobs.EXPORT_DIR) + path.sep) && fs.existsSync(target)) {
          fs.unlinkSync(target);
        }
      } catch { /* 删不掉也不阻断记录清理 */ }
    }
    await pool.query('DELETE FROM export_jobs WHERE id=?', [job.id]);
    res.json({ success: true, message: '已删除' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

module.exports = router;
