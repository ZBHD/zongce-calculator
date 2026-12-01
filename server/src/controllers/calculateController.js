/**
 * 综测计算器核心逻辑
 * 满分100分：学习成绩60 + 思想道德素质25 + 体美劳素质15
 */

// ---- 学习成绩（60分）----
function calcAcademic(data) {
  const {
    courseAvg = 0,        // 课程平均分
    failCount = 0,        // 不及格门数
    missedPractice = 0,   // 未参加教学实践次数
    cet = null,           // 'cet4' | 'cet6' | null
    putonghua = null,     // '1a'|'1b'|'2a'|'2b'|null
    computer = null,      // 1|2|3|4|null（等级）
    vocCertCount = 0,     // 职业资格证书数量
    teamComps = [],       // [{level, rank}] level:national/provincial/city/school/college, rank:1/2/3/4/0(参加)
    indComps = [],        // [{level, rank}]
    innovProjects = [],   // [{level}] level:national/provincial/school
    socialTeam = [],      // [{level}]
    socialInd = [],       // [{level}]
    papers = [],          // [{type, authorRank}] type:A-E, authorRank:1-4
    teacherProjects = 0,  // 教师科研/教研项目数
    incubProjects = 0,    // 创新创业孵化项目数
    patents = { invention: 0, other: 0 }, // 发明专利数、其他专利数
  } = data;

  // 专业成绩50分
  const base = Math.min(50, courseAvg * 0.5);

  // 专业技能10分（加减分汇总，无整体上限但各项有上限）
  let skill = 0;

  // 扣分
  skill -= failCount * 2;
  skill -= missedPractice * 2;

  // 英语四六级
  if (cet === 'cet6') skill += 6;
  else if (cet === 'cet4') skill += 4;

  // 普通话
  const putonghuaMap = { '1a': 3.5, '1b': 3, '2a': 2.5, '2b': 2 };
  if (putonghua && putonghuaMap[putonghua]) skill += putonghuaMap[putonghua];

  // 计算机等级
  const compMap = { 1: 1, 2: 3, 3: 4, 4: 6 };
  if (computer && compMap[computer]) skill += compMap[computer];

  // 职业资格证书，上限6分
  skill += Math.min(vocCertCount * 3, 6);

  // 团体竞赛，上限8分
  const teamCompScore = calcCompScore(teamComps, 'team_academic');
  skill += Math.min(teamCompScore, 8);

  // 个人竞赛，上限10分
  const indCompScore = calcCompScore(indComps, 'ind_academic');
  skill += Math.min(indCompScore, 10);

  // 创新创业项目（团队），上限8分
  const innovScore = innovProjects.reduce((s, p) => {
    const m = { national: 8, provincial: 6, school: 5 };
    return s + (m[p.level] || 0);
  }, 0);
  skill += Math.min(innovScore, 8);

  // 社会实践（团队），上限8分
  const socialTeamScore = socialTeam.reduce((s, p) => {
    const m = { national: 8, provincial: 6, city: 5, school: 5, college: 3 };
    return s + (m[p.level] || 0);
  }, 0);
  skill += Math.min(socialTeamScore, 8);

  // 社会实践（个人），上限10分
  const socialIndScore = socialInd.reduce((s, p) => {
    const m = { national: 10, provincial: 8, city: 6, school: 6, college: 4 };
    return s + (m[p.level] || 0);
  }, 0);
  skill += Math.min(socialIndScore, 10);

  // 论文，上限10分
  const paperScoreMap = {
    A: [10, 8, 6, 4], B: [8, 6, 4, 2],
    C: [6, 5, 4, 2],  D: [5, 4, 3, 1],
    E: [4, 3, 2, 0.5],
  };
  const paperScore = papers.reduce((s, p) => {
    const row = paperScoreMap[p.type];
    return s + (row ? (row[p.authorRank - 1] || 0) : 0);
  }, 0);
  skill += Math.min(paperScore, 10);

  // 教师科研/教研项目，上限6分
  skill += Math.min(teacherProjects * 2, 6);

  // 孵化项目，上限4分
  skill += Math.min(incubProjects * 2, 4);

  // 专利，上限10分
  const patentScore = patents.invention * 10 + patents.other * 2;
  skill += Math.min(patentScore, 10);

  return {
    base: parseFloat(base.toFixed(2)),
    skill: parseFloat(skill.toFixed(2)),
    total: parseFloat(Math.max(0, Math.min(60, base + skill)).toFixed(2)),
  };
}

