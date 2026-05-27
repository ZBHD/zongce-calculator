const blacklist = new Map();

// 每 10 分钟清理过期条目
setInterval(() => {
  const now = Date.now();
  for (const [jti, exp] of blacklist) {
    if (exp < now) blacklist.delete(jti);
  }
}, 10 * 60 * 1000).unref();

function addToBlacklist(jti, expiresAt) {
  blacklist.set(jti, expiresAt);
}

function isBlacklisted(jti) {
  return blacklist.has(jti);
}

module.exports = { addToBlacklist, isBlacklisted };
