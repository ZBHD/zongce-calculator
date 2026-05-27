// GET /api/drafts?semester_id=1
async function get(req, res) {
  try {
    const userId = req.user.id;
    const { semester_id } = req.query;
    if (!semester_id) return res.status(400).json({ success: false, message: '缺少学期ID' });

    const [[draft]] = await req.db.query(
      'SELECT draft_data FROM draft_submissions WHERE user_id = ? AND semester_id = ?',
      [userId, semester_id]
    );
    res.json({ success: true, data: draft ? JSON.parse(draft.draft_data) : null });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/drafts
async function save(req, res) {
  try {
    const userId = req.user.id;
    const { semester_id, draft_data } = req.body;
    if (!semester_id || !draft_data) {
      return res.status(400).json({ success: false, message: '参数不完整' });
    }

    await req.db.query(
      `INSERT INTO draft_submissions (user_id, semester_id, draft_data)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE draft_data = ?, updated_at = NOW()`,
      [userId, semester_id, JSON.stringify(draft_data), JSON.stringify(draft_data)]
    );
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { get, save };
