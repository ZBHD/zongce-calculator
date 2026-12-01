'use strict';

/**
 * 指标与分值审计：逐项比对「计分办法（2024版试行）」与数据库实际配置。
 *
 * 期望值全部手工抄自 documents/信息工程学院学生综合测评计分办法（2024版试行）.docx，
 * 每一项都带文档条目号，便于回溯。脚本只读，不做任何修改。
 *
 * 用法：node scripts/audit-metrics.js
 */

const pool = require('../src/config/db');
const { CAT_CAPS, L1_CAPS, CAP_GROUPS } = require('../src/services/applicationRules');

// name: [分类, 类型, 单值, 档位配置, 上限, 扣分, 一次性, 单选, 需佐证, 文档条款]
const EXPECTED = {
  '课程平均分': ['专业成绩', 'formula', null, null, 50, 0, 0, 0, 0, '(一)1 平均分×50%'],

  '课程不及格': ['专业技能', 'fixed', -2, null, null, 1, 0, 0, 0, '(一)2-1)'],
  '缺席教学实践': ['专业技能', 'fixed', -2, null, null, 1, 0, 0, 0, '(一)2-2)'],
  '英语四级': ['专业技能', 'fixed', 4, null, null, 0, 1, 0, 1, '(一)2-3)'],
  '英语六级': ['专业技能', 'fixed', 6, null, null, 0, 1, 0, 1, '(一)2-3)'],
  '普通话等级证书': ['专业技能', 'tiered', null, { '1a': 3.5, '1b': 3, '2a': 2.5, '2b': 2 }, null, 0, 1, 0, 1, '(一)2-4)'],
  '国家计算机等级证书': ['专业技能', 'tiered', null, { 1: 1, 2: 3, 3: 4, 4: 6 }, null, 0, 1, 0, 1, '(一)2-5)'],
  '职业资格证书': ['专业技能', 'fixed', 3, null, 6, 0, 0, 0, 1, '(一)2-6)'],
  '学科竞赛（团体）': ['专业技能', 'tiered', null,
    { national: [8, 7, 6, 5, 4], provincial: [6, 5, 4, 3, 2], city: [5, 4.5, 3.5, 2.5, 1.5], school: [4, 3.5, 3, 2, 1], college: [3, 2.5, 2, 1, 0.5] },
    8, 0, 0, 0, 1, '(一)2-7)'],
  '学科竞赛（个人）': ['专业技能', 'tiered', null,
    { national: [10, 9, 8, 7, 5], provincial: [8, 7, 6, 5, 3], city: [6, 5, 4, 3, 2], school: [5, 4, 3, 2, 1], college: [4, 3, 2, 1.5, 1] },
    10, 0, 0, 0, 1, '(一)2-8)'],
  '创新创业类项目（团体）': ['专业技能', 'tiered', null, { national: 8, provincial: 6, school: 5 }, 8, 0, 0, 0, 1, '(一)2-9)'],
  '社会实践（团体）': ['专业技能', 'tiered', null, { national: 8, provincial: 6, city: 5, school: 5, college: 3 }, 8, 0, 0, 0, 1, '(一)2-10)'],
  '社会实践（个人）': ['专业技能', 'tiered', null, { national: 10, provincial: 8, city: 6, school: 6, college: 4 }, 10, 0, 0, 0, 1, '(一)2-11)'],
  '论文发表': ['专业技能', 'tiered', null,
    { A: [10, 8, 6, 4], B: [8, 6, 4, 2], C: [6, 5, 4, 2], D: [5, 4, 3, 1], E: [4, 3, 2, 0.5] },
    10, 0, 0, 0, 1, '(一)2-12)'],
  '教师科研/教研项目': ['专业技能', 'fixed', 2, null, 6, 0, 0, 0, 1, '(一)2-13)'],
  '创新创业孵化项目': ['专业技能', 'fixed', 2, null, 4, 0, 0, 0, 1, '(一)2-14)'],
  '发明专利': ['专业技能', 'fixed', 10, null, 10, 0, 0, 0, 1, '(一)2-15)'],
  '实用新型/软著/外观专利': ['专业技能', 'fixed', 2, null, 10, 0, 0, 0, 1, '(一)2-15)'],

  '满足思想素养基础6项条件': ['思想素养基础', 'fixed', 8, null, 8, 0, 0, 0, 0, '(二)1'],

  '政治类集体活动': ['思想素养实践', 'fixed', 0.5, null, 10, 0, 0, 0, 1, '(二)2-1)'],
  '青年马克思主义者培训': ['思想素养实践', 'fixed', 0.5, null, 5, 0, 0, 0, 0, '(二)2-2)'],
  '校级文明宿舍': ['思想素养实践', 'fixed', 3, null, 6, 0, 0, 0, 1, '(二)2-3)'],
  '院级文明宿舍': ['思想素养实践', 'fixed', 2, null, 6, 0, 0, 0, 1, '(二)2-3)'],
  '宿舍流动红旗': ['思想素养实践', 'fixed', 1, null, 6, 0, 0, 0, 1, '(二)2-3)'],
  '班级学生干部': ['思想素养实践', 'tiered', null,
    { monitor: 3, league: 3, academic: 2, other_class: 1, dorm_leader: 1, course_rep: 1, messenger: 1 },
    10, 0, 0, 1, 0, '(二)2-4)(1)'],
  '学院学生会干部': ['思想素养实践', 'tiered', null,
    { su1: 5, su2: 4, su3: 4, su_dept1: 3, su_dept23: 2, su_member: 1 }, 10, 0, 0, 1, 1, '(二)2-4)(2)'],
  '学院社团干部': ['思想素养实践', 'tiered', null,
    { club1: 3, club2: 2, club_member: 1 }, 10, 0, 0, 1, 1, '(二)2-4)(3)'],
  '学校学生组织干部': ['思想素养实践', 'tiered', null,
    { school_dept: 2, school_member: 1 }, 10, 0, 0, 1, 1, '(二)2-4)(4)'],
  '学校社团负责人': ['思想素养实践', 'fixed', 2, null, 10, 0, 0, 1, 1, '(二)2-4)(5)'],
  '政治理论比赛（团体）': ['思想素养实践', 'tiered', null,
    { national: [8, 7, 6, 5, 3], provincial: [6, 5, 4, 3, 2], city: [5, 4.5, 3.5, 2.5, 1.5], school: [4, 3.5, 3, 2, 1], college: [3, 2.5, 2, 1, 0.5] },
    8, 0, 0, 0, 1, '(二)2-5)'],
  '政治理论比赛（个人）': ['思想素养实践', 'tiered', null,
    { national: [10, 9, 8, 7, 4], provincial: [8, 7, 6, 5, 3], city: [6, 5, 4, 3, 2], school: [5, 4, 3, 2, 1], college: [4, 3, 2, 1.5, 1] },
    10, 0, 0, 0, 1, '(二)2-6)'],
  '见义勇为等表彰': ['思想素养实践', 'tiered', null, { national: 10, provincial: 8, city: 6, school: 5 }, 10, 0, 0, 0, 1, '(二)2-7)'],
  '公益志愿活动': ['思想素养实践', 'fixed', 1, null, 5, 0, 0, 0, 1, '(二)2-8)'],
  '未请假不参加政治学习': ['思想素养实践', 'fixed', -2, null, null, 1, 0, 0, 0, '(二)2-9)'],
  '违反校纪校规处分': ['思想素养实践', 'tiered', null,
    { college_liuxiao: -6, college_jiguo: -4, college_yanzhong: -3, college_jinggao: -2, college_tongbao: -1,
      school_liuxiao: -8, school_jiguo: -6, school_yanzhong: -4, school_jinggao: -3, school_tongbao: -2 },
    null, 1, 0, 0, 0, '(二)2-10)'],
  '参加非法组织等': ['思想素养实践', 'fixed', -4, null, null, 1, 0, 0, 0, '(二)2-11)'],

  '青年志愿服务活动': ['体美劳实践', 'fixed', 1, null, 5, 0, 0, 0, 1, '(三)1'],
  '参加社团': ['体美劳实践', 'fixed', 2, null, 4, 0, 0, 0, 1, '(三)2'],
  '文体类集体活动': ['体美劳实践', 'fixed', 0.3, null, 6, 0, 0, 0, 1, '(三)3'],
  '志愿劳动服务': ['体美劳实践', 'fixed', 0.5, null, 5, 0, 0, 0, 1, '(三)4'],
  '体育竞赛（团体）': ['体美劳实践', 'tiered', null,
    { national: [8, 7, 6, 5, 4], provincial: [6, 5, 4, 3, 2], city: [5, 4.5, 3.5, 2.5, 1.5], school: [4, 3.5, 3, 2, 1], college: [3, 2.5, 2, 1, 0.5] },
    8, 0, 0, 0, 1, '(三)5'],
  '体育竞赛（个人）': ['体美劳实践', 'tiered', null,
    { national: [10, 9, 8, 7, 4], provincial: [8, 7, 6, 5, 3], city: [6, 5, 4, 3, 2], school: [5, 4, 3, 2, 1], college: [4, 3, 2, 1.5, 1] },
    10, 0, 0, 0, 1, '(三)6'],
  '文艺竞赛（团体）': ['体美劳实践', 'tiered', null,
    { national: [8, 7, 6, 5, 4], provincial: [6, 5, 4, 3, 2], city: [5, 4.5, 3.5, 2.5, 1.5], school: [4, 3.5, 3, 2, 1], college: [3, 2.5, 2, 1, 0.5] },
    8, 0, 0, 0, 1, '(三)5'],
  '文艺竞赛（个人）': ['体美劳实践', 'tiered', null,
    { national: [10, 9, 8, 7, 4], provincial: [8, 7, 6, 5, 3], city: [6, 5, 4, 3, 2], school: [5, 4, 3, 2, 1], college: [4, 3, 2, 1.5, 1] },
    10, 0, 0, 0, 1, '(三)6'],
  '科普活动': ['体美劳实践', 'fixed', 1, null, 4, 0, 0, 0, 1, '(三)7'],
};

