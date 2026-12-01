function normalizeHost(value) {
  return String(value || '').trim().toLowerCase().replace(/:\d+$/, '');
}

function isPath(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function createHostBoundary({ businessHost, adminHost } = {}) {
  const configuredBusiness = normalizeHost(businessHost);
  const configuredAdmin = normalizeHost(adminHost);

  return function hostBoundary(req, res, next) {
    if (!configuredBusiness || !configuredAdmin || configuredBusiness === configuredAdmin) {
      return res.status(500).json({ success: false, message: 'Host 边界配置无效' });
    }
    if (req.get?.('x-forwarded-host')) {
      return res.status(400).json({ success: false, message: '非法 Host 转发头' });
    }
    const rawHost = String(req.get?.('host') || req.hostname || '').trim().toLowerCase();
    if (rawHost.includes(':')) return res.status(404).json({ success: false, message: '资源不存在' });
    const host = normalizeHost(rawHost);
    if (host !== configuredBusiness && host !== configuredAdmin) {
      return res.status(404).json({ success: false, message: '资源不存在' });
    }
    // 大小写归一后再判定。Express 的路由匹配默认大小写不敏感，若这里按原样比较，
    // 请求 /API/platform/overview 会被判成非平台路径而跳过业务域隔离，随后却被
    // Express 路由到平台控制面接口 —— host 隔离形同虚设。
    const pathname = String(req.path || '/').toLowerCase();
    const platformPath = isPath(pathname, '/platform') || isPath(pathname, '/api/platform');
    if (platformPath && host !== configuredAdmin) {
      return res.status(404).json({ success: false, message: '资源不存在' });
    }
    if (host === configuredAdmin) {
      const adminAllowed = pathname === '/' || pathname === '/login'
        || pathname.startsWith('/assets/')
        || pathname === '/favicon.ico' || pathname === '/favicon.svg'
        || pathname === '/icons.svg' || pathname === '/beian-gongan.png'
        || pathname.startsWith('/api/auth') || pathname === '/api/health'
        || pathname.startsWith('/api/platform') || pathname.startsWith('/platform');
      if (!adminAllowed) return res.status(404).json({ success: false, message: '资源不存在' });
    }
    return next();
  };
}

module.exports = { createHostBoundary, normalizeHost };
