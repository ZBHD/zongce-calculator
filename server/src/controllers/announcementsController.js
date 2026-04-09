const pool = require('../config/db');

const VALID_TARGET_ROLES = ['all', 'student', 'class_committee', 'counselor', 'college_admin', 'school_admin', 'admin'];
const ALLOWED_TARGET_ROLES = {
  school_admin: ['all', 'student', 'class_committee', 'counselor', 'college_admin', 'school_admin'],
  college_admin: ['all', 'student', 'class_committee', 'counselor'],
  counselor: ['all', 'student', 'class_committee'],
  class_committee: ['all', 'student'],
};

// 模块加载时自动建表 + 迁移新字段
async function initTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS announcements (
        id INT AUTO_INCREMENT PRIMARY KEY,
        title VARCHAR(100) NOT NULL,
        content TEXT NOT NULL,
        priority ENUM('normal','urgent') DEFAULT 'normal',
        created_by INT,
        expires_at DATETIME NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const migrations = [
      `ALTER TABLE announcements ADD COLUMN starts_at DATETIME NULL`,
      `ALTER TABLE announcements ADD COLUMN target_role VARCHAR(50) NULL DEFAULT 'all'`,
      `ALTER TABLE announcements ADD COLUMN target_class VARCHAR(100) NULL`,
    ];
    for (const sql of migrations) {
      try { await pool.query(sql); console.log('[announcements] 迁移成功:', sql.slice(0, 50)); }
      catch (e) { if (e.errno !== 1060) console.error('[announcements] 迁移失败:', e.message); }
    }
    console.log('[announcements] 表初始化完成');
  } catch (err) {
    console.error('[announcements] 建表失败:', err);
  }
}
initTable();

async function getUserById(id) {
  const [[user]] = await pool.query(
    'SELECT id, role, class_name, college_id FROM users WHERE id = ?',
    [id]
  );
  return user || null;
}

async function getClassCollegeMap() {
  const [rows] = await pool.query(
    `SELECT DISTINCT class_name, college_id
     FROM users
     WHERE class_name IS NOT NULL AND class_name != '' AND college_id IS NOT NULL`
  );
  return new Map(rows.map(row => [row.class_name, row.college_id]));
}

async function getCounselorClassMap(counselorIds = []) {
  if (!counselorIds.length) return new Map();
  const placeholders = counselorIds.map(() => '?').join(',');
  const [rows] = await pool.query(
    `SELECT counselor_id, class_name
     FROM counselor_classes
     WHERE counselor_id IN (${placeholders})`,
    counselorIds
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(String(row.counselor_id))) map.set(String(row.counselor_id), new Set());
    map.get(String(row.counselor_id)).add(row.class_name);
  }
  return map;
}

