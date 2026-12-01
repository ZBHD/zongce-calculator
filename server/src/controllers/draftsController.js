const pool = require('../config/db');
const { parsePositiveId, validateDraftData } = require('../services/draftRules');

async function getWritableSemester(semesterId) {
  const [[semester]] = await pool.query(
    'SELECT id, is_active, is_archived FROM semesters WHERE id=?', [semesterId]
  );
  return semester || null;
}

// GET /api/drafts/:userId/:semesterId
async function getDraft(req, res) {
  try {
    const userId = parsePositiveId(req.params.userId);
    const semesterId = parsePositiveId(req.params.semesterId);
    if (!userId || !semesterId || userId !== Number(req.user.id)) return res.status(403).json({ success: false, message: '权限不足' });
    const [rows] = await pool.query(
      'SELECT draft_data FROM draft_submissions WHERE user_id=? AND semester_id=?',
      [userId, semesterId]
    );
    if (!rows.length) return res.json({ success: true, data: null });
    let data;
    try { data = typeof rows[0].draft_data === 'string' ? JSON.parse(rows[0].draft_data) : rows[0].draft_data; }
    catch { return res.status(500).json({ success: false, message: '草稿数据损坏' }); }
    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/drafts/:userId/:semesterId
async function saveDraft(req, res) {
  try {
    const userId = parsePositiveId(req.params.userId);
    const semesterId = parsePositiveId(req.params.semesterId);
    if (!userId || !semesterId || userId !== Number(req.user.id)) return res.status(403).json({ success: false, message: '权限不足' });
    const { draft_data } = req.body;
    const draftCheck = validateDraftData(draft_data);
    if (!draftCheck.ok) return res.status(400).json({ success: false, message: '草稿数据格式无效或过大' });
    const semester = await getWritableSemester(semesterId);
    if (!semester) return res.status(404).json({ success: false, message: '学期不存在' });
    if (semester.is_archived) return res.status(409).json({ success: false, message: '归档学期不可保存草稿' });
    await pool.query(
      `INSERT INTO draft_submissions (user_id, semester_id, draft_data)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE draft_data=VALUES(draft_data)`,
      [userId, semesterId, JSON.stringify(draftCheck.value)]
    );
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/drafts/:userId/:semesterId
async function deleteDraft(req, res) {
  try {
    const userId = parsePositiveId(req.params.userId);
    const semesterId = parsePositiveId(req.params.semesterId);
    if (!userId || !semesterId || userId !== Number(req.user.id)) return res.status(403).json({ success: false, message: '权限不足' });
    const semester = await getWritableSemester(semesterId);
    if (!semester) return res.status(404).json({ success: false, message: '学期不存在' });
    if (semester.is_archived) return res.status(409).json({ success: false, message: '归档学期不可删除草稿' });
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
