const fs = require('fs');
const { extractText } = require('../services/documentParser');
const { parseMetricsFromText } = require('../services/deepseekService');
const pool = require('../config/db');
const { createImportHistory } = require('../services/importHistoryService');
const { recordAudit } = require('../services/auditLogger');

const MAX_CATEGORIES = 200;
const MAX_METRICS = 2000;
const MAX_CATEGORY_NAME = 100;
const MAX_METRIC_NAME = 200;
const MAX_DESCRIPTION = 2000;
const MAX_SCORE_CONFIG_BYTES = 20000;
const SCORE_TYPES = new Set(['fixed', 'tiered', 'formula']);

class ImportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function boundedString(value, field, max, required = true) {
  if (value === undefined || value === null) {
    if (!required) return null;
    throw new ImportError(400, `${field} 不能为空`);
  }
  if (typeof value !== 'string') throw new ImportError(400, `${field} 必须是字符串`);
  const text = value.trim();
  if (required && !text) throw new ImportError(400, `${field} 不能为空`);
  if (text.length > max) throw new ImportError(400, `${field} 长度超过限制`);
  return text || null;
}

function integerValue(value, field, { min = 0, max = 1000000 } = {}) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ImportError(400, `${field} 必须是 ${min} 至 ${max} 的整数`);
  }
  return value;
}

function finiteNumber(value, field, { min = -10000, max = 10000, nullable = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (nullable) return null;
    throw new ImportError(400, `${field} 必须是数字`);
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ImportError(400, `${field} 数值无效`);
  }
  return value;
}

function booleanFlag(value, field, fallback = false) {
  if (value === undefined || value === null) return fallback ? 1 : 0;
  if (value === true || value === 1) return 1;
  if (value === false || value === 0) return 0;
  throw new ImportError(400, `${field} 必须是布尔值`);
}

function positiveOptionalId(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new ImportError(400, `${field} 必须是正整数`);
  }
  return value;
}

function normalizeCategories(categories) {
  if (!Array.isArray(categories) || categories.length > MAX_CATEGORIES) {
    throw new ImportError(400, `分类数量必须在 1 至 ${MAX_CATEGORIES} 条之间`);
  }
  // Metrics refer to categories by `category_name` only.  Allowing the same
  // name under different parents would make that reference ambiguous and the
  // confirm phase's nameToId map would silently attach metrics to whichever
  // duplicate happened to be processed last.
  const seenNames = new Set();
  return categories.map((raw, index) => {
    if (!isPlainObject(raw)) throw new ImportError(400, `第 ${index + 1} 个分类格式无效`);
    const name = boundedString(raw.name, `第 ${index + 1} 个分类名称`, MAX_CATEGORY_NAME);
    const level = integerValue(raw.level, `分类「${name}」层级`, { min: 1, max: 2 });
    const parentName = boundedString(raw.parent_name, `分类「${name}」父分类`, MAX_CATEGORY_NAME, false);
    if (level === 1 && parentName) {
      throw new ImportError(400, `一级分类「${name}」不能包含父分类`);
    }
    if (level === 2 && !parentName) {
      throw new ImportError(400, `二级分类「${name}」缺少父分类`);
    }
    if (seenNames.has(name)) throw new ImportError(400, `分类「${name}」重复，分类名称必须唯一`);
    seenNames.add(name);
    return {
      name,
      level,
      parent_name: parentName,
      sort_order: integerValue(raw.sort_order === undefined ? 0 : raw.sort_order, `分类「${name}」排序`, { max: 1000000 }),
    };
  });
}

