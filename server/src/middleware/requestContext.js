const { AsyncLocalStorage } = require('async_hooks');

// 请求上下文：让日志代码不必层层透传 req 就能拿到 request_id / ip / path / 操作者。
//
// 为什么需要它：安全日志（security.log）与审计事件（audit_events）是两条独立的
// 落盘路径，此前只有后者带 request_id，于是「某次请求被拒」在两处各留一条记录却
// 无法对应，应急时只能靠时间戳猜。有了 ALS，securityLog 可以自动补上同一个
// request_id，两条链路就能按请求串起来。
//
// 用 AsyncLocalStorage 而不是全局变量：它在异步续体（Promise、setImmediate、
// res 事件回调）中自动传播，天然按请求隔离，不会串味。
const storage = new AsyncLocalStorage();

/** 在给定的请求上下文里执行；index.js 的中间件调用它。 */
function runWithRequestContext(context, callback) {
  return storage.run(context, callback);
}

/** 取当前请求上下文；在请求之外（如启动任务、迁移脚本）返回 null。 */
function getRequestContext() {
  return storage.getStore() || null;
}

/** 请求进行中就地补充字段（如鉴权后拿到 userId/role 时）。 */
function patchRequestContext(patch) {
  const store = storage.getStore();
  if (!store) return;
  Object.assign(store, patch);
}

module.exports = { runWithRequestContext, getRequestContext, patchRequestContext };