// ---- 思想道德素质（25分）----
function calcMoral(data) {
  const {
    meetsBasicCriteria = false, // 满足6项基础条件
    politicalActivities = 0,    // 政治学习/讲座/会议等次数
    marxismTraining = 0,        // 青年马克思主义者培训次数
    civDormLevel = null,        // 'school'|'college'|null
    rollingFlag = 0,            // 流动红旗次数
    cadreRole = null,           // 'monitor'|'league'|'academic'|'other_class'|'head_dept'|'su1'|'su2'|'su3'|'su_dept1'|'su_dept23'|'su_member'|'assoc1'|'assoc2'|'school_dept'|'school_assoc'|null
    teamPolitical = [],         // [{level, rank}]
    indPolitical = [],          // [{level, rank}]
    heroicActs = null,          // 'national'|'provincial'|'city'|'school'|null
    volunteerCount = 0,         // 公益活动次数
    absenceCount = 0,           // 无故缺席次数（扣2分/次）
    disciplineDeduct = 0,       // 违纪扣分
  } = data;

  // 基础分8分
  const base = meetsBasicCriteria ? 8 : 0;

  // 实践分
  let practice = 0;

  // 政治活动，上限10分
  practice += Math.min(politicalActivities * 0.5, 10);

  // 马克思主义培训，上限5分
  practice += Math.min(marxismTraining * 0.5, 5);

  // 文明宿舍，上限6分
  let dormScore = 0;
  if (civDormLevel === 'school') dormScore += 3;
  else if (civDormLevel === 'college') dormScore += 2;
  dormScore += rollingFlag;
  practice += Math.min(dormScore, 6);

  // 学生干部角色
  const cadreMap = {
    monitor: 3, league: 3, academic: 2, other_class: 1,
    su1: 5, su2: 4, su3: 4, su_dept1: 3, su_dept23: 2, su_member: 1,
    assoc1: 3, assoc2: 2,
    school_dept: 2, school_assoc: 2,
  };
  if (cadreRole && cadreMap[cadreRole]) {
    practice += cadreMap[cadreRole];
  }

  // 政治理论竞赛（团队），上限8分
  practice += Math.min(calcCompScore(teamPolitical, 'team_political'), 8);

  // 政治理论竞赛（个人），上限10分
  practice += Math.min(calcCompScore(indPolitical, 'ind_political'), 10);

  // 见义勇为/拾金不昧，上限10分
  const heroMap = { national: 10, provincial: 8, city: 6, school: 5 };
  if (heroicActs) practice += Math.min(heroMap[heroicActs] || 0, 10);

  // 公益活动，上限5分
  practice += Math.min(volunteerCount * 1, 5);

  // 扣分
  practice -= absenceCount * 2;
  practice -= disciplineDeduct;

  const practiceTotal = parseFloat(Math.max(0, Math.min(17, practice)).toFixed(2));

  return {
    base,
    practice: practiceTotal,
    total: parseFloat(Math.min(25, base + practiceTotal).toFixed(2)),
  };
}

// ---- 体美劳素质（15分）----
function calcPhysical(data) {
  const {
    volunteerCount = 0,   // 青年志愿服务次数，上限5分
    clubCount = 0,        // 参加社团数，上限4分（每个2分）
    spectatorCount = 0,   // 文体活动观众次数，上限6分（每次0.3分）
    collectiveLaborCount = 0, // 集体劳动次数，上限5分
    teamComps = [],       // [{level, rank}]
    indComps = [],        // [{level, rank}]
    sciencePopCount = 0,  // 科普活动次数，上限4分
  } = data;

  let score = 0;

  score += Math.min(volunteerCount * 1, 5);
  score += Math.min(clubCount * 2, 4);
  score += Math.min(spectatorCount * 0.3, 6);
  score += Math.min(collectiveLaborCount * 0.5, 5);
  score += Math.min(calcCompScore(teamComps, 'team_physical'), 8);
  score += Math.min(calcCompScore(indComps, 'ind_physical'), 10);
  score += Math.min(sciencePopCount * 1, 4);

  return {
    total: parseFloat(Math.min(15, Math.max(0, score)).toFixed(2)),
  };
}

