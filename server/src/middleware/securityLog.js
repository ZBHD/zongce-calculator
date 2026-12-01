const fs = require('fs');
const path = require('path');
const { getRequestContext } = require('./requestContext');

// 安全日志（JSON Lines）。每次调用写一行独立 JSON 对象，便于 grep / jq 直接解析。
//
// 相比早先的实现修了四点：
//   1. 改用异步 appendFile：appendFileSync 会在每一次安全事件上阻塞事件循环，
//      而安全事件的产生往往与攻击流量同步（拒绝、限流、路径穿越），同步写盘等于
//      让攻击者顺手拖慢整个进程。
//   2. 加入按大小轮转：原来是单一文件无限增长，在只有几十 GB 可用空间的机器上
//      最终会把磁盘写满，直接导致服务不可用。
//   3. 自动附上请求上下文（request_id / ip / path / 操作者）：与 audit_events
//      使用同一个 request_id，两条链路可以按请求对应起来。
//   4. 写失败不再静默：降级到 stderr（带节流），至少让运维看得见。
//
// 调用方签名保持 `securityLog(event, detail)` 不变，现有调用点无需改动；
// 额外可传第三参数 { requestId, ip, path } 显式覆盖。

const LOG_DIR = process.env.SECURITY_LOG_DIR || path.join(__dirname, '../../logs');
const LOG_PATH = path.join(LOG_DIR, 'security.log');
const MAX_BYTES = Number(process.env.SECURITY_LOG_MAX_BYTES || 10 * 1024 * 1024);
const KEEP_FILES = Number(process.env.SECURITY_LOG_KEEP || 5);
const STDERR_THROTTLE_MS = 10_000;

try {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
} catch (_) { /* 目录建不出来时下面的写入会走 stderr 降级 */ }

let bytesWritten = 0;
try {
  if (fs.existsSync(LOG_PATH)) bytesWritten = fs.statSync(LOG_PATH).size;
} catch (_) { bytesWritten = 0; }

// 轮转必须串行：并发的两次追加同时触发轮转会把归档文件互相覆盖。
let rotateChain = Promise.resolve();
let rotating = false;
let lastStderrAt = 0;

function rotateIfNeeded() {
  if (bytesWritten < MAX_BYTES) return Promise.resolve();
  if (rotating) return rotateChain;
  rotating = true;
  rotateChain = (async () => {
    try {
      for (let index = KEEP_FILES - 1; index >= 1; index -= 1) {
        const from = `${LOG_PATH}.${index}`;
        const to = `${LOG_PATH}.${index + 1}`;
        if (fs.existsSync(from)) {
          if (index + 1 > KEEP_FILES) fs.rmSync(from, { force: true });
          else fs.renameSync(from, to);
        }
      }
      if (fs.existsSync(LOG_PATH)) fs.renameSync(LOG_PATH, `${LOG_PATH}.1`);
      bytesWritten = 0;
    } catch (_) {
      // 轮转失败不能阻止继续记录，否则等于把日志关掉
      bytesWritten = 0;
    } finally {
      rotating = false;
    }
  })();
  return rotateChain;
}

function fallbackToStderr(entry, error) {
  const now = Date.now();
  if (now - lastStderrAt < STDERR_THROTTLE_MS) return;
  lastStderrAt = now;
  try {
    process.stderr.write(`[security-log-degraded] ${entry.trim()} (${error && error.message})\n`);
  } catch (_) { /* 连 stderr 都写不了就只能放弃 */ }
}

function securityLog(event, detail = {}, override = {}) {
  const context = getRequestContext() || {};
  const entry = `${JSON.stringify({
    ts: new Date().toISOString(),
    event: String(event),
    request_id: override.requestId || context.requestId || null,
    ip: override.ip || context.ip || null,
    path: override.path || context.path || null,
    actor_id: override.actorId || context.userId || null,
    actor_role: override.actorRole || context.role || null,
    detail: detail && typeof detail === 'object' ? detail : { value: detail },
  })}\n`;

  const write = rotateIfNeeded().then(() => new Promise((resolve) => {
    fs.appendFile(LOG_PATH, entry, (error) => {
      if (error) fallbackToStderr(entry, error);
      else bytesWritten += Buffer.byteLength(entry);
      resolve();
    });
  }));

  // 绝不向上抛：日志失败不能影响业务，但也不能完全无声。
  write.catch((error) => fallbackToStderr(entry, error));
  return write;
}

module.exports = { securityLog, LOG_PATH };
