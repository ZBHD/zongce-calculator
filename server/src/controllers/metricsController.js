const pool = require('../config/db');

// GET /api/metrics - 获取所有指标（含分类树）
async function listWithCategories(req, res) {
  try {
    const [cats] = await pool.query('SELECT * FROM metric_categories ORDER BY level, sort_order');
    const [metrics] = await pool.query('SELECT * FROM metrics WHERE is_active = 1 ORDER BY sort_order');
    // 构建树结构
    const l1 = cats.filter(c => c.level === 1).map(c => ({
      ...c,
      children: cats.filter(c2 => c2.parent_id === c.id).map(c2 => ({
        ...c2,
        metrics: metrics.filter(m => m.category_id === c2.id),
      })),
    }));
    res.json({ success: true, data: l1 });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/metrics/:id
async function get(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM metrics WHERE id = ?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ success: false, message: '指标不存在' });
    res.json({ success: true, data: rows[0] });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics - 创建指标（管理员）
async function create(req, res) {
  try {
    const { category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order } = req.body;
    const [result] = await pool.query(
      'INSERT INTO metrics (category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [category_id, name, description, score_type, score_value, score_config ? JSON.stringify(score_config) : null, max_score, is_deduction||0, is_one_time||0, requires_proof!==undefined?requires_proof:1, sort_order||0]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/:id
async function update(req, res) {
  try {
    const fields = [];
    const values = [];
    const allowed = ['name','description','score_type','score_value','max_score','is_deduction','is_one_time','requires_proof','sort_order','is_active'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) { fields.push(`${key} = ?`); values.push(req.body[key]); }
    }
    if (req.body.score_config !== undefined) { fields.push('score_config = ?'); values.push(JSON.stringify(req.body.score_config)); }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await pool.query(`UPDATE metrics SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/metrics/:id（软删除：设 is_active=0）
async function remove(req, res) {
  try {
    await pool.query('UPDATE metrics SET is_active = 0 WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { listWithCategories, get, create, update, remove };
