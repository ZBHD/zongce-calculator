const pool = require('../config/db');

// GET /api/applications?user_id=&semester_id=&status=
async function list(req, res) {
  try {
    const { user_id, semester_id, status } = req.query;
    const isAdmin = ['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(req.user.role);
    const conditions = [];
    const values = [];
    // 学生只能查自己的申请
    if (!isAdmin) {
      conditions.push('a.user_id = ?'); values.push(req.user.id);
    } else if (user_id) {
      conditions.push('a.user_id = ?'); values.push(user_id);
    }
    // 班委只能查本班申请
    if (req.user.role === 'class_committee' && req.user.class_name) {
      conditions.push('u.class_name = ?'); values.push(req.user.class_name);
    }
    // 辅导员只能查管辖班级申请
    if (req.user.role === 'counselor') {
      const [ccRows] = await pool.query('SELECT class_name FROM counselor_classes WHERE counselor_id=?', [req.user.id]);
      const ccClasses = ccRows.map(r => r.class_name);
      if (ccClasses.length) {
        conditions.push(`u.class_name IN (${ccClasses.map(() => '?').join(',')})`);
        values.push(...ccClasses);
      } else {
        conditions.push('1=0'); // 无管辖班级则返回空
      }
    }
    // 院学工办只能查本学院申请
    if (req.user.role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const colId = caller?.college_id ?? req.user.college_id;
      if (colId) {
        conditions.push('u.college_id = ?'); values.push(colId);
      }
    }
    if (semester_id) { conditions.push('a.semester_id = ?'); values.push(semester_id); }
    if (status) { conditions.push('a.status = ?'); values.push(status); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const [rows] = await pool.query(
      `SELECT a.*, u.name AS student_name, u.student_id, m.name AS metric_name,
              ap.reason AS appeal_reason, r.name AS reviewer_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       LEFT JOIN appeals ap ON ap.application_id = a.id AND ap.id = (
         SELECT MAX(id) FROM appeals WHERE application_id = a.id
       )
       LEFT JOIN users r ON a.reviewer_id = r.id
       ${where} ORDER BY a.created_at DESC`,
      values
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/applications/:id
async function get(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, u.name AS student_name, u.student_id, u.class_name AS student_class, u.college_id AS student_college_id,
              m.name AS metric_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       WHERE a.id = ?`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '记录不存在' });
    const app = rows[0];
    const isOwner = String(app.user_id) === String(req.user.id);
    if (!isOwner) {
      // 安全修复：按角色校验管辖范围，防止跨班级/跨学院读取
      const role = req.user.role;
      if (role === 'class_committee') {
        if (app.student_class !== req.user.class_name) {
          return res.status(403).json({ success: false, message: '只能查看本班学生的申请' });
        }
      } else if (role === 'counselor') {
        const [[cc]] = await pool.query(
          'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
          [req.user.id, app.student_class]
        );
        if (!cc) return res.status(403).json({ success: false, message: '只能查看管辖班级学生的申请' });
      } else if (role === 'college_admin') {
        const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
        const callerCollegeId = caller?.college_id ?? req.user.college_id;
        if (app.student_college_id !== callerCollegeId) {
          return res.status(403).json({ success: false, message: '只能查看本学院学生的申请' });
        }
      } else if (role !== 'school_admin') {
        return res.status(403).json({ success: false, message: '权限不足' });
      }
    }
    // 返回时移除内部字段
    delete app.student_class;
    delete app.student_college_id;
    res.json({ success: true, data: app });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/applications - 学生提交申请
async function create(req, res) {
  try {
    // 安全修复：仅 student 角色可提交申请，防止班委代提交滥用
    if (req.user.role !== 'student') {
      return res.status(403).json({ success: false, message: '仅学生角色可提交申请' });
    }
    const { semester_id, metric_id, score_claimed, remark, attachment_urls, extra_data } = req.body;
    // 防御性解析：如果前端发送了 JSON 字符串，先解析
    let attachmentUrls = attachment_urls;
    if (typeof attachment_urls === 'string' && attachment_urls) {
      try { attachmentUrls = JSON.parse(attachment_urls); } catch { attachmentUrls = null; }
    }
    const user_id = req.user.id;
    if (!semester_id || !metric_id || score_claimed === undefined) {
      return res.status(400).json({ success: false, message: '缺少必填字段' });
    }
    const [dup] = await pool.query(
      `SELECT id, status FROM applications WHERE user_id=? AND semester_id=? AND metric_id=? AND status IN ('pending','approved')`,
      [user_id, semester_id, metric_id]
    );
    if (dup.length) {
      const s = dup[0].status === 'pending' ? '待审核' : '已通过';
      return res.status(400).json({ success: false, message: `该项目已提交（${s}），如需修改请先撤回原申请` });
    }
    // 校验 score_claimed 范围
    const [[metric]] = await pool.query('SELECT max_score, is_deduction FROM metrics WHERE id=?', [metric_id]);
    if (!metric) return res.status(400).json({ success: false, message: '指标不存在' });
    const scoreNum = parseFloat(score_claimed);
    if (isNaN(scoreNum)) {
      return res.status(400).json({ success: false, message: '申报分值无效' });
    }
    if (metric.max_score !== null) {
      const minScore = metric.is_deduction ? -metric.max_score : 0;
      if (scoreNum < minScore || scoreNum > metric.max_score) {
        return res.status(400).json({ success: false, message: `申报分值必须在 ${minScore}~${metric.max_score} 之间` });
      }
    }
    const [result] = await pool.query(
      'INSERT INTO applications (user_id, semester_id, metric_id, score_claimed, remark, attachment_urls, extra_data) VALUES (?,?,?,?,?,?,?)',
      [user_id, semester_id, metric_id, score_claimed, remark,
       Array.isArray(attachmentUrls) && attachmentUrls.length > 0 ? JSON.stringify(attachmentUrls) : null,
       extra_data ? JSON.stringify(extra_data) : null]
    );
    const newId = result.insertId;
    await pool.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
      [newId, 'pending', '学生提交申请', req.user ? req.user.id : null]
    );
    res.status(201).json({ success: true, data: { id: newId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// 各二级分类上限（key 必须与 metric_categories.name 完全一致）
const CAT_CAPS = {
  // 学习成绩
  '学科竞赛（团体）': 8, '学科竞赛（个人）': 10, '职业资格证书': 6,
  '创新创业项目': 8, '社会实践': 8,
  '论文发表': 10, '专利与科研': 10, '语言与计算机证书': 6,
  // 思想道德素质
  '政治学习与活动': 10, '文明宿舍': 6,
  '学生干部': 10, '政治类竞赛': 8, '公益志愿': 5,
  // 体美劳素质
  '体育竞赛': 10, '文艺竞赛': 10, '志愿劳动': 5,
};

// 跨分类合并上限组：组内所有分类的总分不超过 cap
const CAP_GROUPS = [
  { cats: ['学科竞赛（团体）', '创新创业项目'], cap: 8, label: '团体竞赛与创新项目' },
];

// 一级大类上限
const L1_CAPS = { '学习成绩': 60, '思想道德素质': 25, '体美劳素质': 15 };

// PUT /api/applications/:id/review - 班委审核
async function review(req, res) {
  try {
    const { status, score_approved: rawScore, review_remark } = req.body;
    const reviewer_id = req.user.id;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'status 必须为 approved 或 rejected' });
    }

    // 安全修复：使用事务 + 行锁防止竞态条件（并发审批）
    const conn = await pool.getConnection();
    await conn.beginTransaction();
    try {
    // SELECT ... FOR UPDATE 加行锁，防止并发审批
    const [appBase] = await conn.query('SELECT score_claimed, user_id, status FROM applications WHERE id=? FOR UPDATE', [req.params.id]);
    if (!appBase.length) { await conn.rollback(); conn.release(); return res.status(404).json({ success: false, message: '记录不存在' }); }
    // 幂等性校验：只能审批 pending 状态的申请
    if (appBase[0].status !== 'pending') { await conn.rollback(); conn.release(); return res.status(409).json({ success: false, message: `该申请已处于「${appBase[0].status}」状态，无法重复审批` }); }

    // 班委不可自审：class_committee 不能审核自己提交的申报
    if (req.user.role === 'class_committee' && String(appBase[0].user_id) === String(req.user.id)) {
      return res.status(403).json({ success: false, message: '不能审核自己提交的申报' });
    }
    // 班委只能审核本班学生的申报
    if (req.user.role === 'class_committee') {
      const [[appUser]] = await pool.query(
        'SELECT u.class_name FROM applications a JOIN users u ON a.user_id=u.id WHERE a.id=?',
        [req.params.id]
      );
      if (!appUser || appUser.class_name !== req.user.class_name) {
        return res.status(403).json({ success: false, message: '只能审核本班学生的申报' });
      }
    }
    // 安全修复：院学工办只能审核本学院学生的申报（修复跨学院越权审批漏洞）
    if (req.user.role === 'college_admin') {
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const callerCollegeId = caller?.college_id ?? req.user.college_id;
      const [[appCollege]] = await pool.query(
        'SELECT u.college_id FROM applications a JOIN users u ON a.user_id=u.id WHERE a.id=?',
        [req.params.id]
      );
      if (!appCollege || appCollege.college_id !== callerCollegeId) {
        return res.status(403).json({ success: false, message: '只能审核本学院学生的申报' });
      }
    }
    // 安全修复：辅导员只能审核管辖班级学生的申报
    if (req.user.role === 'counselor') {
      const [[appUser]] = await pool.query(
        'SELECT u.class_name FROM applications a JOIN users u ON a.user_id=u.id WHERE a.id=?',
        [req.params.id]
      );
      if (!appUser) {
        return res.status(404).json({ success: false, message: '申请记录不存在' });
      }
      const [[cc]] = await pool.query(
        'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
        [req.user.id, appUser.class_name]
      );
      if (!cc) {
        return res.status(403).json({ success: false, message: '只能审核管辖班级学生的申报' });
      }
    }
    let finalScore = status === 'rejected' ? null : ((rawScore !== undefined && rawScore !== null) ? rawScore : appBase[0].score_claimed);
    const warnings = [];

    if (status === 'approved' && rawScore > 0) {
      // 获取本条申请的指标分类信息
      const [appRows] = await pool.query(
        `SELECT a.user_id, a.semester_id, mc2.name AS cat2_name, mc1.name AS cat1_name
         FROM applications a
         JOIN metrics m ON a.metric_id = m.id
         JOIN metric_categories mc2 ON m.category_id = mc2.id
         JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
         WHERE a.id = ?`,
        [req.params.id]
      );
      if (appRows.length) {
        const { user_id, semester_id, cat2_name, cat1_name } = appRows[0];

        // 查该用户该学期同二级分类已通过的总分
        const [sumRows] = await pool.query(
          `SELECT COALESCE(SUM(a.score_approved), 0) AS total
           FROM applications a
           JOIN metrics m ON a.metric_id = m.id
           JOIN metric_categories mc2 ON m.category_id = mc2.id
           WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
             AND mc2.name = ? AND a.id != ?`,
          [user_id, semester_id, cat2_name, req.params.id]
        );
        const cat2Used = parseFloat(sumRows[0].total) || 0;
        const cat2Cap = CAT_CAPS[cat2_name];
        if (cat2Cap !== undefined) {
          const cat2Remain = Math.max(0, cat2Cap - cat2Used);
          if (finalScore > cat2Remain) {
            warnings.push(`「${cat2_name}」已累计 ${cat2Used} 分，上限 ${cat2Cap} 分，本次最多可加 ${cat2Remain} 分，已自动裁剪`);
            finalScore = cat2Remain;
          }
        }

        // 跨分类合并上限组检测
        const group = CAP_GROUPS.find(g => g.cats.includes(cat2_name));
        if (group) {
          const placeholders = group.cats.map(() => '?').join(',');
          const [grpRows] = await pool.query(
            `SELECT COALESCE(SUM(a.score_approved), 0) AS total
             FROM applications a
             JOIN metrics m ON a.metric_id = m.id
             JOIN metric_categories mc2 ON m.category_id = mc2.id
             WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
               AND mc2.name IN (${placeholders}) AND a.id != ?`,
            [user_id, semester_id, ...group.cats, req.params.id]
          );
          const grpUsed = parseFloat(grpRows[0].total) || 0;
          const grpRemain = Math.max(0, group.cap - grpUsed);
          if (finalScore > grpRemain) {
            warnings.push(`「${group.label}」已累计 ${grpUsed} 分，合并上限 ${group.cap} 分，本次最多可加 ${grpRemain} 分，已自动裁剪`);
            finalScore = grpRemain;
          }
        }

        // 查一级大类已通过总分
        const [l1Rows] = await pool.query(
          `SELECT COALESCE(SUM(a.score_approved), 0) AS total
           FROM applications a
           JOIN metrics m ON a.metric_id = m.id
           JOIN metric_categories mc2 ON m.category_id = mc2.id
           JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
           WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
             AND mc1.name = ? AND a.id != ?`,
          [user_id, semester_id, cat1_name, req.params.id]
        );
        const l1Used = parseFloat(l1Rows[0].total) || 0;
        const l1Cap = L1_CAPS[cat1_name];
        if (l1Cap !== undefined) {
          const l1Remain = Math.max(0, l1Cap - l1Used);
          if (finalScore > l1Remain) {
            warnings.push(`「${cat1_name}」已累计 ${l1Used} 分，大类上限 ${l1Cap} 分，本次最多可加 ${l1Remain} 分，已自动裁剪`);
            finalScore = l1Remain;
          }
        }
      }
    }

    await conn.query(
      'UPDATE applications SET status=?, score_approved=?, review_remark=?, reviewer_id=?, reviewed_at=NOW() WHERE id=?',
      [status, finalScore, review_remark, reviewer_id, req.params.id]
    );
    await conn.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
      [req.params.id, status, review_remark || null, reviewer_id]
    );
    await conn.commit();
    conn.release();
    res.json({ success: true, score_approved: finalScore, warnings });
    } catch (innerErr) {
      await conn.rollback().catch(() => {});
      conn.release();
      throw innerErr;
    }
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/applications/:id - 学生撤回（仅 pending 状态）
async function remove(req, res) {
  try {
    const [rows] = await pool.query('SELECT status, user_id FROM applications WHERE id=?', [req.params.id]);
    if (!rows.length) return res.status(404).json({ success: false, message: '记录不存在' });
    // 校验归属：只能撤回自己的申请（管理员可跳过）
    const isPrivilegedRole = ['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(req.user.role);
    if (!isPrivilegedRole && rows[0].user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: '权限不足' });
    }
    // 班委只能撤回本班学生的申请
    if (req.user.role === 'class_committee') {
      const [[appUser]] = await pool.query(
        'SELECT u.class_name FROM applications a JOIN users u ON a.user_id=u.id WHERE a.id=?', [req.params.id]
      );
      if (!appUser || appUser.class_name !== req.user.class_name) {
        return res.status(403).json({ success: false, message: '只能撤回本班学生的申请' });
      }
    }
    if (rows[0].status !== 'pending') return res.status(400).json({ success: false, message: '仅待审核的申请可撤回' });
    await pool.query('DELETE FROM application_logs WHERE application_id=?', [req.params.id]);
    await pool.query('DELETE FROM applications WHERE id=?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/applications/batch-review - 批量审核
async function batchReview(req, res) {
  try {
    const { ids, action, comment } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    if (!['approved', 'rejected'].includes(action)) {
      return res.status(400).json({ success: false, message: 'action 必须为 approved 或 rejected' });
    }
    const reviewer_id = req.user.id;
    let updated = 0;
    for (const id of ids) {
      const [rows] = await pool.query(
        'SELECT a.status, a.score_claimed, a.user_id, u.class_name, u.college_id FROM applications a JOIN users u ON a.user_id=u.id WHERE a.id=?',
        [id]
      );
      if (!rows.length || rows[0].status !== 'pending') continue;
      // 班委不能批量审核自己的申请
      if (req.user.role === 'class_committee' && String(rows[0].user_id) === String(reviewer_id)) continue;
      // 班委只能批量审核本班申请
      if (req.user.role === 'class_committee' && rows[0].class_name !== req.user.class_name) continue;
      // 院学工办只能批量审核本学院申请
      if (req.user.role === 'college_admin') {
        const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
        if (rows[0].college_id !== caller.college_id) continue;
      }
      const scoreApproved = action === 'approved' ? rows[0].score_claimed : null;
      await pool.query(
        'UPDATE applications SET status=?, score_approved=?, review_remark=?, reviewer_id=?, reviewed_at=NOW() WHERE id=?',
        [action, scoreApproved, comment || null, reviewer_id, id]
      );
      await pool.query(
        'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
        [id, action, comment || null, reviewer_id]
      );
      updated++;
    }
    res.json({ success: true, updated });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/applications/:id/logs - 申请时间线
async function getLogs(req, res) {
  try {
    // 行级权限：本人或 admin/class_committee
    const [appRows] = await pool.query('SELECT user_id FROM applications WHERE id=?', [req.params.id]);
    if (!appRows.length) return res.status(404).json({ success: false, message: '记录不存在' });
    const isOwner = String(appRows[0].user_id) === String(req.user.id);
    const isPrivileged = ['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(req.user.role);
    if (!isOwner && !isPrivileged) {
      return res.status(403).json({ success: false, message: '权限不足' });
    }
    const [rows] = await pool.query(
      `SELECT l.*, u.name AS operator_name
       FROM application_logs l
       LEFT JOIN users u ON l.operator_id = u.id
       WHERE l.application_id = ?
       ORDER BY l.created_at ASC`,
      [req.params.id]
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, get, create, review, remove, batchReview, getLogs };
