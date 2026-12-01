const pool = require('../config/db');
const { recordAudit } = require('../services/auditLogger');

function formatDateOnly(val) {
  if (!val) return val;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const parsed = new Date(val);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).slice(0, 10);
}

function sanitizeSemesterForRole(row, role) {
  const copy = { ...row };
  for (const field of ['start_date', 'end_date', 'submit_deadline']) {
    if (copy[field]) copy[field] = formatDateOnly(copy[field]);
  }
  // Snapshot contains student-level PII and is platform-operations data.
  if (role !== 'school_admin') delete copy.stats_snapshot;
  return copy;
}

// GET /api/semesters
async function list(req, res) {
  try {
    const [rows] = await pool.query('SELECT * FROM semesters ORDER BY id DESC');
    // 安全修复：非管理员角色不返回 stats_snapshot（含其他学生姓名、学号、分数等隐私数据）
    const role = req.user?.role || '';
    for (let i = 0; i < rows.length; i++) rows[i] = sanitizeSemesterForRole(rows[i], role);
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/semesters/active
async function getActive(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM semesters WHERE is_active = 1 ORDER BY id DESC LIMIT 1'
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '无激活学期' });
    res.json({ success: true, data: sanitizeSemesterForRole(rows[0], req.user?.role || '') });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/semesters
async function create(req, res) {
  try {
    const { name, start_date, end_date, submit_deadline, is_active = 0 } = req.body;
    if (!name) return res.status(400).json({ success: false, message: '学期名称不能为空' });
    if (is_active) {
      await pool.query('UPDATE semesters SET is_active = 0');
    }
    const [result] = await pool.query(
      'INSERT INTO semesters (name, start_date, end_date, submit_deadline, is_active) VALUES (?, ?, ?, ?, ?)',
      [name, start_date || null, end_date || null, submit_deadline || null, is_active ? 1 : 0]
    );
    await recordAudit('semester.created', req, { name, is_active: Boolean(is_active) }, { targetType: 'semester', targetId: result.insertId });
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/semesters/:id（激活时将其他学期设为非激活）
async function update(req, res) {
  try {
    const { name, start_date, end_date, submit_deadline, is_active } = req.body;
    const [[existing]] = await pool.query('SELECT id, is_archived FROM semesters WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ success: false, message: '学期不存在' });
    if (Number(existing.is_archived) === 1 && is_active) {
      return res.status(409).json({ success: false, message: '已归档学期不可重新激活' });
    }
    const fields = [];
    const values = [];
    if (name !== undefined) { fields.push('name = ?'); values.push(name); }
    if (start_date !== undefined) { fields.push('start_date = ?'); values.push(start_date); }
    if (end_date !== undefined) { fields.push('end_date = ?'); values.push(end_date); }
    if (submit_deadline !== undefined) { fields.push('submit_deadline = ?'); values.push(submit_deadline); }
    if (is_active !== undefined) {
      if (is_active) {
        await pool.query('UPDATE semesters SET is_active = 0 WHERE id != ?', [req.params.id]);
      }
      fields.push('is_active = ?'); values.push(is_active ? 1 : 0);
    }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await pool.query(`UPDATE semesters SET ${fields.join(', ')} WHERE id = ?`, values);
    await recordAudit('semester.updated', req, { fields: Object.keys(req.body || {}) }, { targetType: 'semester', targetId: req.params.id });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/semesters/:id/archive（归档：冻结申请为只读，生成统计快照）
async function archive(req, res) {
  try {
    const { id } = req.params;
    const [semRows] = await pool.query('SELECT * FROM semesters WHERE id = ?', [id]);
    if (!semRows.length) return res.status(404).json({ success: false, message: '学期不存在' });
    if (semRows[0].is_archived) return res.status(400).json({ success: false, message: '该学期已归档' });

    // 生成统计快照：按学生汇总各大类得分
    const [scoreRows] = await pool.query(
      `SELECT
         u.id AS user_id, u.student_id, u.name, u.class_name,
         mc1.name AS cat1_name,
         SUM(a.score_approved) AS cat_score
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.semester_id = ? AND a.status = 'approved'
       GROUP BY u.id, mc1.name`,
      [id]
    );

    // 整理为 { user_id: { student_id, name, class_name, categories: {} } }
    const snapshot = {};
    for (const row of scoreRows) {
      if (!snapshot[row.user_id]) {
        snapshot[row.user_id] = {
          user_id: row.user_id,
          student_id: row.student_id,
          name: row.name,
          class_name: row.class_name,
          categories: {},
        };
      }
      snapshot[row.user_id].categories[row.cat1_name] = parseFloat(row.cat_score) || 0;
    }

    await pool.query(
      'UPDATE semesters SET is_archived = 1, is_active = 0, stats_snapshot = ? WHERE id = ?',
      [JSON.stringify(Object.values(snapshot)), id]
    );
    await recordAudit('semester.archived', req, { snapshot_count: Object.keys(snapshot).length }, { targetType: 'semester', targetId: id });

    res.json({ success: true, snapshot_count: Object.keys(snapshot).length });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/semesters/:id/lock
async function lock(req, res) {
  try {
    await pool.query('UPDATE semesters SET is_active = 0 WHERE id = ?', [req.params.id]);
    await recordAudit('semester.locked', req, {}, { targetType: 'semester', targetId: req.params.id });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, getActive, create, update, archive, lock, sanitizeSemesterForRole };
