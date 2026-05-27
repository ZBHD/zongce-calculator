const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { addToBlacklist } = require('../middleware/tokenBlacklist');

if (!process.env.JWT_SECRET) {
  throw new Error('环境变量 JWT_SECRET 未配置，服务器拒绝启动');
}
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES = '7d';

function signToken(user) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    { id: user.id, student_id: user.student_id, role: user.role, college_id: user.college_id, class_name: user.class_name, jti },
    JWT_SECRET,
    { algorithm: 'HS256', issuer: 'zongce-server', expiresIn: JWT_EXPIRES }
  );
}

// POST /api/auth/login
async function login(req, res) {
  try {
    const { student_id, password } = req.body;
    if (!student_id || !password) {
      return res.status(400).json({ success: false, message: '学号和密码不能为空' });
    }

    const [rows] = await pool.query(
      'SELECT * FROM users WHERE student_id = ?',
      [student_id]
    );
    if (!rows.length) {
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ success: false, message: '学号或密码错误' });
    }

    const token = signToken(user);

    res.json({
      success: true,
      is_first_login: user.is_first_login === 1,
      token,
      user: {
        id: user.id,
        student_id: user.student_id,
        name: user.name,
        role: user.role,
        class_name: user.class_name,
        college_id: user.college_id,
        is_first_login: user.is_first_login === 1,
      },
    });
    // 异步记录登录日志，不影响响应
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.ip || '';
    const ua = (req.headers['user-agent'] || '').slice(0, 255);
    pool.query('INSERT INTO login_logs (user_id, ip, user_agent) VALUES (?, ?, ?)', [user.id, ip, ua]).catch(() => {});
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/change-password（user_id 从 JWT token 中获取，不接受请求体中的 user_id）
async function changePassword(req, res) {
  try {
    // 从 JWT 中取 user_id，忽略请求体中的 user_id
    const user_id = req.user && req.user.id;
    const { old_password, new_password } = req.body;
    if (!user_id || !new_password) {
      return res.status(400).json({ success: false, message: '参数不完整' });
    }
    if (new_password.length < 8) {
      return res.status(400).json({ success: false, message: '密码不能少于8位' });
    }
    const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).*$/;
    if (!pwdRegex.test(new_password)) {
      return res.status(400).json({ success: false, message: '密码必须包含大写字母、小写字母和特殊字符' });
    }

    const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [user_id]);
    if (!rows.length) return res.status(404).json({ success: false, message: '用户不存在' });

    const user = rows[0];

    // 始终验证旧密码
    if (!old_password) return res.status(400).json({ success: false, message: '请提供旧密码' });
    const valid = await bcrypt.compare(old_password, user.password);
    if (!valid) return res.status(401).json({ success: false, message: '旧密码错误' });

    // 注销旧 Token
    if (req.user.jti) {
      const oldExp = req.user.exp ? req.user.exp * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      addToBlacklist(req.user.jti, oldExp);
    }

    const hashed = await bcrypt.hash(new_password, 10);
    await pool.query(
      'UPDATE users SET password = ?, is_first_login = 0 WHERE id = ?',
      [hashed, user_id]
    );

    const newToken = signToken(user);
    res.json({ success: true, message: '密码修改成功', token: newToken });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/auth/logout
async function logout(req, res) {
  try {
    if (req.user && req.user.jti) {
      const expiresAt = req.user.exp ? req.user.exp * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      addToBlacklist(req.user.jti, expiresAt);
    }
    res.json({ success: true, message: '已退出登录' });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { login, changePassword, logout };
