// GET /api/metrics - 指标树
async function list(req, res) {
  try {
    const [categories] = await req.db.query(
      'SELECT * FROM metric_categories ORDER BY level, sort_order, id'
    );
    const [metrics] = await req.db.query(
      'SELECT * FROM metrics WHERE is_active = 1 ORDER BY sort_order, id'
    );
    res.json({ success: true, data: { categories, metrics } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics/categories - 新建分类
async function createCategory(req, res) {
  try {
    const { parent_id, name, sort_order = 0 } = req.body;
    if (!name) return res.status(400).json({ success: false, message: '分类名不能为空' });
    const level = parent_id ? 2 : 1;
    const [result] = await req.db.query(
      'INSERT INTO metric_categories (parent_id, name, level, sort_order) VALUES (?, ?, ?, ?)',
      [parent_id || null, name, level, sort_order]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/categories/:id
async function updateCategory(req, res) {
  try {
    const { name, sort_order } = req.body;
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (sort_order !== undefined) { fields.push('sort_order = ?'); values.push(sort_order); }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await req.db.query(`UPDATE metric_categories SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/metrics/categories/:id
async function removeCategory(req, res) {
  try {
    await req.db.query('DELETE FROM metric_categories WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/metrics - 新建指标
async function create(req, res) {
  try {
    const { category_id, name, description, score_type = 'fixed', score_value, score_config, max_score, is_deduction = 0, is_one_time = 0, requires_proof = 1, sort_order = 0 } = req.body;
    if (!category_id || !name) return res.status(400).json({ success: false, message: '分类和名称不能为空' });
    const [result] = await req.db.query(
      `INSERT INTO metrics (category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [category_id, name, description || null, score_type, score_value || null, score_config ? JSON.stringify(score_config) : null, max_score || null, is_deduction, is_one_time, requires_proof, sort_order]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/:id
async function update(req, res) {
  try {
    const { name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order, is_active } = req.body;
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (description !== undefined) { fields.push('description = ?'); values.push(description); }
    if (score_type !== undefined) { fields.push('score_type = ?'); values.push(score_type); }
    if (score_value !== undefined) { fields.push('score_value = ?'); values.push(score_value); }
    if (score_config !== undefined) { fields.push('score_config = ?'); values.push(JSON.stringify(score_config)); }
    if (max_score !== undefined) { fields.push('max_score = ?'); values.push(max_score); }
    if (is_deduction !== undefined) { fields.push('is_deduction = ?'); values.push(is_deduction); }
    if (is_one_time !== undefined) { fields.push('is_one_time = ?'); values.push(is_one_time); }
    if (requires_proof !== undefined) { fields.push('requires_proof = ?'); values.push(requires_proof); }
    if (sort_order !== undefined) { fields.push('sort_order = ?'); values.push(sort_order); }
    if (is_active !== undefined) { fields.push('is_active = ?'); values.push(is_active); }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await req.db.query(`UPDATE metrics SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/metrics/:id
async function remove(req, res) {
  try {
    await req.db.query('UPDATE metrics SET is_active = 0 WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, createCategory, updateCategory, removeCategory, create, update, remove };