function normalizeMetrics(metrics, categoryNames) {
  if (!Array.isArray(metrics) || metrics.length < 1 || metrics.length > MAX_METRICS) {
    throw new ImportError(400, `指标数量必须在 1 至 ${MAX_METRICS} 条之间`);
  }
  return metrics.map((raw, index) => {
    if (!isPlainObject(raw)) throw new ImportError(400, `第 ${index + 1} 个指标格式无效`);
    const categoryName = boundedString(raw.category_name, `第 ${index + 1} 个指标所属分类`, MAX_CATEGORY_NAME);
    if (!categoryNames.has(categoryName)) {
      throw new ImportError(400, `指标「${categoryName}」引用了未提供的分类`);
    }
    const name = boundedString(raw.name, `第 ${index + 1} 个指标名称`, MAX_METRIC_NAME);
    const description = boundedString(raw.description, `指标「${name}」说明`, MAX_DESCRIPTION, false) || '';
    const scoreType = raw.score_type === undefined ? 'fixed' : raw.score_type;
    if (typeof scoreType !== 'string' || !SCORE_TYPES.has(scoreType)) {
      throw new ImportError(400, `指标「${name}」评分类型无效`);
    }
    const scoreValue = finiteNumber(raw.score_value, `指标「${name}」分值`);
    const maxScore = finiteNumber(raw.max_score, `指标「${name}」上限`, { min: 0, max: 10000 });
    if (scoreType === 'fixed' && scoreValue === null) {
      throw new ImportError(400, `固定分值指标「${name}」缺少 score_value`);
    }
    if (scoreType === 'tiered' && raw.score_config !== undefined && raw.score_config !== null) {
      if (!isPlainObject(raw.score_config) && !Array.isArray(raw.score_config)) {
        throw new ImportError(400, `分档指标「${name}」的 score_config 格式无效`);
      }
      if (JSON.stringify(raw.score_config).length > MAX_SCORE_CONFIG_BYTES) {
        throw new ImportError(400, `指标「${name}」的 score_config 过大`);
      }
    } else if (raw.score_config !== undefined && raw.score_config !== null) {
      if (!isPlainObject(raw.score_config) && !Array.isArray(raw.score_config)) {
        throw new ImportError(400, `指标「${name}」的 score_config 格式无效`);
      }
      if (JSON.stringify(raw.score_config).length > MAX_SCORE_CONFIG_BYTES) {
        throw new ImportError(400, `指标「${name}」的 score_config 过大`);
      }
    }
    return {
      category_name: categoryName,
      name,
      description,
      score_type: scoreType,
      score_value: scoreValue === null ? 0 : scoreValue,
      max_score: maxScore === null ? (scoreValue === null ? 0 : Math.abs(scoreValue)) : maxScore,
      score_config: raw.score_config === undefined ? null : raw.score_config,
      is_deduction: booleanFlag(raw.is_deduction, `指标「${name}」is_deduction`),
      is_one_time: booleanFlag(raw.is_one_time, `指标「${name}」is_one_time`),
      requires_proof: booleanFlag(raw.requires_proof, `指标「${name}」requires_proof`),
      sort_order: integerValue(raw.sort_order === undefined ? 0 : raw.sort_order, `指标「${name}」排序`, { max: 1000000 }),
    };
  });
}

async function getCaller(db, userId) {
  const [[caller]] = await db.query(
    'SELECT id, role, college_id FROM users WHERE id=?',
    [userId]
  );
  if (!caller) throw new ImportError(401, '用户不存在或已失效');
  if (!['college_admin', 'school_admin'].includes(caller.role)) {
    throw new ImportError(403, '当前角色无权导入指标');
  }
  return caller;
}

async function resolveCollegeId(db, caller, requested) {
  const requestedId = positiveOptionalId(requested, 'college_id');
  if (caller.role === 'college_admin') {
    if (caller.college_id == null) throw new ImportError(403, '当前学院管理员未绑定学院');
    if (requestedId !== null && Number(requestedId) !== Number(caller.college_id)) {
      throw new ImportError(403, '学院管理员只能导入本学院指标');
    }
    return Number(caller.college_id);
  }
  if (requestedId === null) return null;
  const [[college]] = await db.query('SELECT id FROM colleges WHERE id=?', [requestedId]);
  if (!college) throw new ImportError(400, '指定学院不存在');
  return requestedId;
}

async function validateHistory(db, historyId, caller, collegeId) {
  if (historyId === null) return null;
  const [[history]] = await db.query(
    `SELECT id, user_id, college_id, status
     FROM import_histories WHERE id=? FOR UPDATE`,
    [historyId]
  );
  if (!history) throw new ImportError(404, '导入历史不存在');
  if (Number(history.user_id) !== Number(caller.id)) {
    throw new ImportError(403, '无权更新该导入历史');
  }
  if (history.status !== 'pending') {
    throw new ImportError(409, '该导入历史已处理');
  }
  const historyCollege = history.college_id == null ? null : Number(history.college_id);
  if (historyCollege !== collegeId) {
    throw new ImportError(403, '导入历史学院范围不匹配');
  }
  return history.id;
}

