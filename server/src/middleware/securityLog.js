const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '../../logs');
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

const LOG_PATH = path.join(LOG_DIR, 'security.log');

function securityLog(event, detail) {
  const entry = `[${new Date().toISOString()}] [${event}] ${JSON.stringify(detail)}\n`;
  try {
    fs.appendFileSync(LOG_PATH, entry);
  } catch (e) {
    // 日志写入失败不影响业务
  }
}

module.exports = { securityLog };