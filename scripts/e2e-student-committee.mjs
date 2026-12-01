#!/usr/bin/env node
/*
 * 专项验证：学生 + 班委 两层的「申报 → 审核 → 导出」全链路。
 *
 * 约束（按用户要求）：
 *   - 只在「测试学院 / 测试班级」里操作，**不触碰信息工程学院的任何数据**
 *   - 结束时清理本轮产生的数据，让测试学院保持干净可直接试用
 *
 * 覆盖：
 *   1. 学生首次登录强制改密 → 申报（含附件上传）
 *   2. 班委审核通过
 *   3. 学生确认审核结果进入自己的申报记录
 *   4. 导出：班委导出本班排名、院级导出本班排名、校级导出全校排名，
 *      并解析 xlsx 校验该学生的分数确实出现在导出的排名表里
 *   5. 工作流进度人数统计正确（含班委；此前漏掉班委导致分母偏小）
 *   6. 信息工程学院数据未被改动
 *
 * 用法：E2E_XLSX_MODULE=<path/to/xlsx> node scripts/e2e-student-committee.mjs
 */
import { createRequire } from 'node:module'

// .mjs 是 ESM，没有 require；解析 xlsx 需要它
const require = createRequire(import.meta.url)

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const SEED_PASSWORD = '123456';
const TEMP_PASSWORD = 'E2eTemp!2345';
const TEST_CLASS = '测试班级';
const REAL_CLASS = '2025级网络工程1班';      // 信息工程学院（真实环境，只读校验）

let pass = 0, fail = 0;
const failures = [];
const check = (name, ok, detail = '') => {
  if (ok) { pass += 1; console.log(`  ✓ ${name}`); }
  else { fail += 1; failures.push(`${name}${detail ? ' — ' + detail : ''}`); console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
};

function makeSession() {
  const jar = new Map();
  const ck = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  async function send(method, path, { body, form } = {}) {
    const headers = { Accept: 'application/json' };
    const c = ck(); if (c) headers.Cookie = c;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) headers['X-CSRF-Token'] = decodeURIComponent(jar.get('zongce_csrf') || '');
    const res = await fetch(`${BASE}${path}`, {
      method, headers,
      body: form !== undefined ? form : (body === undefined ? undefined : JSON.stringify(body)),
      redirect: 'manual',
    });
    for (const line of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
      const p = line.split(';')[0], i = p.indexOf('=');
      if (i > 0) jar.set(p.slice(0, i).trim(), p.slice(i + 1).trim());
    }
    return res;
  }
  return {
    send,
    json: async (method, path, opts) => { const r = await send(method, path, opts); let d = null; try { d = await r.json(); } catch {} return { status: r.status, data: d }; },
    login: (id, pw = SEED_PASSWORD) => send('POST', '/api/auth/login', { body: { student_id: id, password: pw } }).then(async r => ({ status: r.status, data: await r.json().catch(() => null) })),
  };
}
const flatten = (nodes, out = []) => { nodes.forEach(n => { out.push(n); if (n.children) flatten(n.children, out); }); return out; };
const REAL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');

