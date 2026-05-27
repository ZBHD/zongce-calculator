const { getPoolBySlotId } = require('../config/dbManager');

const PUBLIC_PATHS = ['/register', '/verify', '/login', '/universities', '/health', '/student/login'];

async function dbRouter(req, res, next) {
  // 公开路由跳过
  if (PUBLIC_PATHS.some(p => req.path.includes(p))) {
    return next();
  }

  const slotId = req.user?.slot_id;
  if (!slotId) {
    return res.status(400).json({ success: false, message: '缺少数据库信息，请重新登录' });
  }

  try {
    const pool = await getPoolBySlotId(slotId);
    if (!pool) {
      return res.status(404).json({ success: false, message: '数据库不存在' });
    }
    req.db = pool;
    next();
  } catch (e) {
    console.error('[dbRouter]', e.message);
    res.status(500).json({ success: false, message: '数据库连接失败' });
  }
}

module.exports = dbRouter;
