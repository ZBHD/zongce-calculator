const pool = require('../config/db');
const xss = require('xss');
const { recordAudit } = require('../services/auditLogger');

// 自定义 xss 配置：拦截 javascript: 等危险协议
const xssOptions = {
  whiteList: xss.getDefaultWhiteList(),
  onIgnoreTagAttr: (tag, name, value) => {
    // 拦截所有属性中的 javascript: 协议
    if (name === 'href' || name === 'src' || name === 'action' || name === 'background') {
      if (/^\s*javascript\s*:/i.test(value)) return '';
    }
    // 拦截 on* 事件处理器（xss 默认已过滤，双重保险）
    if (/^on/i.test(name)) return '';
  },
};

const VALID_TARGET_ROLES = ['all', 'student', 'class_committee', 'counselor', 'college_admin', 'school_admin', 'admin'];
const ALLOWED_TARGET_ROLES = {
  school_admin: ['all', 'student', 'class_committee', 'counselor', 'college_admin', 'school_admin'],
  college_admin: ['all', 'student', 'class_committee', 'counselor'],
  counselor: ['all', 'student', 'class_committee'],
  class_committee: ['all', 'student'],
};

// 解析逗号分隔的多值字段，兼容旧单值数据
function parseMulti(val) {
  if (!val) return [];
  return val.split(',').map(s => s.trim()).filter(Boolean);
}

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
        status ENUM('published','withdrawn') NOT NULL DEFAULT 'published',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const migrations = [
      `ALTER TABLE announcements ADD COLUMN starts_at DATETIME NULL`,
      `ALTER TABLE announcements ADD COLUMN target_role VARCHAR(200) NULL DEFAULT 'all'`,
      `ALTER TABLE announcements ADD COLUMN target_class TEXT NULL`,
      `ALTER TABLE announcements ADD COLUMN status ENUM('published','withdrawn') NOT NULL DEFAULT 'published'`,
    ];
    for (const sql of migrations) {
      try { await pool.query(sql); console.log('[announcements] 迁移成功:', sql.slice(0, 50)); }
      catch (e) { if (e.errno !== 1060) console.error('[announcements] 迁移失败:', e.message); }
    }
    // 扩展 target_role 字段长度以支持多值
    try {
      await pool.query(`ALTER TABLE announcements MODIFY COLUMN target_role VARCHAR(200) NULL DEFAULT 'all'`);
    } catch (e) { /* ignore */ }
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
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.class_name)) map.set(row.class_name, new Set());
    map.get(row.class_name).add(String(row.college_id));
  }
  return map;
}

function scopedClassKey(collegeId, className) {
  return `${collegeId == null ? '' : String(collegeId)}::${className}`;
}

async function getCounselorClassMap(counselorIds = []) {
  if (!counselorIds.length) return new Map();
  const placeholders = counselorIds.map(() => '?').join(',');
  const [rows] = await pool.query(
    `SELECT counselor_id, class_name, college_id
     FROM counselor_classes
     WHERE counselor_id IN (${placeholders})`,
    counselorIds
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(String(row.counselor_id))) map.set(String(row.counselor_id), new Set());
    map.get(String(row.counselor_id)).add(scopedClassKey(row.college_id, row.class_name));
  }
  return map;
}

