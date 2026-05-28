// POST /api/calculate - 综测分数计算
async function calculate(req, res) {
  try {
    const { user_id, semester_id } = req.body;
    const userId = req.user.role === 'student' ? req.user.id : (user_id || req.user.id);
    if (!semester_id) return res.status(400).json({ success: false, message: '缺少学期ID' });

    // 获取指标分类
    const [categories] = await req.db.query(
      'SELECT * FROM metric_categories WHERE level = 1 ORDER BY sort_order'
    );

    // 获取该学生该学期所有已审批的申报
    const [apps] = await req.db.query(
      `SELECT a.metric_id, a.score_approved, a.score_claimed,
              m.category_id, mc.parent_id, mc.name AS cat_name
       FROM applications a
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc ON m.category_id = mc.id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'`,
      [userId, semester_id]
    );

    // 按一级分类汇总
    const scores = {};
    for (const cat of categories) {
      scores[cat.id] = { name: cat.name, score: 0, items: [] };
    }

    for (const app of apps) {
      // 找到一级分类
      let topCatId = app.category_id;
      if (app.parent_id) {
        const [[parent]] = await req.db.query(
          'SELECT parent_id FROM metric_categories WHERE id = ?', [app.category_id]
        );
        if (parent?.parent_id) topCatId = parent.parent_id;
        else topCatId = app.category_id;
      }
      if (scores[topCatId]) {
        scores[topCatId].score += Number(app.score_approved || 0);
        scores[topCatId].items.push({
          metric_id: app.metric_id,
          score: Number(app.score_approved || 0),
        });
      }
    }

    const total = Object.values(scores).reduce((sum, s) => sum + s.score, 0);

    // 更新汇总表
    const academic = scores[categories[0]?.id]?.score || 0;
    const moral = scores[categories[1]?.id]?.score || 0;
    const physical = scores[categories[2]?.id]?.score || 0;

    await req.db.query(
      `INSERT INTO score_summaries (user_id, semester_id, academic_score, moral_score, physical_score, total_score)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE academic_score = ?, moral_score = ?, physical_score = ?, total_score = ?, updated_at = NOW()`,
      [userId, semester_id, academic, moral, physical, total, academic, moral, physical, total]
    );

    res.json({ success: true, data: { scores, total, academic, moral, physical } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/calculate/from-db/:userId/:semesterId - 读取已保存的综测分数
async function fromDb(req, res) {
  try {
    const userId = req.params.userId;
    const semesterId = req.params.semesterId;

    const [[summary]] = await req.db.query(
      'SELECT academic_score, moral_score, physical_score, total_score FROM score_summaries WHERE user_id = ? AND semester_id = ?',
      [userId, semesterId]
    );

    if (!summary) {
      return res.json({ success: true, data: { academic: 0, moral: 0, physical: 0, total: 0, approvedCount: 0 } });
    }

    const [[{ cnt }]] = await req.db.query(
      "SELECT COUNT(*) AS cnt FROM applications WHERE user_id = ? AND semester_id = ? AND status = 'approved'",
      [userId, semesterId]
    ).catch(() => [[{ cnt: 0 }]]);

    res.json({
      success: true,
      data: {
        academic: Number(summary.academic_score),
        moral: Number(summary.moral_score),
        physical: Number(summary.physical_score),
        total: Number(summary.total_score),
        approvedCount: cnt || 0,
      }
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { calculate, fromDb };