function matchesTargetRole(targetRole, viewerRole) {
  if (!viewerRole) return !targetRole || targetRole === 'all';
  if (!targetRole || targetRole === 'all') return true;
  if (targetRole === viewerRole) return true;
  if (targetRole === 'admin') {
    return ['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(viewerRole);
  }
  return false;
}

function normalizeTargetRole(targetRole, callerRole) {
  if (!targetRole || targetRole === 'admin') {
    return callerRole === 'school_admin' ? 'school_admin' : 'all';
  }
  return targetRole;
}

async function buildVisibilityContext(rows, viewerRole, viewerClass, viewerUserId) {
  const counselorIds = [...new Set(
    rows
      .filter(row => row.creator_role === 'counselor')
      .map(row => row.created_by)
      .filter(Boolean)
  )];
  const counselorClassMap = await getCounselorClassMap(counselorIds);
  const viewerManagedClasses = viewerRole === 'counselor' && viewerUserId
    ? (await getCounselorClassMap([viewerUserId])).get(String(viewerUserId)) || new Set()
    : new Set(viewerClass ? [viewerClass] : []);

  return { counselorClassMap, viewerManagedClasses };
}

function isAnnouncementVisible(row, viewerRole, viewerClass, viewerCollegeId, viewerUserId, context) {
  if (!matchesTargetRole(row.target_role, viewerRole)) return false;

  const isCreator = viewerUserId && String(row.created_by) === String(viewerUserId);
  if (isCreator) return true;

  if (row.target_class) {
    if (viewerClass === row.target_class) return true;
    if (context.viewerManagedClasses.has(row.target_class)) return true;
    return false;
  }

  if (row.creator_role === 'college_admin') {
    return !!viewerCollegeId && String(row.creator_college_id) === String(viewerCollegeId);
  }

  if (row.creator_role === 'counselor') {
    const managedClasses = context.counselorClassMap.get(String(row.created_by)) || new Set();
    return [...context.viewerManagedClasses].some(cls => managedClasses.has(cls));
  }

  if (row.creator_role === 'class_committee') {
    const visibleClass = row.creator_class_name;
    return !!visibleClass && context.viewerManagedClasses.has(visibleClass);
  }

  return true;
}

async function list(req, res) {
  try {
    const viewerRole = req.query.role || '';
    const viewerClass = req.query.class || '';
    const viewerCollegeId = req.query.college_id ? String(req.query.college_id) : '';
    const viewerUserId = req.query.user_id ? String(req.query.user_id) : '';

    const [rows] = await pool.query(
      `SELECT a.id, a.title, a.content, a.priority,
              COALESCE(a.target_role, 'all') AS target_role,
              a.target_class, a.starts_at, a.expires_at, a.created_at, a.created_by,
              u.name AS creator_name, u.role AS creator_role,
              u.college_id AS creator_college_id, u.class_name AS creator_class_name
       FROM announcements a
       LEFT JOIN users u ON a.created_by = u.id
       WHERE (a.expires_at IS NULL OR a.expires_at > NOW())
         AND (a.starts_at IS NULL OR a.starts_at <= NOW())
       ORDER BY a.priority DESC, a.created_at DESC`
    );

    const visibilityContext = await buildVisibilityContext(rows, viewerRole, viewerClass, viewerUserId);
    const data = rows.filter(row =>
      isAnnouncementVisible(row, viewerRole, viewerClass, viewerCollegeId, viewerUserId, visibilityContext)
    );

    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

async function listAll(req, res) {
  try {
    const viewerUser = await getUserById(req.user.id);
    if (!viewerUser) {
      return res.status(401).json({ success: false, message: '用户不存在或登录已失效' });
    }

    const viewerRole = viewerUser.role || '';
    const viewerClass = viewerUser.class_name || '';
    const viewerCollegeId = viewerUser.college_id ? String(viewerUser.college_id) : '';
    const viewerUserId = String(viewerUser.id);

    const [rows] = await pool.query(
      `SELECT a.id, a.title, a.content, a.priority,
              COALESCE(a.target_role, 'all') AS target_role,
              a.target_class, a.starts_at, a.expires_at, a.created_at, a.created_by,
              u.name AS creator_name, u.role AS creator_role,
              u.college_id AS creator_college_id, u.class_name AS creator_class_name
       FROM announcements a
       LEFT JOIN users u ON a.created_by = u.id
       ORDER BY a.created_at DESC`
    );

    const visibilityContext = await buildVisibilityContext(rows, viewerRole, viewerClass, viewerUserId);
    const data = rows.filter(row =>
      isAnnouncementVisible(row, viewerRole, viewerClass, viewerCollegeId, viewerUserId, visibilityContext)
    );

    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

async function create(req, res) {
  const title = String(req.body.title || '').trim();
  const content = String(req.body.content || '').trim();
  const priority = req.body.priority === 'urgent' ? 'urgent' : 'normal';
  const starts_at = req.body.starts_at || null;
  const expires_at = req.body.expires_at || null;

  if (!title || !content) {
    return res.status(400).json({ success: false, message: '标题和内容不能为空' });
  }

  try {
    const caller = await getUserById(req.user.id);
    if (!caller) {
      return res.status(401).json({ success: false, message: '用户不存在或登录已失效' });
    }

    const targetRole = normalizeTargetRole(req.body.target_role, caller.role);
    const allowedRoles = ALLOWED_TARGET_ROLES[caller.role] || [];
    if (!VALID_TARGET_ROLES.includes(targetRole) || !allowedRoles.includes(targetRole)) {
      return res.status(403).json({ success: false, message: '该角色不能向所选群体发布公告' });
    }

    const rawTargetClass = String(req.body.target_class || '').trim();
    let normalizedTargetClass = rawTargetClass || null;

    if (caller.role === 'class_committee') {
      const ownClass = caller.class_name || req.user.class_name;
      if (!ownClass) {
        return res.status(400).json({ success: false, message: '当前班委账号未绑定班级' });
      }
      if (rawTargetClass && rawTargetClass !== ownClass) {
        return res.status(403).json({ success: false, message: '班委只能向本班发布公告' });
      }
      normalizedTargetClass = ownClass;
    }

    if (caller.role === 'counselor') {
      const counselorClassMap = await getCounselorClassMap([caller.id]);
      const managedClasses = counselorClassMap.get(String(caller.id)) || new Set();
      if (!managedClasses.size) {
        return res.status(400).json({ success: false, message: '当前辅导员未绑定班级，暂不能发布公告' });
      }
      if (rawTargetClass && !managedClasses.has(rawTargetClass)) {
        return res.status(403).json({ success: false, message: '辅导员只能向自己所带班级发布公告' });
      }
    }

    if (caller.role === 'college_admin' && rawTargetClass) {
      const classCollegeMap = await getClassCollegeMap();
      const classCollegeId = classCollegeMap.get(rawTargetClass);
      if (!classCollegeId || String(classCollegeId) !== String(caller.college_id)) {
        return res.status(403).json({ success: false, message: '院学工办只能向本院班级发布公告' });
      }
    }

    await pool.query(
      `INSERT INTO announcements
       (title, content, priority, created_by, starts_at, expires_at, target_role, target_class)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title,
        content,
        priority,
        caller.id,
        starts_at,
        expires_at,
        targetRole,
        normalizedTargetClass,
      ]
    );

    res.status(201).json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

async function remove(req, res) {
  try {
    const [[ann]] = await pool.query('SELECT created_by FROM announcements WHERE id=?', [req.params.id]);
    if (!ann) return res.status(404).json({ success: false, message: '公告不存在' });
    if (req.user.role !== 'school_admin' && String(ann.created_by) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: '只能删除自己发布的公告' });
    }
    await pool.query('DELETE FROM announcements WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, listAll, create, remove };
