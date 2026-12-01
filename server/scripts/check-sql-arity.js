#!/usr/bin/env node
/*
 * 静态检查：INSERT INTO 的「列数」是否等于「占位符数」。
 *
 * 为什么需要它：metricsController 曾经是 13 列配 14 个占位符，MySQL 会报
 * 「Column count doesn't match value count at row 1」，表现为接口恒返回 500，
 * 而因为错误被 5xx 脱敏成通用文案，排查成本很高。这类错误纯靠肉眼极易漏掉，
 * 用脚本扫一遍成本极低。
 *
 * 用法：node scripts/check-sql-arity.js   （有问号占位符时退出码 1）
 */
const fs = require('fs');
const path = require('path');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const STATEMENT = /INSERT\s+INTO\s+`?(\w+)`?\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/gi;

/** 扫描目录下所有 JS，返回列表形式的列数/占位符数不匹配项。 */
function findArityIssues(root) {
  const issues = [];
  let checked = 0;
  for (const file of walk(root)) {
    if (!file.endsWith('.js')) continue;
    const source = fs.readFileSync(file, 'utf8');
    let match;
    STATEMENT.lastIndex = 0;
    while ((match = STATEMENT.exec(source))) {
      const columns = match[2].split(',').map(s => s.trim()).filter(Boolean);
      const placeholders = match[3].split(',').map(s => s.trim()).filter(Boolean);
      // 仅检查纯占位符形式；带函数调用/字面量的 VALUES 不作数
      if (!placeholders.every(p => p === '?')) continue;
      checked += 1;
      if (columns.length !== placeholders.length) {
        issues.push({
          file: path.relative(root, file).split(path.sep).join('/'),
          table: match[1],
          columns: columns.length,
          placeholders: placeholders.length,
        });
      }
    }
  }
  return { checked, issues };
}

module.exports = { findArityIssues };

if (require.main === module) {
  const root = path.join(__dirname, '..', 'src');
  const { checked, issues } = findArityIssues(root);
  for (const issue of issues) {
    console.log(`  ✗ ${issue.file} → ${issue.table}: 列 ${issue.columns} 个，占位符 ${issue.placeholders} 个`);
  }
  console.log(issues.length
    ? `\n共检查 ${checked} 条 INSERT，发现 ${issues.length} 处不匹配`
    : `\n共检查 ${checked} 条 INSERT，列数与占位符全部一致 ✓`);
  process.exit(issues.length ? 1 : 0);
}