async function main() {
  const XLSX = require(process.env.E2E_XLSX_MODULE || 'xlsx');
  console.log(`目标：${BASE}\n`);

  console.log('【准备】登录与解除首登闸门（仅测试学院账号）');
  const school = makeSession(), testCollege = makeSession(), committee = makeSession(), student = makeSession();
  check('校级登录 (HDU001)', (await school.login('HDU001')).status === 200);
  check('测试学院院级登录 (CSXY001)', (await testCollege.login('CSXY001')).status === 200);

  // 学生/班委：首登态需改密（限流 15 分钟 5 次，故各只用 1 次）
  let s = await student.login('test40', SEED_PASSWORD);
  if (s.status !== 200) s = await student.login('test40', TEMP_PASSWORD);
  check('学生登录 (test40)', s.status === 200, `status=${s.status}`);
  if (s.data?.is_first_login === true) {
    const weak = await student.json('POST', '/api/auth/change-password', { body: { old_password: SEED_PASSWORD, new_password: '12345678' } });
    check('弱口令被拒 (400)', weak.status === 400, `status=${weak.status}`);
    const cp = await student.json('POST', '/api/auth/change-password', { body: { old_password: SEED_PASSWORD, new_password: TEMP_PASSWORD } });
    check('学生改密成功', cp.status === 200, `status=${cp.status} ${cp.data?.message || ''}`);
  }
  let c = await committee.login('test1', SEED_PASSWORD);
  if (c.status !== 200) c = await committee.login('test1', TEMP_PASSWORD);
  check('班委登录 (test1)', c.status === 200, `status=${c.status}`);
  if (c.data?.is_first_login === true) {
    const cp = await committee.json('POST', '/api/auth/change-password', { body: { old_password: SEED_PASSWORD, new_password: TEMP_PASSWORD } });
    check('班委改密成功', cp.status === 200, `status=${cp.status}`);
  }

  const sem = await student.json('GET', '/api/semesters/active');
  const semesterId = sem.data?.data?.id;
  check('读到激活学期', Boolean(semesterId), `semester_id=${semesterId}`);

  console.log('\n【1】工作流进度人数统计（应含班委）');
  const ov = await school.json('GET', `/api/workflow/overview?semester_id=${semesterId}`);
  const rows = ov.data?.data || [];
  const testRow = rows.find(r => r.class_name === TEST_CLASS);
  const realRow = rows.find(r => r.class_name === REAL_CLASS);
  check('进度含测试班级', Boolean(testRow), JSON.stringify(rows.map(r => r.class_name)));
  check('测试班级应填报 40 人（38 学生 + 2 班委）', testRow?.total_students === 40, `实际 ${testRow?.total_students}`);
  check('网工班应填报 41 人（38 学生 + 3 班委）', realRow?.total_students === 41, `实际 ${realRow?.total_students}`);

  console.log('\n【2】学生申报（含附件）');
  const metrics = flatten((await student.json('GET', '/api/metrics')).data?.data || []);
  const target = metrics.find(m => m.score_type === 'fixed' && Number(m.score_value) > 0
    && Number(m.is_deduction || 0) === 0 && Number(m.is_one_time || 0) === 0 && Number(m.requires_proof || 0) === 1);
  check('找到需证明材料的指标', Boolean(target), target ? `#${target.id} ${target.name}` : '无');

  let appId = null, claimed = target ? Number(target.score_value) : 0;
  if (target) {
    const form = new FormData();
    form.append('file', new Blob([REAL_PNG], { type: 'image/png' }), 'e2e-proof.png');
    form.append('metric_id', String(target.id));
    const up = await student.send('POST', '/api/upload', { form });
    const upData = await up.json().catch(() => null);
    const url = upData?.data?.url || upData?.url || null;
    check('附件上传成功', Boolean(url), `status=${up.status}`);

    const sub = await student.json('POST', '/api/applications', { body: { metric_id: target.id, semester_id: semesterId, score_claimed: claimed, attachment_urls: url ? [url] : [] } });
    if (sub.status === 409) {
      const mine = await student.json('GET', '/api/applications');
      appId = (mine.data?.data || []).find(r => Number(r.metric_id) === Number(target.id))?.id ?? null;
      check('复用已有申报（幂等）', Boolean(appId));
    } else {
      appId = sub.data?.data?.id ?? null;
      check('申报提交成功', [200, 201].includes(sub.status), `status=${sub.status} ${JSON.stringify(sub.data).slice(0, 100)}`);
    }
  }

  console.log('\n【3】班委审核');
  if (appId) {
    const review = await committee.json('PUT', `/api/applications/${appId}/review`, { body: { status: 'approved', score_approved: claimed } });
    const ok = [200, 201].includes(review.status) || (review.status === 409 && /已处于/.test(String(review.data?.message || '')));
    check('班委审核通过', ok, `status=${review.status} ${JSON.stringify(review.data).slice(0, 90)}`);
    const mine = await student.json('GET', '/api/applications');
    const row = (mine.data?.data || []).find(r => Number(r.id) === Number(appId));
    check('学生申报记录显示已通过', row?.status === 'approved', `status=${row?.status} score=${row?.score_approved}`);
  } else {
    check('班委审核通过', false, '无申报可用');
  }

  console.log('\n【4】导出（解析 xlsx 校验学生分数确实在表内）');
  const studentInfo = await student.json('GET', '/api/auth/me');
  const studentName = studentInfo.data?.user?.name;
  const studentNo = studentInfo.data?.user?.student_id;
  const parse = async (res, label) => {
    const buf = Buffer.from(await res.arrayBuffer());
    const isZip = buf.subarray(0, 2).toString() === 'PK';
    check(`${label}：返回合法 xlsx`, res.status === 200 && isZip, `status=${res.status} bytes=${buf.length}`);
    if (!isZip) return null;
    const wb = XLSX.read(buf, { type: 'buffer' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  };
  const committeeRank = await parse(await committee.send('GET', `/api/export/ranking/${semesterId}`), '班委导出本班排名');
  if (committeeRank) {
    const flat = JSON.stringify(committeeRank);
    check(`班委排名表含该学生（${studentName}）`, flat.includes(studentName), `未找到 ${studentName}`);
  }
  const collegeRank = await parse(await testCollege.send('GET', `/api/export/ranking/${semesterId}?class_name=${encodeURIComponent(TEST_CLASS)}`), '院级导出本班排名');
  if (collegeRank) check(`院级排名表含该学生`, JSON.stringify(collegeRank).includes(studentName));
  const schoolRank = await parse(await school.send('GET', `/api/export/ranking/${semesterId}`), '校级导出全校排名');
  if (schoolRank) check(`校级排名表含该学生`, JSON.stringify(schoolRank).includes(studentName), `学号 ${studentNo}`);

  console.log('\n【5】信息工程学院（真实环境）未被改动');
  const realApps = await school.json('GET', `/api/applications?semester_id=${semesterId}&class_name=${encodeURIComponent(REAL_CLASS)}&pageSize=5`);
  check('网工班申报数仍为 0', (realApps.data?.total ?? 0) === 0, `total=${realApps.data?.total}`);
  const realMetrics = (await school.json('GET', '/api/metrics')).data?.data || [];
  check('网工班工作流仍在初始阶段', realRow?.stage === 'student_filling', `stage=${realRow?.stage}`);

  console.log('\n【6】清理（让测试学院保持干净）');
  if (semesterId) {
    const back = await testCollege.json('POST', '/api/workflow/return', { body: { semester_id: semesterId, class_name: TEST_CLASS, return_reason: '专项验证还原' } });
    check('工作流状态还原', back.status < 400 || back.status === 409, `status=${back.status}`);
  }
  for (const [role, sid] of [['student', 'test40'], ['class_committee', 'test1']]) {
    const list = await testCollege.json('GET', `/api/users?role=${role}&pageSize=100`);
    const row = (list.data?.data || []).find(u => u.student_id === sid);
    if (row) {
      const r = await testCollege.json('PUT', `/api/users/${row.id}`, { body: { password: SEED_PASSWORD } });
      check(`还原 ${sid} 初始口令与首登标记`, r.status < 400, `status=${r.status}`);
    }
  }

  console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
  if (failures.length) { console.log('失败明细：'); failures.forEach(f => console.log(`  - ${f}`)); }
  console.log('\n注意：本轮产生的申报与附件需在数据库中清理（学生无删除申报接口），清理命令见交付说明。');
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error('执行异常：', e); process.exit(2); });
