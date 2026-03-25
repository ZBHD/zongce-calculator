const pool = require('../config/db');

// GET /api/drafts/:userId/:semesterId
async function getDraft(req, res) {
  try {
    const { userId, semesterId } = req.params;
    if (parseInt(userId) !== req.user.id) return res.status(403).json({ success: false, message: '权限不足' });
    const [rows] = await pool.query(
      'SELECT draft_data FROM draft_submissions WHERE user_id=? AND semester_id=?',
      [userId, semesterId]
    );
    if (!rows.length) return res.json({ success: true, data: null });
    res.json({ success: true, data: JSON.parse(rows[0].draft_data) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/drafts/:userId/:semesterId
async function saveDraft(req, res) {
  try {
    const { userId, semesterId } = req.params;
    if (parseInt(userId) !== req.user.id) return res.status(403).json({ success: false, message: '权限不足' });
    const { draft_data } = req.body;
    await pool.query(
      `INSERT INTO draft_submissions (user_id, semester_id, draft_data)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE draft_data=VALUES(draft_data)`,
      [userId, semesterId, JSON.stringify(draft_data)]
    );
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/drafts/:userId/:semesterId
async function deleteDraft(req, res) {
  try {
    const { userId, semesterId } = req.params;
    if (parseInt(userId) !== req.user.id) return res.status(403).json({ success: false, message: '权限不足' });
    await pool.query(
      'DELETE FROM draft_submissions WHERE user_id=? AND semester_id=?',
      [userId, semesterId]
    );
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { getDraft, saveDraft, deleteDraft };
