const fs = require('fs');
const { extractText } = require('../services/documentParser');
const { parseMetricsFromText } = require('../services/deepseekService');
const pool = require('../config/db');
const { createImportHistory } = require('../services/importHistoryService');

/**
 * POST /api/metrics-import/parse
 * 上传文档 → 提取文本 → AI 解析 → 返回预览数据
 */
async function parse(req, res) {
  console.log('[metricsImport] parse called, file:', req.file?.originalname);
  if (!req.file) {
    console.log('[metricsImport] NO FILE');
    return res.status(400).json({ success: false, message: '请上传文件' });
  }

  const filePath = req.file.path;
  const userId = req.user?.id || null;
  const collegeId = req.user?.college_id || null;

  try {
    console.log('[metricsImport] extracting text from:', filePath);
    const text = await extractText(filePath, req.file.originalname);
    console.log('[metricsImport] extracted text length:', text?.length);
    if (!text || text.trim().length < 50) {
      console.log('[metricsImport] text too short or empty');
      return res.status(422).json({ success: false, message: '未能从文档中识别出有效内容，请检查文档格式' });
    }

    console.log('[metricsImport] calling DeepSeek API...');
    const result = await parseMetricsFromText(text);
    console.log('[metricsImport] DeepSeek result:', result?.categories?.length, 'categories,', result?.metrics?.length, 'metrics');

    if (!result.metrics || result.metrics.length === 0) {
      console.log('[metricsImport] no metrics in result');
      return res.status(422).json({ success: false, message: '未能从文档中识别出有效指标，请检查文档格式' });
    }

    // 记录导入历史（失败不影响主流程）
    if (userId) {
      try {
        await createImportHistory({
          user_id: userId,
          college_id: collegeId,
          categories_count: result.categories ? result.categories.length : 0,
          metrics_count: result.metrics.length,
          status: 'pending',
          metadata: {
            file_name: req.file.originalname,
            file_size: req.file.size,
            document_length: text.length
          }
        });
        console.log('[metricsImport] import history created');
      } catch (histErr) {
        console.error('[metricsImport] createImportHistory failed (non-fatal):', histErr.message);
      }
    }

    console.log('[metricsImport] sending response...');
    const responseData = { success: true, data: result };
    console.log('[metricsImport] response data size:', JSON.stringify(responseData).length, 'bytes');
    return res.json(responseData);
  } catch (err) {
    console.error('[metricsImport] FULL ERROR:', err.message, '| status:', err.status, '| code:', err.code, '| stack:', err.stack?.split('\n')[1]);
    if (err.message && err.message.includes('DEEPSEEK_API_KEY')) {
      return res.status(502).json({ success: false, message: 'AI 解析服务未配置，请联系管理员' });
    }
    if (err.status >= 500 || err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.code === 'ECONNRESET') {
      return res.status(502).json({ success: false, message: 'AI 解析服务暂时不可用，请稍后重试' });
    }
    return res.status(500).json({ success: false, message: err.message || '解析失败' });
  } finally {
    // 解析完成后删除临时文件
    fs.unlink(filePath, () => {});
  }
}

/**
 * POST /api/metrics-import/confirm
 * 接收前端确认的数据，批量写入 metric_categories 和 metrics
 */
async function confirm(req, res) {
  const { college_id, categories, metrics } = req.body;
  const userId = req.user?.id || null;

  if (!Array.isArray(categories) || !Array.isArray(metrics)) {
    return res.status(400).json({ success: false, message: '数据格式错误' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 按 level 排序，先插一级再插二级
    const sorted = [...categories].sort((a, b) => a.level - b.level);
    const nameToId = {};

    for (const cat of sorted) {
      const parentId = cat.parent_name ? nameToId[cat.parent_name] || null : null;
      // 同名分类已存在则复用
      const [existing] = await conn.query(
        'SELECT id FROM metric_categories WHERE name = ? AND (parent_id <=> ?)',
        [cat.name, parentId]
      );
      if (existing.length > 0) {
        nameToId[cat.name] = existing[0].id;
      } else {
        const [result] = await conn.query(
          'INSERT INTO metric_categories (parent_id, name, level, sort_order) VALUES (?, ?, ?, ?)',
          [parentId, cat.name, cat.level, cat.sort_order || 0]
        );
        nameToId[cat.name] = result.insertId;
      }
    }

    let metricsCreated = 0;
    for (const m of metrics) {
      const categoryId = nameToId[m.category_name] || null;
      await conn.query(
        `INSERT INTO metrics
          (college_id, category_id, name, description, score_type, score_value, max_score, is_deduction, is_one_time, requires_proof, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          college_id || null,
          categoryId,
          m.name,
          m.description || '',
          m.score_type || 'fixed',
          m.score_value ?? 0,
          m.max_score ?? m.score_value ?? 0,
          m.is_deduction ? 1 : 0,
          m.is_one_time ? 1 : 0,
          m.requires_proof ? 1 : 0,
          m.sort_order || 0,
        ]
      );
      metricsCreated++;
    }

    await conn.commit();

    // 更新导入历史记录为完成状态
    if (userId) {
      // 这里需要知道刚创建的导入历史的ID，可以通过查询最近pending的记录来获取
      const [histories] = await conn.query(
        'SELECT id FROM import_histories WHERE user_id = ? AND status = "pending" ORDER BY created_at DESC LIMIT 1',
        [userId]
      );

      if (histories.length > 0) {
        await conn.query(
          `UPDATE import_histories SET
            status = ?,
            success_metrics = ?,
            failed_metrics = ?,
            updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          ['completed', metricsCreated, metrics.length - metricsCreated, histories[0].id]
        );
      }
    }

    return res.json({
      success: true,
      data: { categoriesCreated: Object.keys(nameToId).length, metricsCreated },
    });
  } catch (err) {
    await conn.rollback();

    // 更新导入历史记录为失败状态
    if (userId) {
      try {
        const [histories] = await conn.query(
          'SELECT id FROM import_histories WHERE user_id = ? AND status = "pending" ORDER BY created_at DESC LIMIT 1',
          [userId]
        );

        if (histories.length > 0) {
          await conn.query(
            `UPDATE import_histories SET
              status = ?,
              error_message = ?,
              updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            ['failed', err.message, histories[0].id]
          );
        }
      } catch (updateErr) {
        console.error('Failed to update import history status:', updateErr);
      }
    }

    console.error('[metricsImport] confirm error:', err);
    return res.status(500).json({ success: false, message: '导入失败，请重试' });
  } finally {
    conn.release();
  }
}

module.exports = { parse, confirm };