const num = v => (v === null || v === undefined ? null : Number(v));
const sameConfig = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const normConfig = c => {
  if (c === null || c === undefined) return null;
  const o = typeof c === 'string' ? JSON.parse(c) : c;
  const out = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
};

(async () => {
  const [rows] = await pool.query(
    `SELECT m.*, c.name AS cat2 FROM metrics m
     JOIN metric_categories c ON m.category_id = c.id
     WHERE m.is_active = 1 ORDER BY m.id`);
  // 同名多行（按学院区分）只取一份做比对
  const byName = new Map();
  for (const r of rows) if (!byName.has(r.name)) byName.set(r.name, r);

  const problems = [];
  const ok = [];

  for (const [name, exp] of Object.entries(EXPECTED)) {
    const [cat, type, value, config, max, ded, once, single, proof, clause] = exp;
    const row = byName.get(name);
    if (!row) { problems.push(`${name}（${clause}）→ 系统中不存在`); continue; }

    const diffs = [];
    if (row.cat2 !== cat) diffs.push(`分类 文档=${cat} 系统=${row.cat2}`);
    if (row.score_type !== type) diffs.push(`类型 文档=${type} 系统=${row.score_type}`);
    if (type === 'fixed' && num(row.score_value) !== value) diffs.push(`分值 文档=${value} 系统=${row.score_value}`);
    if (num(row.max_score) !== max) diffs.push(`上限 文档=${max ?? '无'} 系统=${row.max_score ?? '无'}`);
    if (Number(row.is_deduction) !== ded) diffs.push(`扣分项 文档=${ded} 系统=${row.is_deduction}`);
    if (Number(row.is_one_time) !== once) diffs.push(`一次性 文档=${once} 系统=${row.is_one_time}`);
    if (Number(row.is_single_choice) !== single) diffs.push(`单选 文档=${single} 系统=${row.is_single_choice}`);
    if (Number(row.requires_proof) !== proof) diffs.push(`需佐证 文档=${proof} 系统=${row.requires_proof}`);
    // 两侧都要规范化：只排系统值的键序、不排期望值的，键序不同就会被误判为不符
    if (config && !sameConfig(normConfig(row.score_config), normConfig(config))) {
      diffs.push(`档位配置不符\n      文档=${JSON.stringify(config)}\n      系统=${JSON.stringify(normConfig(row.score_config))}`);
    }
    if (diffs.length) problems.push(`${name}（${clause}）\n    - ${diffs.join('\n    - ')}`);
    else ok.push(name);
  }

  // 系统里有、文档没列的（可能是多余或命名不同）
  const extras = [...byName.keys()].filter(n => !EXPECTED[n] && n !== '课程平均分');

  console.log(`\n文档条目 ${Object.keys(EXPECTED).length} 项 → 系统匹配 ${ok.length} 项，问题 ${problems.length} 项`);
  if (problems.length) {
    console.log('\n── 不一致 ──');
    problems.forEach(p => console.log(`  ✗ ${p}`));
  }
  if (extras.length) {
    console.log('\n── 系统中有、文档未列的指标 ──');
    extras.forEach(e => console.log(`  · ${e}`));
  }
  console.log('\n── 上限配置 ──');
  console.log('  二级分类 CAT_CAPS:', JSON.stringify(CAT_CAPS));
  console.log('  一级大类 L1_CAPS :', JSON.stringify(L1_CAPS));
  console.log('  合并组 CAP_GROUPS:', CAP_GROUPS.map(g => `${g.label}=${g.cap}`).join(', ') || '（无）');

  await pool.end();
})().catch(async e => { console.error('审计失败:', e.message); await pool.end().catch(() => {}); process.exit(1); });
