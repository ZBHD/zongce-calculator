const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const ExcelJS = require('exceljs');
const { validateInitialPassword } = require('../services/passwordPolicy');
const { revokeAllSessions } = require('../services/sessionRevocation');
const {
  VALID_ROLES,
  MANAGEABLE_ROLES,
  MAX_BATCH_SIZE,
  queueUserAudit,
  parseUserPagination,
  normalizeIds,
  canManageRole,
  canAccessUser,
  validCollegeId,
  validText,
  getCallerRow,
  getCounselorScopes,
  counselorOwnsClass,
  getTargetRows,
  allTargetsInCallerScope,
  classConflictsWithOtherCollege,
} = require('../services/userScopeService');

// GET /api/users - 列表（支持筛选和分页）
async function list(req, res) {
  try {
    const { role, class_name, keyword, grade, archived = '0', page = 1, pageSize = 20 } = req.query;
    const pagination = parseUserPagination(page, pageSize);
    if (!pagination.ok) {
      return res.status(400).json({ success: false, message: '分页参数无效（page 需为正整数，pageSize 最大100）' });
    }
    if (!['0', '1', 0, 1].includes(archived)) {
      return res.status(400).json({ success: false, message: 'archived 参数无效' });
    }
    if (role !== undefined && !VALID_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: '无效的角色值' });
    }
    const conditions = [];
    const values = [];

    // 归档过滤
    conditions.push('is_archived = ?');
    values.push(archived === '1' ? 1 : 0);

    // 数据范围过滤：根据操作者角色限制可见数据
    const callerRole = req.user.role;
    if (callerRole === 'class_committee') {
      // 班委只能看本班，从数据库重查防止旧 token 中 class_name 过期
      const [[caller]] = await pool.query('SELECT class_name, college_id FROM users WHERE id=?', [req.user.id]);
      const className = caller?.class_name ?? req.user.class_name;
      conditions.push('class_name = ?'); values.push(className);
      const collegeId = caller?.college_id ?? req.user.college_id;
      if (collegeId != null) { conditions.push('college_id = ?'); values.push(collegeId); }
    } else if (callerRole === 'counselor') {
      // 辅导员只能看管辖班级（从 counselor_classes 关联表查）
      const [ccRows] = await pool.query(
        'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id = ?', [req.user.id]
      );
      if (!ccRows.length) return res.json({ success: true, data: [], total: 0, page: pagination.page, pageSize: pagination.pageSize });
      const scopes = ccRows
        .filter(row => row.college_id != null)
        .map(() => '(class_name=? AND college_id=?)').join(' OR ');
      if (!scopes) return res.json({ success: true, data: [], total: 0, page: pagination.page, pageSize: pagination.pageSize });
      conditions.push(`(${scopes})`);
      for (const row of ccRows) {
        if (row.college_id != null) values.push(row.class_name, row.college_id);
      }
      conditions.push('role IN (?, ?)');
      values.push('student', 'class_committee');
    } else if (callerRole === 'college_admin') {
      // 从数据库重查，防止旧 token 中 college_id 缺失
      const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
      const colId = caller?.college_id ?? req.user.college_id;
      conditions.push('college_id = ?'); values.push(colId);
      // 院学工办只能看到本院的学生、班委、辅导员（不能看到其他管理员）
      conditions.push('role IN (?, ?, ?)'); values.push('student', 'class_committee', 'counselor');
    }
    // school_admin 不加范围限制，可看全部

    if (role) { conditions.push('role = ?'); values.push(role); }
    if (class_name) { conditions.push('class_name LIKE ?'); values.push(`%${class_name}%`); }
    if (grade) { conditions.push('class_name LIKE ?'); values.push(`${grade}级%`); }
    if (keyword) { conditions.push('(name LIKE ? OR student_id LIKE ?)'); values.push(`%${keyword}%`, `%${keyword}%`); }
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const offset = (pagination.page - 1) * pagination.pageSize;
    const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM users ${where}`, values);
    const [rows] = await pool.query(
      `SELECT id, student_id, name, role, class_name, college_id, is_archived, created_at FROM users ${where} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...values, pagination.pageSize, offset]
    );
    res.json({ success: true, data: rows, total, page: pagination.page, pageSize: pagination.pageSize });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/users/:id
