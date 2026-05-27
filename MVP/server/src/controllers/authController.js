const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { masterPool, assignSlot, initSlotTables } = require('../config/dbManager');
const { sendVerificationEmail } = require('../services/emailService');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES = '7d';

function signCommitteeToken(user) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    { id: user.id, email: user.email, role: 'class_committee', slot_id: user.slot_id, jti },
    JWT_SECRET,
    { algorithm: 'HS256', issuer: 'zongce-server', expiresIn: JWT_EXPIRES }
  );
}

function signStudentToken(student, slotId) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    { id: student.id, student_id: student.student_id, role: 'student', slot_id: slotId, jti },
    JWT_SECRET,
    { algorithm: 'HS256', issuer: 'zongce-server', expiresIn: JWT_EXPIRES }
  );
}

// POST /api/auth/register
async function register(req, res) {
  try {
    const { name, email, password, school } = req.body;
    if (!name || !email || !password || !school) {
      return res.status(400).json({ success: false, message: '请填写完整信息' });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, message: '密码不能少于8位' });
    }
    const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).*$/;
    if (!pwdRegex.test(password)) {
      return res.status(400).json({ success: false, message: '密码必须包含大写字母、小写字母和特殊字符' });
    }

    // 检查邮箱唯一
    const [[existing]] = await masterPool.query(
      'SELECT id FROM committee_users WHERE email = ?', [email]
    );
    if (existing) {
      return res.status(409).json({ success: false, message: '该邮箱已注册' });
    }

    const hashed = await bcrypt.hash(password, 10);

    // 先创建用户（slot_id 暂时为 0）
    const [result] = await masterPool.query(
      `INSERT INTO committee_users (email, password, name, school, slot_id, is_verified, is_first_login)
       VALUES (?, ?, ?, ?, 0, 1, 1)`,
      [email, hashed, name, school]
    );
    const userId = result.insertId;

    // 分配数据库 slot（现在 userId 已存在）
    const slotId = await assignSlot(userId);

    // 获取 db_name 用于建表
    const [[slot]] = await masterPool.query('SELECT db_name FROM db_pool WHERE id = ?', [slotId]);

    // 更新用户的 slot_id
    await masterPool.query('UPDATE committee_users SET slot_id = ? WHERE id = ?', [slotId, userId]);

    // 在 slot 库中建表 + 插入默认数据
    await initSlotTables(slot.db_name);

    // TODO: 邮箱验证功能（暂未启用）
    // const verifyToken = crypto.randomBytes(32).toString('hex');
    // const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    // await masterPool.query(
    //   'INSERT INTO verification_tokens (user_id, token, expires_at) VALUES (?, ?, ?)',
    //   [userId, verifyToken, expiresAt]
    // );
    // await sendVerificationEmail(email, verifyToken);

    res.status(201).json({ success: true, message: '注册成功，请登录' });
  } catch (e) {
    console.error('[register]', e);
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/auth/verify?token=xxx
async function verify(req, res) {
  try {
    const { token } = req.query;
    if (!token) return res.status(400).json({ success: false, message: '缺少验证参数' });

    const [[record]] = await masterPool.query(
      'SELECT * FROM verification_tokens WHERE token = ? AND used_at IS NULL AND expires_at > NOW()',
      [token]
    );
    if (!record) {
      return res.status(400).json({ success: false, message: '验证链接无效或已过期' });
    }

    await masterPool.query('UPDATE committee_users SET is_verified = 1 WHERE id = ?', [record.user_id]);
    await masterPool.query('UPDATE verification_tokens SET used_at = NOW() WHERE id = ?', [record.id]);

    res.json({ success: true, message: '邮箱验证成功' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/login
async function login(req, res) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: '请输入邮箱和密码' });
    }

    const [[user]] = await masterPool.query(
      'SELECT * FROM committee_users WHERE email = ?', [email]
    );
    if (!user) {
      return res.status(401).json({ success: false, message: '邮箱或密码错误' });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ success: false, message: '邮箱或密码错误' });
    }

    // TODO: 邮箱验证检查（暂未启用）
    // if (!user.is_verified) {
    //   return res.status(403).json({ success: false, message: '请先验证邮箱后再登录' });
    // }

    const token = signCommitteeToken(user);

    res.json({
      success: true,
      is_first_login: user.is_first_login === 1,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        school: user.school,
        class_name: user.class_name,
        role: 'class_committee',
        is_first_login: user.is_first_login === 1,
      },
    });

    // 异步记录登录日志
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || '';
    const ua = (req.headers['user-agent'] || '').slice(0, 255);
    masterPool.query(
      'INSERT INTO login_logs (user_id, ip, user_agent) VALUES (?, ?, ?)',
      [user.id, ip, ua]
    ).catch(() => {});
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/setup-class
async function setupClass(req, res) {
  try {
    const userId = req.user?.id;
    const { class_name } = req.body;
    if (!class_name) {
      return res.status(400).json({ success: false, message: '请输入班级名称' });
    }

    const [[user]] = await masterPool.query(
      'SELECT class_name FROM committee_users WHERE id = ?', [userId]
    );
    if (!user) return res.status(404).json({ success: false, message: '用户不存在' });
    if (user.class_name) {
      return res.status(400).json({ success: false, message: '班级已设置，不可修改' });
    }

    await masterPool.query(
      'UPDATE committee_users SET class_name = ?, is_first_login = 0 WHERE id = ?',
      [class_name, userId]
    );

    const token = signCommitteeToken({ ...req.user, class_name });
    res.json({ success: true, message: '班级设置成功', token });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/change-password
async function changePassword(req, res) {
  try {
    const userId = req.user?.id;
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) {
      return res.status(400).json({ success: false, message: '请填写完整信息' });
    }
    if (new_password.length < 8) {
      return res.status(400).json({ success: false, message: '密码不能少于8位' });
    }

    const [[user]] = await masterPool.query(
      'SELECT * FROM committee_users WHERE id = ?', [userId]
    );
    if (!user) return res.status(404).json({ success: false, message: '用户不存在' });

    const valid = await bcrypt.compare(old_password, user.password);
    if (!valid) return res.status(401).json({ success: false, message: '旧密码错误' });

    const hashed = await bcrypt.hash(new_password, 10);
    await masterPool.query('UPDATE committee_users SET password = ? WHERE id = ?', [hashed, userId]);

    res.json({ success: true, message: '密码修改成功' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/resend-verification
async function resendVerification(req, res) {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, message: '请输入邮箱' });

    const [[user]] = await masterPool.query(
      'SELECT id, is_verified FROM committee_users WHERE email = ?', [email]
    );
    if (!user) return res.status(404).json({ success: false, message: '该邮箱未注册' });
    if (user.is_verified) return res.status(400).json({ success: false, message: '该邮箱已验证' });

    // 删除旧 token
    await masterPool.query('DELETE FROM verification_tokens WHERE user_id = ? AND used_at IS NULL', [user.id]);

    const verifyToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await masterPool.query(
      'INSERT INTO verification_tokens (user_id, token, expires_at) VALUES (?, ?, ?)',
      [user.id, verifyToken, expiresAt]
    );

    await sendVerificationEmail(email, verifyToken);
    res.json({ success: true, message: '验证邮件已重新发送' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/auth/login-logs
async function loginLogs(req, res) {
  try {
    const userId = req.user?.id;
    const [rows] = await masterPool.query(
      'SELECT id, ip, user_agent, created_at FROM login_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
      [userId]
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.json({ success: true, data: [] });
  }
}

// GET /api/auth/classes
async function listClasses(req, res) {
  try {
    const [rows] = await masterPool.query(
      "SELECT DISTINCT class_name FROM committee_users WHERE class_name IS NOT NULL AND class_name != ''"
    );
    res.json({ success: true, data: rows.map(r => r.class_name) });
  } catch (e) {
    res.json({ success: true, data: [] });
  }
}

module.exports = { register, verify, login, setupClass, changePassword, resendVerification, loginLogs, listClasses };