// ---- 通用竞赛加分计算 ----
function calcCompScore(comps, type) {
  // 团队竞赛加分表
  const teamTable = {
    national:   [8, 7, 6, 5, 4],
    provincial: [6, 5, 4, 3, 2],
    city:       [5, 4.5, 3.5, 2.5, 1.5],
    school:     [4, 3.5, 3, 2, 1],
    college:    [3, 2.5, 2, 1, 0.5],
  };
  // 个人竞赛加分表（学科/创新创业）
  const indAcademicTable = {
    national:   [10, 9, 8, 7, 4],
    provincial: [8, 7, 6, 5, 3],
    city:       [6, 5, 4, 3, 2],
    school:     [5, 4, 3, 2, 1],
    college:    [4, 3, 2, 1.5, 1],
  };
  // 个人竞赛加分表（政治理论）
  const indPoliticalTable = {
    national:   [10, 9, 8, 7, 4],
    provincial: [8, 7, 6, 5, 3],
    city:       [6, 5, 4, 3, 2],
    school:     [5, 4, 3, 2, 1],
    college:    [4, 3, 2, 1.5, 1],
  };
  // 体美劳个人竞赛加分表
  const indPhysicalTable = {
    national:   [10, 9, 8, 7, 4],
    provincial: [8, 7, 6, 5, 3],
    city:       [6, 5, 4, 3, 2],
    school:     [5, 4, 3, 2, 1],
    college:    [4, 3, 2, 1.5, 1],
  };

  const tableMap = {
    team_academic: teamTable,
    team_political: teamTable,
    team_physical: teamTable,
    ind_academic: indAcademicTable,
    ind_political: indPoliticalTable,
    ind_physical: indPhysicalTable,
  };

  const table = tableMap[type] || teamTable;

  return comps.reduce((sum, comp) => {
    const row = table[comp.level];
    if (!row) return sum;
    // rank: 1=一等奖, 2=二等奖, 3=三等奖, 4=优秀奖, 0=仅参加
    const idx = comp.rank === 0 ? 4 : comp.rank - 1;
    return sum + (row[idx] || 0);
  }, 0);
}

const CALCULATION_ARRAY_FIELDS = {
  academic: ['teamComps', 'indComps', 'innovProjects', 'socialTeam', 'socialInd', 'papers'],
  moral: ['teamPolitical', 'indPolitical'],
  physical: ['teamComps', 'indComps'],
};
const MAX_CALCULATION_ITEMS = 500;

function validateCalculationPayload(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return false;
  for (const [sectionName, arrayFields] of Object.entries(CALCULATION_ARRAY_FIELDS)) {
    const section = body[sectionName];
    if (section === undefined || section === null) continue;
    if (typeof section !== 'object' || Array.isArray(section)) return false;
    for (const field of arrayFields) {
      if (section[field] !== undefined
        && (!Array.isArray(section[field]) || section[field].length > MAX_CALCULATION_ITEMS)) {
        return false;
      }
    }
  }
  // JSON normally cannot carry NaN/Infinity, but direct callers and test
  // harnesses can. Reject those values (and negative counters) before any
  // arithmetic so score totals cannot be poisoned by non-finite input.
  const visit = (value, key = '', depth = 0) => {
    if (depth > 8) return false;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return false;
      if (value < 0) return false;
      if (/avg/i.test(key) && value > 100) return false;
      return true;
    }
    if (Array.isArray(value)) return value.every(item => visit(item, key, depth + 1));
    if (value && typeof value === 'object') {
      return Object.entries(value).every(([childKey, child]) => visit(child, childKey, depth + 1));
    }
    return value === null || ['string', 'boolean'].includes(typeof value);
  };
  if (!visit(body)) return false;
  return true;
}