async function get(req, res) {
  try {
    const [rows] = await pool.query(
      'SELECT id, student_id, name, role, class_name, college_id, created_at FROM users WHERE id = ?',
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '用户不存在' });
    const target = rows[0];
    const caller = await getCallerRow(req.user.id) || req.user;
    let counselorClasses = [];
    if (caller.role === 'counselor') {
      const [rowsForCounselor] = await pool.query(
        'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [caller.id]
      );
      counselorClasses = rowsForCounselor;
    }
    if (!canAccessUser(caller, target, counselorClasses)
      || (caller.role === 'college_admin'
        && String(target.id) !== String(caller.id)
        && !['student', 'class_committee', 'counselor'].includes(target.role))
      || (caller.role === 'counselor'
        && String(target.id) !== String(caller.id)
        && !['student', 'class_committee'].includes(target.role))) {
      return res.status(403).json({ success: false, message: '权限不足' });
    }
    res.json({ success: true, data: target });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/users - 创建用户（密码 bcrypt 哈希）
async function create(req, res) {
  try {
    const { student_id, name, role = 'student', class_name, password } = req.body;
    const caller = await getCallerRow(req.user.id) || req.user;
    if (!canManageRole(caller.role, role)) {
      return res.status(403).json({ success: false, message: '无权创建该角色用户' });
    }
    if (!validText(student_id, 20) || !validText(name, 50) || !validateInitialPassword(password).ok) {
      return res.status(400).json({ success: false, message: '学号、姓名或密码格式无效' });
    }
    if (class_name !== undefined && class_name !== null && !validText(class_name, 50)) {
      return res.status(400).json({ success: false, message: '班级名称格式无效' });
    }
    if (!validCollegeId(req.body.college_id)) {
      return res.status(400).json({ success: false, message: '学院ID格式无效' });
    }
    const requestedCollegeId = req.body.college_id === undefined || req.body.college_id === null || req.body.college_id === ''
      ? null : Number(req.body.college_id);
    const college_id = ['college_admin', 'counselor'].includes(caller.role) ? caller.college_id : requestedCollegeId;
    if (['college_admin', 'counselor'].includes(caller.role) && (college_id === null || college_id === undefined)) {
      return res.status(403).json({ success: false, message: '当前账号未绑定学院' });
    }
    // 未绑定学院的院学工办账号是跨租户越权的前提条件：college_id 为 NULL 时，
    // metricsController 的批量权限判定会因「无学院信息」而放行，从而能改动全校指标。
    // 在这里挡住根因，而不是只在下游逐个补校验。
    if (role === 'college_admin' && (college_id === null || college_id === undefined)) {
      return res.status(400).json({ success: false, message: '院学工办账号必须指定所属学院' });
    }
    if (['college_admin', 'counselor'].includes(caller.role)
      && requestedCollegeId !== null && requestedCollegeId !== caller.college_id) {
      return res.status(403).json({ success: false, message: '只能创建本学院用户' });
    }
    if (caller.role === 'college_admin' && await classConflictsWithOtherCollege(class_name, college_id)) {
      return res.status(403).json({ success: false, message: '班级不属于本学院' });
    }
    if (caller.role === 'counselor') {
      const scopes = await getCounselorScopes(caller.id);
      if (!counselorOwnsClass(caller, class_name, scopes)) {
        return res.status(403).json({ success: false, message: '只能创建管辖班级的学生' });
      }
    }
    const hashed = await bcrypt.hash(password, 10);
    const [result] = await pool.query(
      'INSERT INTO users (student_id, name, role, class_name, college_id, password) VALUES (?, ?, ?, ?, ?, ?)',
      [student_id, name, role, class_name, college_id, hashed]
    );
    queueUserAudit('user.created', req, {
      student_id: String(student_id).slice(0, 64), role, class_name: class_name || null,
    }, { targetType: 'user', targetId: result.insertId, tenantId: college_id });
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, message: '学号已存在' });
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/:id - 更新用户（密码如传入则哈希）
async function update(req, res) {
  try {
    const caller = await getCallerRow(req.user.id) || req.user;
    const [[target]] = await pool.query(
      'SELECT id, role, college_id, class_name FROM users WHERE id=?', [req.params.id]
    );
    if (!target) return res.status(404).json({ success: false, message: '用户不存在' });
    const counselorClasses = caller.role === 'counselor' ? await getCounselorScopes(caller.id) : [];
    // 范围 + 账号类型双重校验。类型校验直接取 MANAGEABLE_ROLES，与「可创建角色」
    // 共用同一张矩阵；否则会出现「不能创建学生、却能改学生密码」这种漏洞。
    const manageableForCaller = MANAGEABLE_ROLES[caller.role];
    const isSelf = String(target.id) === String(req.user.id);
    if (!canAccessUser(caller, target, counselorClasses)
      || (!isSelf && (!manageableForCaller || !manageableForCaller.has(target.role)))) {
      return res.status(403).json({ success: false, message: '只能修改管辖范围内用户' });
    }
    const { name, role, class_name, password, is_first_login, college_id } = req.body;
    const fields = [];
    const values = [];
    let resetSessionsFor = null;
    if (name !== undefined) {
      if (!validText(name, 50)) return res.status(400).json({ success: false, message: '姓名格式无效' });
      fields.push('name = ?'); values.push(name);
    }
    if (role !== undefined) {
      if (!VALID_ROLES.includes(role)) {
        return res.status(400).json({ success: false, message: '无效的角色值' });
      }
      if (!canManageRole(caller.role, role)) {
        return res.status(403).json({ success: false, message: '无权设置该角色' });
      }
      fields.push('role = ?'); values.push(role);
    }
    if (class_name !== undefined) {
      if (class_name !== null && !validText(class_name, 50)) {
        return res.status(400).json({ success: false, message: '班级名称格式无效' });
      }
      if (caller.role === 'college_admin' && await classConflictsWithOtherCollege(class_name, caller.college_id)) {
        return res.status(403).json({ success: false, message: '班级不属于本学院' });
      }
      if (caller.role === 'counselor'
        && !counselorOwnsClass(caller, class_name, counselorClasses)) {
        return res.status(403).json({ success: false, message: '只能设置管辖班级' });
      }
      fields.push('class_name = ?'); values.push(class_name);
    }
    if (college_id !== undefined) {
      if (!validCollegeId(college_id)) return res.status(400).json({ success: false, message: '学院ID格式无效' });
      const normalizedCollegeId = college_id === null || college_id === '' ? null : Number(college_id);
      if (['college_admin', 'counselor'].includes(caller.role) && normalizedCollegeId !== caller.college_id) {
        return res.status(403).json({ success: false, message: '只能设置本学院归属' });
      }
      fields.push('college_id = ?'); values.push(normalizedCollegeId);
    }
    const resultingRole = role !== undefined ? role : target.role;
    const resultingCollegeId = college_id !== undefined
      ? (college_id === null || college_id === '' ? null : Number(college_id))
      : target.college_id;
    if (resultingRole === 'college_admin' && (resultingCollegeId === null || resultingCollegeId === undefined)) {
      return res.status(400).json({ success: false, message: '院学工办账号必须绑定学院' });
    }
    if (password !== undefined) {
      if (!validateInitialPassword(password).ok) {
        return res.status(400).json({ success: false, message: '密码格式无效' });
      }
      const hashed = await bcrypt.hash(password, 10);
      fields.push('password = ?'); values.push(hashed);
      // 管理员替他人设定的密码属于「下发口令」：必须让它在下次登录时被强制改掉，
      // 否则弱口令会永久生效（原先只给 school_admin 留了单独改 is_first_login 的口子，
      // 普通重置不设它）。同时注销该账号的所有在线会话——重置密码的典型前提就是
      // 账号疑似被盗用。改自己的密码走 /auth/change-password，那里是强策略且不置位。
      if (!isSelf) {
        fields.push('is_first_login = ?'); values.push(1);
        resetSessionsFor = target.id;
      }
    }
    if (is_first_login !== undefined) {
      if (caller.role !== 'school_admin' || ![0, 1, true, false].includes(is_first_login)) {
        return res.status(403).json({ success: false, message: '无权修改此字段' });
      }
      fields.push('is_first_login = ?'); values.push(is_first_login ? 1 : 0);
    }
    if (!fields.length) return res.status(400).json({ success: false, message: '无更新字段' });
    values.push(req.params.id);
    await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
    // 重置口令后连同该账号的在其它设备上的会话一起注销（见上面的 is_first_login 说明）
    if (resetSessionsFor) await revokeAllSessions(resetSessionsFor, req.user.id);
    queueUserAudit('user.updated', req, { fields: fields.map(field => field.split(' ')[0]) }, {
      targetType: 'user', targetId: req.params.id,
      beforeState: { role: target.role, college_id: target.college_id, class_name: target.class_name },
      afterState: { fields: fields.map(field => field.split(' ')[0]) },
    });
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/users/:id（若有申报记录则拒绝）
async function remove(req, res) {
  let conn;
  try {
    const caller = await getCallerRow(req.user.id) || req.user;
    const [[target]] = await pool.query(
      'SELECT id, role, college_id, class_name FROM users WHERE id=?', [req.params.id]
    );
    if (!target) return res.status(404).json({ success: false, message: '用户不存在' });
    const counselorClasses = caller.role === 'counselor' ? await getCounselorScopes(caller.id) : [];
    // 同 update：范围 + 账号类型双重校验。删除不允许作用于自己，故这里不放开 isSelf。
    const manageableForCaller = MANAGEABLE_ROLES[caller.role];
    if (!canAccessUser(caller, target, counselorClasses)
      || !manageableForCaller || !manageableForCaller.has(target.role)) {
      return res.status(403).json({ success: false, message: '只能删除管辖范围内用户' });
    }
    if (String(target.id) === String(caller.id)) {
      return res.status(400).json({ success: false, message: '不能删除当前登录账号' });
    }
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[lockedTarget]] = await conn.query(
      'SELECT id FROM users WHERE id=? FOR UPDATE', [req.params.id]
    );
    if (!lockedTarget) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: '用户不存在' });
    }
    const [[{ cnt }]] = await conn.query(
      'SELECT COUNT(*) AS cnt FROM applications WHERE user_id = ?', [req.params.id]
    );
    if (cnt > 0) {
      await conn.rollback();
      return res.status(400).json({ success: false, message: '该用户有申报记录，无法删除' });
    }
    await conn.query('DELETE FROM users WHERE id = ?', [req.params.id]);
    await conn.commit();
    queueUserAudit('user.deleted', req, {
      role: target.role, college_id: target.college_id, class_name: target.class_name,
    }, { targetType: 'user', targetId: req.params.id, beforeState: target });
    res.json({ success: true });
  } catch (e) {
    if (conn) {
      try { await conn.rollback(); } catch (_) { /* preserve original error */ }
    }
    res.status(500).json({ success: false, message: e.message });
  } finally {
    if (conn) conn.release();
  }
}

