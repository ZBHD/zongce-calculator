const path = require('path');
const { findArityIssues } = require('../scripts/check-sql-arity');

// INSERT 的列数与占位符数不一致时，MySQL 只会在运行时报
// 「Column count doesn't match value count at row 1」，而接口层又被 5xx 脱敏成
// 通用文案——metricsController 就曾因此让「手动创建指标」恒为 500 而难以定位。
// 这个静态检查把该类错误提前到测试阶段。
describe('SQL 占位符与列数一致性', () => {
  test('src 下所有纯占位符 INSERT 的列数与占位符数一致', () => {
    const { checked, issues } = findArityIssues(path.join(__dirname, '..', 'src'));
    expect(checked).toBeGreaterThan(10);   // 防止因正则失效而空跑通过
    expect(issues).toEqual([]);
  });
});