// ---- 接口入口 ----
function calculate(req, res) {
  try {
    if (!validateCalculationPayload(req.body)) {
      return res.status(400).json({ success: false, message: '计算参数格式或数组长度无效' });
    }
    const { academic, moral, physical } = req.body;

    const academicResult = calcAcademic(academic || {});
    const moralResult = calcMoral(moral || {});
    const physicalResult = calcPhysical(physical || {});

    const total = parseFloat(
      (academicResult.total + moralResult.total + physicalResult.total).toFixed(2)
    );

    res.json({
      success: true,
      data: {
        academic: academicResult,
        moral: moralResult,
        physical: physicalResult,
        total,
      },
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
}

/**
 * 从数据库已审核通过的申请记录计算综测总分
 * GET /api/calculate/from-db/:userId/:semesterId
 * 规则：总分 = 思想道德得分(上限25) × 25% + 学习成绩得分(上限60) × 60% + 体美劳得分(上限15) × 15%
 * 只有 status='approved' 的记录才计入。
 */
const pool = require('../config/db');
const { STUDENT_ROLES } = require('../constants/roles');

function canReadCalculatedScore(caller, target, counselorClasses = []) {
  if (!caller || !target) return false;
  if (String(caller.id) === String(target.id)) return true;
  if (caller.role === 'school_admin') return true;
  if (caller.role === 'student') return false;
  if (caller.role === 'class_committee') {
    return Boolean(caller.class_name && target.class_name === caller.class_name
      && (caller.college_id == null || target.college_id == null
        || String(caller.college_id) === String(target.college_id)));
  }
  if (caller.role === 'counselor') {
    return Array.isArray(counselorClasses) && counselorClasses.some(scope => {
      if (typeof scope === 'string') return scope === target.class_name;
      return scope && scope.class_name === target.class_name
        && (scope.college_id == null || target.college_id == null
          || String(scope.college_id) === String(target.college_id));
    });
  }
  if (caller.role === 'college_admin') {
    return caller.college_id !== null && caller.college_id !== undefined
      && target.college_id !== null && target.college_id !== undefined
      && String(caller.college_id) === String(target.college_id);
  }
  return false;
}

function parseRouteId(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

async function calculateFromDB(req, res) {
  try {
    const { userId, semesterId } = req.params;
    const targetId = parseRouteId(userId);
    const termId = parseRouteId(semesterId);
    if (targetId === null || termId === null) {
      return res.status(400).json({ success: false, message: '用户ID或学期ID无效' });
    }

    const [[caller]] = await pool.query(
      'SELECT id, role, college_id, class_name, is_archived FROM users WHERE id=?', [req.user.id]
    );
    if (!caller || caller.is_archived) {
      return res.status(401).json({ success: false, message: '账号已失效，请重新登录' });
    }
    const [[target]] = await pool.query(
      'SELECT id, role, college_id, class_name, is_archived FROM users WHERE id=?', [targetId]
    );
    // 查自己的分数不看角色：班委（以及辅导员/院级管理员）本人同样是学生身份，
    // 他们的申报照样要审批、照样算综测分。此前一律要求 target.role === 'student'，
    // 于是班委点开「我的成绩」只会拿到 404「学生不存在」——分数根本没地方看。
    // 查别人时仍然只允许学生作为被查对象，越权面没有变化。
    const isSelf = Boolean(target) && String(caller.id) === String(targetId);
    if (!target || (!isSelf && !STUDENT_ROLES.includes(target.role))) {
      return res.status(404).json({ success: false, message: '学生不存在' });
    }
    let counselorClasses = [];
    if (caller.role === 'counselor') {
      const [rowsForCounselor] = await pool.query(
        'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [caller.id]
      );
      counselorClasses = rowsForCounselor;
    }
    if (!canReadCalculatedScore(caller, target, counselorClasses)) {
      return res.status(403).json({ success: false, message: '无权查询该学生的综测分数' });
    }
    const [[semester]] = await pool.query(
      'SELECT id FROM semesters WHERE id=?', [termId]
    );
    if (!semester) {
      return res.status(404).json({ success: false, message: '学期不存在' });
    }

    // 查出该学生本学期所有已审核通过的申请（含指标分类信息）
    const [rows] = await pool.query(
      `SELECT a.score_approved, mc1.name AS cat1_name
       FROM applications a
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'`,
      [targetId, termId]
    );

    // 按一级分类汇总 score_approved
    let academicRaw = 0, moralRaw = 0, physicalRaw = 0;
    for (const row of rows) {
      const score = parseFloat(row.score_approved) || 0;
      if (row.cat1_name === '学习成绩') academicRaw += score;
      else if (row.cat1_name === '思想道德素质') moralRaw += score;
      else if (row.cat1_name === '体美劳素质') physicalRaw += score;
    }

    // 各类满分封顶
    const academic = Math.max(0, Math.min(academicRaw, 60));
    const moral    = Math.max(0, Math.min(moralRaw,    25));
    const physical = Math.max(0, Math.min(physicalRaw, 15));

    // 加权总分
    const total = parseFloat((academic + moral + physical).toFixed(2));

    res.json({
      success: true,
      data: { academic, moral, physical, total, approvedCount: rows.length },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

module.exports = {
  calculate,
  calculateFromDB,
  canReadCalculatedScore,
  parseRouteId,
  validateCalculationPayload,
};
