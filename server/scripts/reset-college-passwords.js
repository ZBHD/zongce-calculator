'use strict';

/**
 * 批量重置业务账号密码为初始密码，并**强制首次登录改密**。
 *
 * 用途：把账号批量恢复到「发出去就能用、但必须自己改密」的初始状态。
 *
 * 为什么要强制改密（is_first_login=1）：
 *   100 多人共用同一个初始密码，只要有一个人的密码泄露（或被猜到），所有人的账号
 *   都处于同一风险水平。首登改密把这个共享密钥的暴露窗口压缩到「第一次登录」。
 *
 * 用法：
 *   node scripts/reset-college-passwords.js                       # 全部学院，预览
 *   node scripts/reset-college-passwords.js --apply
 *   node scripts/reset-college-passwords.js --college 1 --apply   # 只重置某学院
 *   node scripts/reset-college-passwords.js --apply --password 'Abc12345!'
 *   node scripts/reset-college-passwords.js --apply --no-first-login   # 不强制改密
 *
 * 范围：users 表中的全部账号（学生/班委/辅导员/院管/校级，以及该表中存在的高权限
 * 账号）。这是刻意的：批量发号时任何一个漏网账号都可能是唯一还留着旧密码的入口。
 */

const bcrypt = require('bcryptjs');
const pool = require('../src/config/db');
const { validateInitialPassword } = require('../src/services/passwordPolicy');

const ROLES = ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin'];

function parseArgs(argv) {
  const out = { college: null, apply: false, password: '123456', firstLogin: true };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--college') out.college = Number(argv[++i]);
    else if (a === '--apply') out.apply = true;
    else if (a === '--password') out.password = argv[++i];
    else if (a === '--no-first-login') out.firstLogin = false;
  }
  return out;
}

async function main() {
  const { college, apply, password, firstLogin } = parseArgs(process.argv.slice(2));

  // 与创建用户共用同一套初始密码策略，避免把不合规的密码灌进系统
  const check = validateInitialPassword(password);
  if (!check.ok) {
    console.error(`密码不符合初始密码策略：${check.message}`);
    process.exit(2);
  }

  const where = college ? 'WHERE college_id=?' : '';
  const params = college ? [college] : [];
  const [users] = await pool.query(
    `SELECT id, student_id, name, role, college_id, class_name, is_first_login, is_archived, password
     FROM users ${where ? where + ' AND' : 'WHERE'} is_archived=0
     ORDER BY college_id, role, id`,
    params,
  );
  if (!users.length) {
    console.error('没有匹配的账号');
    process.exit(2);
  }

  // 先统计：哪些密码已经不同（说明被人改过）、哪些还没改过密
  let passwordMismatch = 0;
  let pendingFirstLogin = 0;
  for (const u of users) {
    const same = await bcrypt.compare(password, u.password);
    if (!same) passwordMismatch += 1;
    if (u.is_first_login) pendingFirstLogin += 1;
  }

  const scope = college ? `学院 ${college}` : '全部学院';
  console.log(`范围：${scope}`);
  console.log(`  账号总数：${users.length}`);
  console.log(`  密码已不是 ${password} 的：${passwordMismatch} 个（这些人自己改过密）`);
  console.log(`  当前处于待改密状态的：${pendingFirstLogin} 个`);
  console.log(`  重置后：全部密码 = ${password}`
    + `${firstLogin ? '，且全部标记为「首次登录必须改密」' : '，不强制改密'}`);

  const byRole = {};
  for (const u of users) byRole[u.role] = (byRole[u.role] || 0) + 1;
  console.log('  角色分布：' + Object.entries(byRole).map(([k, v]) => `${k}=${v}`).join(' '));

  if (!apply) {
    console.log('\n预览模式，未写入。加 --apply 执行。');
    await pool.end();
    return;
  }

  const hash = await bcrypt.hash(password, 10);
  // 一并解锁：多次输错密码会被临时锁定（locked_until），重置密码后若还锁着，
  // 使用者会以为「重置没生效」。这里把失败计数与锁定状态一起清掉。
  const sql = `UPDATE users SET password=?, failed_login_count=0, locked_until=NULL`
    + `${firstLogin ? ', is_first_login=1' : ''}`
    + `${where ? ' WHERE college_id=? AND is_archived=0' : ' WHERE is_archived=0'}`;
  const [result] = await pool.query(sql, [hash, ...params]);

  console.log(`\n已重置 ${result.affectedRows} 个账号。`);
  if (firstLogin) {
    console.log('这些账号下次登录会被要求先设置新密码，之后 {密码} 即失效。');
  }

  await pool.end();
}

main().catch(async (e) => {
  console.error('执行失败:', e.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