// 提供给调用方与**持久化**的错误文案。
// 500 类错误（数据库/依赖/文件系统异常）的原文只允许留在服务端日志里：它会被写进
// import_histories.error_message 并在导入历史界面上展示，等于把内部结构暴露在管理面。
// <500 的是 ImportError，属于有意给用户看的校验提示，原样保留。
function clientSafeMessage(error, fallback = '导入失败，请重试') {
  const status = Number(error?.status) || 500;
  if (status >= 500) return fallback;
  return String(error?.message || fallback).slice(0, 500);
}

function sendError(res, error, fallback = '导入失败，请重试') {
  const status = Number(error?.status) || 500;
  res.status(status).json({
    success: false,
    message: status >= 500 ? fallback : error.message,
  });
}

/**
 * POST /api/metrics-import/parse
 * 上传文档 → 提取文本 → AI 解析 → 返回预览数据。
 * 解析只是预览，不创建 pending 历史；确认时会在事务中创建明确的历史记录。
 */
async function parse(req, res) {
  console.log('[metricsImport] parse called, file:', req.file?.originalname);
  if (!req.file) return res.status(400).json({ success: false, message: '请上传文件' });

  const filePath = req.file.path;
  try {
    const text = await extractText(filePath, req.file.originalname);
    if (!text || text.trim().length < 50) {
      return res.status(422).json({ success: false, message: '未能从文档中识别出有效内容，请检查文档格式' });
    }
    const result = await parseMetricsFromText(text);
    if (!result || !Array.isArray(result.categories) || !Array.isArray(result.metrics)
      || result.metrics.length === 0) {
      return res.status(422).json({ success: false, message: '未能从文档中识别出有效指标，请检查文档格式' });
    }
    // 在返回预览前执行同一套结构校验，避免把恶意/异常 AI 输出带入确认接口。
    const categories = normalizeCategories(result.categories);
    const metrics = normalizeMetrics(result.metrics, new Set(categories.map(category => category.name)));
    await recordAudit('metrics_import.parsed', req, {
      filename: req.file.originalname, categories: categories.length, metrics: metrics.length,
    }, { targetType: 'metrics_import' });
    return res.json({
      success: true,
      data: {
        categories,
        metrics,
        history_id: null,
      },
    });
  } catch (error) {
    console.error('[metricsImport] parse error:', error.message);
    if (error.message && error.message.includes('DEEPSEEK_API_KEY')) {
      return res.status(502).json({ success: false, message: 'AI 解析服务未配置，请联系管理员' });
    }
    if (error.status >= 500 || ['ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(error.code)) {
      return res.status(502).json({ success: false, message: 'AI 解析服务暂时不可用，请稍后重试' });
    }
    sendError(res, error, '解析失败');
  } finally {
    fs.unlink(filePath, () => {});
  }
}

/**
 * POST /api/metrics-import/confirm
 * 接收前端确认的数据，批量写入 metric_categories 和 metrics。
 */
async function confirm(req, res) {
  const body = isPlainObject(req.body) ? req.body : {};
  const { categories, metrics } = body;
  let historyId;
  try {
    historyId = positiveOptionalId(body.history_id, 'history_id');
  } catch (error) {
    return sendError(res, error);
  }

  let normalizedCategories;
  let normalizedMetrics;
  try {
    normalizedCategories = normalizeCategories(categories);
    normalizedMetrics = normalizeMetrics(
      metrics,
      new Set(normalizedCategories.map(category => category.name))
    );
    const levelOneNames = new Set(normalizedCategories.filter(category => category.level === 1).map(category => category.name));
    for (const category of normalizedCategories) {
      if (category.level === 2 && !levelOneNames.has(category.parent_name)) {
        throw new ImportError(400, `分类「${category.name}」的父分类不存在`);
      }
    }
  } catch (error) {
    return sendError(res, error);
  }

  let conn;
  let caller;
  let resolvedCollegeId;
  let existingHistoryId = null;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    caller = await getCaller(conn, req.user?.id);
    resolvedCollegeId = await resolveCollegeId(conn, caller, body.college_id);
    existingHistoryId = await validateHistory(conn, historyId, caller, resolvedCollegeId);

    // 没有显式 history_id 时，在本事务内创建一条只属于本次确认的记录，避免“取最新 pending”竞态。
    if (existingHistoryId === null) {
      const [historyResult] = await conn.query(
        `INSERT INTO import_histories
          (user_id, college_id, categories_count, metrics_count, status, metadata)
         VALUES (?, ?, ?, ?, 'pending', ?)` ,
        [caller.id, resolvedCollegeId, normalizedCategories.length, normalizedMetrics.length,
          JSON.stringify({ source: 'metrics-import-confirm' })]
      );
      existingHistoryId = historyResult.insertId;
    }

    // 按 level 排序，先插一级再插二级。
    const sorted = [...normalizedCategories].sort((a, b) => a.level - b.level);
    const nameToId = {};
    for (const category of sorted) {
      const parentId = category.parent_name ? nameToId[category.parent_name] : null;
      const [existing] = await conn.query(
        'SELECT id FROM metric_categories WHERE name=? AND (parent_id <=> ?)',
        [category.name, parentId]
      );
      if (existing.length) {
        nameToId[category.name] = existing[0].id;
      } else {
        const [result] = await conn.query(
          `INSERT INTO metric_categories (parent_id, name, level, sort_order)
           VALUES (?, ?, ?, ?)`,
          [parentId, category.name, category.level, category.sort_order]
        );
        nameToId[category.name] = result.insertId;
      }
    }

    let metricsCreated = 0;
    const createdMetricIds = [];
    for (const metric of normalizedMetrics) {
      const categoryId = nameToId[metric.category_name];
      if (!categoryId) throw new ImportError(400, `指标「${metric.name}」所属分类无效`);
      const [metricResult] = await conn.query(
        `INSERT INTO metrics
          (college_id, category_id, name, description, score_type, score_value,
           score_config, max_score, is_deduction, is_one_time, requires_proof,
           sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [resolvedCollegeId, categoryId, metric.name, metric.description, metric.score_type,
          metric.score_value, metric.score_config === null ? null : JSON.stringify(metric.score_config),
          metric.max_score, metric.is_deduction, metric.is_one_time,
          metric.requires_proof, metric.sort_order]
      );
      createdMetricIds.push(metricResult.insertId);
      metricsCreated += 1;
    }

    await conn.query(
      `UPDATE import_histories
       SET status='completed', success_metrics=?, failed_metrics=0,
           metadata=?, updated_at=CURRENT_TIMESTAMP
       WHERE id=? AND user_id=? AND status='pending'`,
      [metricsCreated, JSON.stringify({ source: 'metrics-import-confirm', created_metric_ids: createdMetricIds }), existingHistoryId, caller.id]
    );
    await conn.commit();
    await recordAudit('metrics_import.confirmed', req, {
      categories_created: Object.keys(nameToId).length, metrics_created: metricsCreated,
      college_id: resolvedCollegeId, history_id: existingHistoryId,
    }, { targetType: 'import_history', targetId: existingHistoryId });
    return res.json({
      success: true,
      data: {
        categoriesCreated: Object.keys(nameToId).length,
        metricsCreated,
        history_id: existingHistoryId,
      },
    });
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    // 落库与审计都用「调用方可见的」文案；原始异常只进服务端日志。
    const safeMessage = clientSafeMessage(error);
    // 只有调用方显式提供的历史在回滚后仍然存在；只更新已授权且已锁定过的 ID。
    if (historyId !== null && existingHistoryId !== null && caller) {
      await pool.query(
        `UPDATE import_histories SET status='failed', error_message=?, updated_at=CURRENT_TIMESTAMP
         WHERE id=? AND user_id=? AND status='pending'`,
        [safeMessage, existingHistoryId, caller.id]
      ).catch(() => {});
    }
    console.error('[metricsImport] confirm error:', error);
    await recordAudit('metrics_import.failed', req, {
      history_id: existingHistoryId, reason: safeMessage,
    }, { outcome: 'failure', targetType: 'import_history', targetId: existingHistoryId });
    sendError(res, error);
  } finally {
    if (conn) conn.release();
  }
}

module.exports = { parse, confirm };