// POST /api/users/batch - 批量导入
async function batchImport(req, res) {
  const { users } = req.body;
  if (!Array.isArray(users) || users.length === 0) {
    return res.status(400).json({ success: false, message: 'users 数组不能为空' });
  }
  if (users.length > MAX_BATCH_SIZE) {
    return res.status(400).json({ success: false, message: '单次批量导入不能超过500条' });
  }
  const caller = await getCallerRow(req.user.id) || req.user;
  if (!MANAGEABLE_ROLES[caller.role]) {
    return res.status(403).json({ success: false, message: '无权导入用户' });
  }
  if (['college_admin', 'counselor'].includes(caller.role)
    && (caller.college_id === null || caller.college_id === undefined)) {
    return res.status(403).json({ success: false, message: '当前账号未绑定学院' });
  }
  const counselorScopes = caller.role === 'counselor' ? await getCounselorScopes(caller.id) : [];
  let created = 0, skipped = 0;
  const errors = [];
  for (const u of users) {
    if (!u || typeof u !== 'object' || Array.isArray(u)) {
      errors.push({ reason: '用户记录格式无效' });
      continue;
    }
    const { student_id, name, role = 'student', class_name, password } = u;
    const requestedCollegeId = u.college_id === undefined || u.college_id === null || u.college_id === ''
      ? null : Number(u.college_id);
    const college_id = ['college_admin', 'counselor'].includes(caller.role) ? caller.college_id : requestedCollegeId;
    if (!validText(student_id, 20) || !validText(name, 50) || !validateInitialPassword(password).ok) {
      errors.push({ student_id, reason: '学号、姓名、密码不能为空' });
      continue;
    }
    if (class_name !== undefined && class_name !== null && !validText(class_name, 50)) {
      errors.push({ student_id, reason: '班级名称格式无效' });
      continue;
    }
    if (!validCollegeId(u.college_id)) {
      errors.push({ student_id, reason: '学院ID格式无效' });
      continue;
    }
    // 角色白名单与 canManageRole 共用同一张矩阵，避免两处规则各自漂移
    if (!canManageRole(caller.role, role)) {
      errors.push({ student_id, reason: `无权创建角色为 ${role} 的用户` });
      continue;
    }
    if (role === 'college_admin' && (college_id === null || college_id === undefined)) {
      errors.push({ student_id, reason: '院学工办账号必须指定所属学院' });
      continue;
    }
    if (['college_admin', 'counselor'].includes(caller.role)
      && requestedCollegeId !== null && requestedCollegeId !== caller.college_id) {
      errors.push({ student_id, reason: '只能导入本学院用户' });
      continue;
    }
    if (caller.role === 'college_admin' && await classConflictsWithOtherCollege(class_name, college_id)) {
      errors.push({ student_id, reason: '班级不属于本学院' });
      continue;
    }
    if (caller.role === 'counselor' && !counselorOwnsClass(caller, class_name, counselorScopes)) {
      errors.push({ student_id, reason: '班级不在辅导员管辖范围内' });
      continue;
    }
    try {
      const hashed = await bcrypt.hash(password, 10);
      await pool.query(
        'INSERT INTO users (student_id, name, role, class_name, college_id, password) VALUES (?, ?, ?, ?, ?, ?)',
        [student_id, name, role, class_name, college_id, hashed]
      );
      created++;
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') { skipped++; }
      else { errors.push({ student_id, reason: e.message }); }
    }
  }
  queueUserAudit('user.batch_imported', req, {
    created, skipped, error_count: errors.length,
  }, { targetType: 'user_batch' });
  res.json({ success: true, created, skipped, errors });
}

