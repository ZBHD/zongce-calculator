// GET /api/metrics - 指标树
async function list(req, res) {
  try {
    const [categories] = await req.db.query(
      'SELECT * FROM metric_categories ORDER BY level, sort_order, id'
    );
    const [metrics] = await req.db.query(
      'SELECT * FROM metrics WHERE is_active = 1 ORDER BY sort_order, id'
    );

    // Build L2 categories
    const l2ById = {};
    for (const cat of categories.filter(c => c.level === 2)) {
      l2ById[cat.id] = {
        id: cat.id,
        parent_id: cat.parent_id,
        name: cat.name,
        score: null,
        score_type: null,
        node_type: 'category',
        level: 2,
        children: []
      };
    }

    // Attach metrics to L2 categories
    for (const m of metrics) {
      const node = {
        id: m.id,
        parent_id: m.category_id,
        name: m.name,
        score: m.score_value ?? m.max_score,
        score_type: m.score_type,
        score_config: typeof m.score_config === 'string' ? JSON.parse(m.score_config) : (m.score_config || null),
        description: m.description,
        max_score: m.max_score,
        is_deduction: !!m.is_deduction,
        is_one_time: !!m.is_one_time,
        node_type: 'metric',
        children: []
      };
      if (l2ById[m.category_id]) {
        l2ById[m.category_id].children.push(node);
      }
    }

    // Build L1 tree
    const tree = categories
      .filter(c => c.level === 1)
      .map(c => ({
        id: c.id,
        parent_id: null,
        name: c.name,
        score: null,
        score_type: null,
        node_type: 'category',
        level: 1,
        children: Object.values(l2ById).filter(l2 => l2.parent_id === c.id)
      }));

    res.json({ success: true, data: tree });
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

// POST /api/metrics - 创建分类或指标（根据 parent_id 自动判断）
async function create(req, res) {
  try {
    const { parent_id, name, description, score_type = 'fixed', score, score_config, node_type } = req.body;
    if (!name) return res.status(400).json({ success: false, message: '名称不能为空' });

    if (!parent_id) {
      // 顶级 → L1 分类
      const [result] = await req.db.query(
        'INSERT INTO metric_categories (parent_id, name, level, sort_order) VALUES (NULL, ?, 1, 0)',
        [name]
      );
      return res.status(201).json({ success: true, data: { id: result.insertId, node_type: 'category' } });
    }

    // 检查父级类型
    const [[parentCat]] = await req.db.query(
      'SELECT id, level FROM metric_categories WHERE id = ?', [parent_id]
    );

    if (parentCat && parentCat.level === 1) {
      // 父级是 L1 → 创建 L2 分类
      const [result] = await req.db.query(
        'INSERT INTO metric_categories (parent_id, name, level, sort_order) VALUES (?, ?, 2, 0)',
        [parent_id, name]
      );
      return res.status(201).json({ success: true, data: { id: result.insertId, node_type: 'category' } });
    }

    if (parentCat && parentCat.level === 2) {
      // 父级是 L2 → 创建指标
      const config = score_config ? JSON.stringify(score_config) : null;
      const scoreVal = score ? Number(score) : null;
      const [result] = await req.db.query(
        `INSERT INTO metrics (category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, 0)`,
        [parent_id, name, description || null, score_type, scoreVal, config, scoreVal]
      );
      return res.status(201).json({ success: true, data: { id: result.insertId, node_type: 'metric' } });
    }

    res.status(400).json({ success: false, message: '无效的父级ID' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/metrics/:id - 更新分类或指标
async function update(req, res) {
  try {
    const { name, description, score_type, score, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order, is_active, node_type } = req.body;
    const id = req.params.id;

    if (node_type === 'category') {
      const fields = [];
      const values = [];
      if (name !== undefined) { fields.push('name = ?'); values.push(name); }
      if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
      values.push(id);
      await req.db.query(`UPDATE metric_categories SET ${fields.join(', ')} WHERE id = ?`, values);
      return res.json({ success: true });
    }

    // Metric
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (description !== undefined) { fields.push('description = ?'); values.push(description); }
    if (score_type !== undefined) { fields.push('score_type = ?'); values.push(score_type); }
    if (score !== undefined) { fields.push('score_value = ?'); values.push(score); }
    if (score_config !== undefined) { fields.push('score_config = ?'); values.push(JSON.stringify(score_config)); }
    if (max_score !== undefined) { fields.push('max_score = ?'); values.push(max_score); }
    else if (score !== undefined) { fields.push('max_score = ?'); values.push(score); }
    if (is_deduction !== undefined) { fields.push('is_deduction = ?'); values.push(is_deduction); }
    if (is_one_time !== undefined) { fields.push('is_one_time = ?'); values.push(is_one_time); }
    if (requires_proof !== undefined) { fields.push('requires_proof = ?'); values.push(requires_proof); }
    if (sort_order !== undefined) { fields.push('sort_order = ?'); values.push(sort_order); }
    if (is_active !== undefined) { fields.push('is_active = ?'); values.push(is_active); }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(id);
    await req.db.query(`UPDATE metrics SET ${fields.join(', ')} WHERE id = ?`, values);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/metrics/:id - 删除分类或指标
async function remove(req, res) {
  try {
    const nodeType = req.query.node_type;
    const id = req.params.id;

    if (nodeType === 'category') {
      await req.db.query('DELETE FROM metric_categories WHERE id = ?', [id]);
    } else {
      await req.db.query('UPDATE metrics SET is_active = 0 WHERE id = ?', [id]);
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, createCategory, updateCategory, removeCategory, create, update, remove };
