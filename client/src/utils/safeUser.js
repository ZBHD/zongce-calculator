// localStorage 中 user 的安全读写。
//
// 背景：全仓有 30 余处直接写 `JSON.parse(localStorage.getItem('user') || '{}')`，
// 一旦该键被写坏（例如某处写入 undefined 被序列化成字符串 "undefined"，或浏览器
// 扩展/异常中断写了一半），JSON.parse 会抛 SyntaxError。路由守卫里抛异常会中断
// 导航，表现就是**整个页面白屏**，而用户端看不到任何错误提示。
//
// 因此这里同时提供：
//   - readStoredUser()：解析失败即返回 {}，并顺手清掉坏值；
//   - sanitizeStoredUser()：在应用启动时调用一次，把历史坏值处理掉。
const KEY = 'user';

export function readStoredUser() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (_) {
    // 值已损坏：清掉它，让用户走正常登录流程，而不是卡在空白页
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem('token');
    } catch (_) { /* 存储不可用时忽略 */ }
    return {};
  }
}

/** 只允许写入对象；写入非对象会污染成 "undefined" 这类无法解析的值。 */
export function writeStoredUser(user) {
  try {
    if (user && typeof user === 'object' && !Array.isArray(user)) {
      localStorage.setItem(KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(KEY);
    }
  } catch (_) { /* 存储不可用时忽略 */ }
}

/** 应用启动时调用一次，清理历史遗留的坏值。 */
export function sanitizeStoredUser() {
  const raw = (() => { try { return localStorage.getItem(KEY); } catch (_) { return null; } })();
  if (raw === null) return;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
  } catch (_) {
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem('token');
    } catch (_) { /* 忽略 */ }
  }
}