// 多值 target_role 匹配：只要 viewerRole 命中任意一个目标角色即可见
function matchesTargetRole(targetRoleRaw, viewerRole) {
  const targets = parseMulti(targetRoleRaw);
  if (!targets.length || targets.includes('all')) return true;
  if (!viewerRole) return false;
  if (targets.includes(viewerRole)) return true;
  if (targets.includes('admin')) {
    return ['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(viewerRole);
  }
  return false;
}

function normalizeTargetRoles(targetRoles, callerRole) {
  if (!targetRoles || !targetRoles.length) {
    return [callerRole === 'school_admin' ? 'school_admin' : 'all'];
  }
  return targetRoles;
}

async function buildVisibilityContext(rows, viewerRole, viewerClass, viewerUserId, viewerCollegeId = '') {
  const counselorIds = [...new Set(
    rows
      .filter(row => row.creator_role === 'counselor')
      .map(row => row.created_by)
      .filter(Boolean)
  )];
  const counselorClassMap = await getCounselorClassMap(counselorIds);
  // college_admin / school_admin 不"管理"任何班级，强制为空 Set
  let viewerManagedClasses;
  if (viewerRole === 'counselor' && viewerUserId) {
    viewerManagedClasses = (await getCounselorClassMap([viewerUserId])).get(String(viewerUserId)) || new Set();
  } else if (viewerRole === 'college_admin' || viewerRole === 'school_admin') {
    viewerManagedClasses = new Set();
  } else {
    viewerManagedClasses = new Set(viewerClass ? [scopedClassKey(viewerCollegeId, viewerClass)] : []);
  }

  return { counselorClassMap, viewerManagedClasses };
}

function isAnnouncementVisible(row, viewerRole, viewerClass, viewerCollegeId, viewerUserId, context) {
  if (!matchesTargetRole(row.target_role, viewerRole)) return false;

  const isCreator = viewerUserId && String(row.created_by) === String(viewerUserId);
  if (isCreator) return true;

  // college_admin / school_admin 不可见辅导员或班委发布的公告
  if (viewerRole === 'college_admin' || viewerRole === 'school_admin') {
    if (row.creator_role === 'counselor' || row.creator_role === 'class_committee') return false;
  }

  // 校学工办不可见院学工办发布的公告
  if (viewerRole === 'school_admin' && row.creator_role === 'college_admin') {
    return false;
  }

  // 非校级管理员发布的公告必须校验学院归属一致，防止跨学院同名班级越权可见
  if (['college_admin', 'counselor', 'class_committee'].includes(row.creator_role)
    && row.creator_college_id != null
    && String(row.creator_college_id) !== String(viewerCollegeId || '')) {
    return false;
  }

  // 多值 target_class：只要 viewer 命中任意一个目标班级即可见
  const targetClasses = parseMulti(row.target_class);
  if (targetClasses.length) {
    if (viewerClass && targetClasses.includes(viewerClass)) return true;
    const viewerScopedKeys = new Set(
      targetClasses.map(cls => scopedClassKey(viewerCollegeId, cls))
    );
    if ([...context.viewerManagedClasses].some(key => viewerScopedKeys.has(key))) return true;
    return false;
  }

  if (row.creator_role === 'college_admin') {
    return !!viewerCollegeId && String(row.creator_college_id) === String(viewerCollegeId);
  }

  if (row.creator_role === 'counselor') {
    const managedClasses = context.counselorClassMap.get(String(row.created_by)) || new Set();
    return [...context.viewerManagedClasses].some(key => managedClasses.has(key));
  }

  if (row.creator_role === 'class_committee') {
    const visibleClass = row.creator_class_name;
    return !!visibleClass && context.viewerManagedClasses.has(scopedClassKey(row.creator_college_id, visibleClass));
  }

  return true;
}

async function list(req, res) {
  try {
    // 从 JWT token 获取用户身份（安全修复：不再信任前端参数）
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
              a.target_class, a.starts_at, a.expires_at, a.status, a.created_at, a.created_by,
              u.name AS creator_name, u.role AS creator_role,
              u.college_id AS creator_college_id, u.class_name AS creator_class_name
       FROM announcements a
       LEFT JOIN users u ON a.created_by = u.id
       WHERE a.status = 'published'
         AND (a.expires_at IS NULL OR a.expires_at > NOW())
         AND (a.starts_at IS NULL OR a.starts_at <= NOW())
       ORDER BY a.priority DESC, a.created_at DESC`
    );

    const visibilityContext = await buildVisibilityContext(rows, viewerRole, viewerClass, viewerUserId, viewerCollegeId);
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
              a.target_class, a.starts_at, a.expires_at, a.status, a.created_at, a.created_by,
              u.name AS creator_name, u.role AS creator_role,
              u.college_id AS creator_college_id, u.class_name AS creator_class_name
       FROM announcements a
       LEFT JOIN users u ON a.created_by = u.id
       ORDER BY a.created_at DESC`
    );

    const requestedStatus = ['published', 'withdrawn', 'expired', 'scheduled'].includes(String(req.query.status))
      ? String(req.query.status) : 'all';
    const now = Date.now();
    const statusFiltered = rows.filter(row => {
      if (requestedStatus === 'all') return true;
      if (requestedStatus === 'withdrawn') return row.status === 'withdrawn';
      if (requestedStatus === 'expired') return row.status === 'published' && row.expires_at && new Date(row.expires_at).getTime() <= now;
      if (requestedStatus === 'scheduled') return row.status === 'published' && row.starts_at && new Date(row.starts_at).getTime() > now;
      return row.status === 'published' && (!row.starts_at || new Date(row.starts_at).getTime() <= now) && (!row.expires_at || new Date(row.expires_at).getTime() > now);
    });
    const visibilityContext = await buildVisibilityContext(rows, viewerRole, viewerClass, viewerUserId, viewerCollegeId);
    // 校管承担全量审计职责；其他角色仍按其公告可见范围过滤。
    const data = viewerRole === 'school_admin'
      ? statusFiltered
      : statusFiltered.filter(row => isAnnouncementVisible(row, viewerRole, viewerClass, viewerCollegeId, viewerUserId, visibilityContext));

    res.json({ success: true, data });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

async function create(req, res) {
  const title = xss(String(req.body.title || '').trim(), { whiteList: {}, stripIgnoreTag: true });
  const content = xss(String(req.body.content || '').trim(), xssOptions);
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

    // 支持多值 target_role（数组或逗号字符串）
    const allowedRoles = ALLOWED_TARGET_ROLES[caller.role] || [];
    let rawTargetRoles = req.body.target_roles;
    if (!rawTargetRoles) {
      rawTargetRoles = req.body.target_role ? [req.body.target_role] : [];
    }
    if (!Array.isArray(rawTargetRoles)) rawTargetRoles = [rawTargetRoles];
    rawTargetRoles = rawTargetRoles.map(r => String(r).trim()).filter(Boolean);

    const targetRoles = normalizeTargetRoles(rawTargetRoles, caller.role);
    for (const tr of targetRoles) {
      if (!VALID_TARGET_ROLES.includes(tr) || !allowedRoles.includes(tr)) {
        return res.status(403).json({ success: false, message: `该角色不能向"${tr}"群体发布公告` });
      }
    }
    const targetRoleStr = targetRoles.join(',');

    // 支持多值 target_class（数组或逗号字符串）
    let rawTargetClasses = req.body.target_classes;
    if (!rawTargetClasses) {
      rawTargetClasses = req.body.target_class ? [req.body.target_class] : [];
    }
    if (!Array.isArray(rawTargetClasses)) rawTargetClasses = [rawTargetClasses];
    rawTargetClasses = rawTargetClasses.map(c => String(c).trim()).filter(Boolean);

    if (caller.role === 'class_committee') {
      const ownClass = caller.class_name;
      if (!ownClass) {
        return res.status(400).json({ success: false, message: '当前班委账号未绑定班级' });
      }
      if (rawTargetClasses.length && rawTargetClasses.some(c => c !== ownClass)) {
        return res.status(403).json({ success: false, message: '班委只能向本班发布公告' });
      }
      rawTargetClasses = [ownClass];
    }

    if (caller.role === 'counselor') {
      const counselorClassMap = await getCounselorClassMap([caller.id]);
      const managedClasses = counselorClassMap.get(String(caller.id)) || new Set();
      if (!managedClasses.size) {
        return res.status(400).json({ success: false, message: '当前辅导员未绑定班级，暂不能发布公告' });
      }
      if (rawTargetClasses.length && rawTargetClasses.some(c => !managedClasses.has(scopedClassKey(caller.college_id, c)))) {
        return res.status(403).json({ success: false, message: '辅导员只能向自己所带班级发布公告' });
      }
    }

    if (caller.role === 'college_admin' && rawTargetClasses.length) {
      const classCollegeMap = await getClassCollegeMap();
      for (const cls of rawTargetClasses) {
        const classColleges = classCollegeMap.get(cls);
        if (!classColleges || !classColleges.has(String(caller.college_id))) {
          return res.status(403).json({ success: false, message: `院学工办只能向本院班级发布公告（${cls}不属于本院）` });
        }
      }
    }

    const targetClassStr = rawTargetClasses.length ? rawTargetClasses.join(',') : null;

    const [result] = await pool.query(
      `INSERT INTO announcements
       (title, content, priority, created_by, starts_at, expires_at, target_role, target_class)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [title, content, priority, caller.id, starts_at, expires_at, targetRoleStr, targetClassStr]
    );

    await recordAudit('ANNOUNCEMENT_CREATED', req, { title, priority, targetRoles, targetClasses: rawTargetClasses }, { targetType: 'announcement', targetId: result.insertId });
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

async function remove(req, res) {
  try {
    const [[ann]] = await pool.query('SELECT id, created_by, status FROM announcements WHERE id=?', [req.params.id]);
    if (!ann) return res.status(404).json({ success: false, message: '公告不存在' });
    if (req.user.role !== 'school_admin' && String(ann.created_by) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: '只能撤回自己发布的公告' });
    }
    if (ann.status === 'withdrawn') return res.json({ success: true, data: { alreadyWithdrawn: true } });
    await pool.query("UPDATE announcements SET status='withdrawn' WHERE id = ?", [req.params.id]);
    await recordAudit('ANNOUNCEMENT_WITHDRAWN', req, { previousStatus: ann.status }, { targetType: 'announcement', targetId: ann.id });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, listAll, create, remove };