// GET /api/users/classes
async function getClasses(req, res) {
  try {
    const caller = await getCallerRow(req.user.id) || req.user;
    const callerRole = caller.role;
    let sql = 'SELECT DISTINCT u.class_name FROM users u WHERE u.class_name IS NOT NULL AND u.class_name != \'\'';
    const values = [];
    if (callerRole === 'college_admin') {
      const colId = caller.college_id;
      sql += ' AND u.college_id = ?';
      values.push(colId);
    } else if (callerRole === 'counselor') {
      const [ccRows] = await pool.query(
        'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id = ?', [req.user.id]
      );
      if (!ccRows.length) return res.json({ success: true, data: [] });
      const scopes = ccRows
        .filter(row => row.college_id != null)
        .map(() => '(u.class_name=? AND u.college_id=?)').join(' OR ');
      if (!scopes) return res.json({ success: true, data: [] });
      sql += ` AND (${scopes})`;
      for (const row of ccRows) {
        if (row.college_id != null) values.push(row.class_name, row.college_id);
      }
    } else if (callerRole === 'school_admin') {
      // School administrators can use the full class filter scope.
    } else if (callerRole === 'class_committee') {
      sql += ' AND u.class_name = ?';
      values.push(caller.class_name);
      if (caller.college_id != null) { sql += ' AND u.college_id = ?'; values.push(caller.college_id); }
    } else {
      // student 等其他角色只返回自己班级
      if (caller.class_name) {
        sql += ' AND u.class_name = ?';
        values.push(caller.class_name);
      } else {
        return res.json({ success: true, data: [] });
      }
    }
    sql += ' ORDER BY class_name ASC';
    const [rows] = await pool.query(sql, values);
    res.json({ success: true, data: rows.map(r => r.class_name) });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/batch-update - 批量修改角色/班级
async function batchUpdate(req, res) {
  try {
    const { ids, role, class_name } = req.body;
    const normalized = normalizeIds(ids);
    if (!normalized.ok) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    if (role === undefined && class_name === undefined) {
      return res.status(400).json({ success: false, message: '至少提供 role 或 class_name 之一' });
    }
    if (role !== undefined && !VALID_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: '无效的角色值' });
    }
    if (class_name !== undefined && class_name !== null && !validText(class_name, 50)) {
      return res.status(400).json({ success: false, message: '班级名称格式无效' });
    }
    const caller = await getCallerRow(req.user.id) || req.user;
    if (role !== undefined && !canManageRole(caller.role, role)) {
      return res.status(403).json({ success: false, message: '无权设置该角色' });
    }
    const counselorScopes = caller.role === 'counselor' ? await getCounselorScopes(caller.id) : [];
    const targets = await getTargetRows(normalized.ids);
    if (targets.length !== normalized.ids.length || !allTargetsInCallerScope(caller, targets, counselorScopes)) {
      return res.status(403).json({ success: false, message: '只能批量操作管辖范围内用户' });
    }
    if (role === 'college_admin' && targets.some(t => t.college_id === null || t.college_id === undefined)) {
      return res.status(400).json({ success: false, message: '院学工办账号必须绑定学院，无法将未绑定学院的用户设为院学工办' });
    }
    if (caller.role === 'college_admin' && class_name !== undefined
      && await classConflictsWithOtherCollege(class_name, caller.college_id)) {
      return res.status(403).json({ success: false, message: '班级不属于本学院' });
    }
    if (caller.role === 'counselor' && class_name !== undefined
      && !counselorOwnsClass(caller, class_name, counselorScopes)) {
      return res.status(403).json({ success: false, message: '只能设置管辖班级' });
    }
    const fields = [];
    const values = [];
    if (role !== undefined) { fields.push('role = ?'); values.push(role); }
    if (class_name !== undefined) { fields.push('class_name = ?'); values.push(class_name); }
    const placeholders = normalized.ids.map(() => '?').join(',');
    const [result] = await pool.query(
      `UPDATE users SET ${fields.join(', ')} WHERE id IN (${placeholders})`,
      [...values, ...normalized.ids]
    );
    queueUserAudit('user.batch_updated', req, {
      ids: normalized.ids, fields: fields.map(field => field.split(' ')[0]), affected: result.affectedRows,
    }, { targetType: 'user_batch', targetId: normalized.ids.join(',') });
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/batch-archive - 批量归档
async function batchArchive(req, res) {
  try {
    const { ids } = req.body;
    const normalized = normalizeIds(ids);
    if (!normalized.ok) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    const caller = await getCallerRow(req.user.id) || req.user;
    const targets = await getTargetRows(normalized.ids);
    const counselorScopes = caller.role === 'counselor' ? await getCounselorScopes(caller.id) : [];
    if (targets.length !== normalized.ids.length || !allTargetsInCallerScope(caller, targets, counselorScopes)) {
      return res.status(403).json({ success: false, message: '只能批量操作管辖范围内用户' });
    }
    if (targets.some(target => String(target.id) === String(caller.id))) {
      return res.status(400).json({ success: false, message: '不能归档当前登录账号' });
    }
    const placeholders = normalized.ids.map(() => '?').join(',');
    const [result] = await pool.query(
      `UPDATE users SET is_archived = 1 WHERE id IN (${placeholders})`,
      normalized.ids
    );
    queueUserAudit('user.batch_archived', req, {
      ids: normalized.ids, affected: result.affectedRows,
    }, { targetType: 'user_batch', targetId: normalized.ids.join(',') });
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// PUT /api/users/batch-restore - 批量恢复
async function batchRestore(req, res) {
  try {
    const { ids } = req.body;
    const normalized = normalizeIds(ids);
    if (!normalized.ok) {
      return res.status(400).json({ success: false, message: 'ids 不能为空' });
    }
    const caller = await getCallerRow(req.user.id) || req.user;
    const targets = await getTargetRows(normalized.ids);
    const counselorScopes = caller.role === 'counselor' ? await getCounselorScopes(caller.id) : [];
    if (targets.length !== normalized.ids.length || !allTargetsInCallerScope(caller, targets, counselorScopes)) {
      return res.status(403).json({ success: false, message: '只能批量操作管辖范围内用户' });
    }
    const placeholders = normalized.ids.map(() => '?').join(',');
    const [result] = await pool.query(
      `UPDATE users SET is_archived = 0 WHERE id IN (${placeholders})`,
      normalized.ids
    );
    queueUserAudit('user.batch_restored', req, {
      ids: normalized.ids, affected: result.affectedRows,
    }, { targetType: 'user_batch', targetId: normalized.ids.join(',') });
    res.json({ success: true, affected: result.affectedRows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

const MAX_EXCEL_PARSE_ROWS = 5000;

function extractCellText(value) {
  if (value == null) return '';
  if (typeof value === 'object') {
    if (Array.isArray(value.richText)) {
      return value.richText.map(item => (item && item.text ? String(item.text) : '')).join('').trim();
    }
    if ('result' in value) return extractCellText(value.result);
    if (typeof value.text === 'string') return value.text.trim();
  }
  return String(value).trim();
}

// POST /api/users/batch-parse - 服务端解析用户批量导入 Excel（替代前端 SheetJS）
async function parseBatchExcel(req, res) {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ success: false, message: '请上传 Excel 文件' });
  }
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(req.file.buffer);
    const users = [];
    let exceeded = false;

    for (const sheet of workbook.worksheets) {
      if (exceeded) break;
      if (!sheet || sheet.rowCount <= 1) continue;
      sheet.eachRow((row, rowNumber) => {
        if (exceeded || rowNumber <= 1) return;
        let maxNonEmptyCol = 0;
        row.eachCell({ includeEmpty: false }, (_cell, colNumber) => {
          if (colNumber > maxNonEmptyCol) maxNonEmptyCol = colNumber;
        });
        const maxCol = Math.max(row.cellCount || 0, maxNonEmptyCol);
        const studentId = extractCellText(row.getCell(1).value);
        if (!studentId || maxCol < 4) return;

        if (users.length >= MAX_EXCEL_PARSE_ROWS) {
          exceeded = true;
          return;
        }

        const nameVal = extractCellText(row.getCell(2).value);
        const roleVal = extractCellText(row.getCell(3).value);
        const classVal = extractCellText(row.getCell(4).value);
        const collegeRaw = extractCellText(row.getCell(5).value);
        const passwordVal = extractCellText(row.getCell(6).value);
        const parsedCollege = collegeRaw ? Number(collegeRaw) : null;

        users.push({
          student_id: studentId,
          name: nameVal,
          role: roleVal || 'student',
          class_name: classVal,
          college_id: Number.isFinite(parsedCollege) && parsedCollege > 0 ? parsedCollege : null,
          password: passwordVal || '123456',
        });
      });
    }

    if (exceeded) {
      return res.status(400).json({ success: false, message: `单次解析最多支持 ${MAX_EXCEL_PARSE_ROWS} 条记录` });
    }

    return res.json({
      success: true,
      data: {
        users,
        preview: [
          ['学号', '姓名', '角色', '班级', '学院ID', '密码'],
          ...users.slice(0, 5),
        ],
      },
    });
  } catch (e) {
    return res.status(400).json({ success: false, message: 'Excel 文件解析失败，请确认文件未损坏' });
  }
}

module.exports = {
  list, get, create, update, remove, batchImport, parseBatchExcel, getClasses, batchUpdate, batchArchive, batchRestore,
  normalizeIds, parseUserPagination, canAccessUser, canManageRole,
};
