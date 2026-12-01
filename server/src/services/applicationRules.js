'use strict';

/**
 * Shared validation for application input and state transitions.
 * Controllers keep ownership and database checks; this module only handles
 * deterministic value rules so the same contract is used by every path.
 */

function validateScore(rawScore, options = {}) {
  const { maxScore = null, minScore = null, isDeduction = false } = options;
  if (rawScore === null || rawScore === undefined || rawScore === ''
    || typeof rawScore === 'boolean' || (typeof rawScore !== 'number' && typeof rawScore !== 'string')) {
    return { ok: false, reason: 'score_not_finite' };
  }
  const value = typeof rawScore === 'number' ? rawScore : Number(rawScore);
  if (!Number.isFinite(value)) {
    return { ok: false, reason: 'score_not_finite' };
  }

  const max = maxScore === null || maxScore === undefined || maxScore === ''
    ? null
    : Number(maxScore);
  if (max !== null && (!Number.isFinite(max) || max < 0)) {
    return { ok: false, reason: 'metric_max_invalid' };
  }

  const configuredMin = minScore === null || minScore === undefined || minScore === ''
    ? null : Number(minScore);
  if (configuredMin !== null && (!Number.isFinite(configuredMin) || configuredMin > 0)) {
    return { ok: false, reason: 'metric_min_invalid' };
  }
  const lowerBound = isDeduction
    ? (max !== null ? -max : (configuredMin !== null ? configuredMin : -100))
    : 0;
  if (value < lowerBound) {
    return { ok: false, reason: 'score_below_min' };
  }
  if (max !== null && value > max) {
    return { ok: false, reason: 'score_above_max' };
  }
  return { ok: true, value };
}

/**
 * 单次申报／审核的分值校验。
 *
 * 计分办法里的 max_score 是「该指标的**累计**上限」（学科竞赛团体 8、论文发表 10、
 * 职业资格证书 6…），累计封顶由 applyCumulativeCaps 在审核时完成。它不是单次上限：
 * 学生本来就允许报多个奖项、累计到上限为止。此前三条写入路径都把 max_score 当单次
 * 上限传进 validateScore，于是「报两个省级一等奖（6+6=12，指标上限 8）」会被 400
 * 直接拒掉，正确的行为是接受申报、审核时裁到 8 分。
 *
 * 加分项因此不做单次上限校验；扣分项仍需要 max_score —— 它是「扣分累计」下限（-max）
 * 的来源。
 */
function validateSingleAwardScore(rawScore, options = {}) {
  const { maxScore = null, isDeduction = false } = options;
  return validateScore(rawScore, {
    isDeduction,
    maxScore: isDeduction ? maxScore : null,
  });
}

function parseConfig(config) {
  if (config === null || config === undefined || config === '') return null;
  if (typeof config === 'string') {
    try { return JSON.parse(config); } catch { return null; }
  }
  return config;
}

// 档位标识 → 中文名。这是**服务端权威副本**：审核改档位时档位名由服务端生成，
// 绝不采信前端传入的 tiered_label。否则恶意审核人可以传
//   { tiered_key: 'national', tiered_label: '校级·参与' }
// 拿到国家级的分值却在界面与导出里显示成校级，把改档行为掩盖过去。
const TIER_LABELS = {
  national: '国家级', provincial: '省级', city: '市级', school: '校级', college: '院级',
  '1a': '一级甲等', '1b': '一级乙等', '2a': '二级甲等', '2b': '二级乙等',
  1: '一级', 2: '二级', 3: '三级', 4: '四级',
  A: 'A类', B: 'B类', C: 'C类', D: 'D类', E: 'E类',
  monitor: '班长', league: '团支书', academic: '学习委员', other_class: '其他班委',
  su1: '学生会主席', su2: '学生会副主席', su3: '学生会副主席',
  su_dept1: '部长', su_dept23: '副部长', su_member: '干事',
  // 社团干部（思想道德素质 4-(3)）
  club1: '社团第一负责人', club2: '社团第二负责人', club_member: '社团干事',
  // 学校学生组织干部（4-(4)）
  school_dept: '学校部长及以上', school_member: '学校委员',
  // 班级干部补充职务（4-(1)）
  dorm_leader: '宿舍长', course_rep: '课代表', messenger: '通信员',
  // 违反校纪校规处分（思想素养实践 10)
  college_liuxiao: '学院留校察看', college_jiguo: '学院记过',
  college_yanzhong: '学院严重警告', college_jinggao: '学院警告', college_tongbao: '学院通报批评',
  school_liuxiao: '学校留校察看', school_jiguo: '学校记过',
  school_yanzhong: '学校严重警告', school_jinggao: '学校警告', school_tongbao: '学校通报批评',
};

/**
 * 由服务端根据指标配置生成档位名（与前端展示口径一致）。
 * @returns {string} 例如「国家级·第3名」「校级·参与」；无法确定时回退为 key。
 */
function buildTierLabel(scoreConfig, tierKey, tierRank) {
  const label = Object.prototype.hasOwnProperty.call(TIER_LABELS, tierKey) ? TIER_LABELS[tierKey] : String(tierKey);
  const config = parseConfig(scoreConfig);
  if (!config || !Object.prototype.hasOwnProperty.call(config, tierKey)) return label;
  const option = config[tierKey];
  if (!Array.isArray(option) || option.length === 0) return label;
  const rank = Number(tierRank);
  if (!Number.isInteger(rank) || rank < 1 || rank > option.length) return label;
  // 与前端一致：同档最后一个名次显示为「参与」
  const rankLabel = rank === option.length && option.length > 1 ? '参与' : `第${rank}名`;
  return `${label}·${rankLabel}`;
}

/**
 * 校验并规范化一个档位选择。审核改档位只接受这三个字段的**严格**形态，
 * 任何不合规的取值都拒绝，避免把脏档位写进 extra_data。
 */
function normalizeTierSelection(metric = {}, tierKey, tierRank) {
  const config = parseConfig(metric.score_config);
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ok: false, reason: 'tier_config_invalid' };
  }
  if (typeof tierKey !== 'string' || !tierKey) return { ok: false, reason: 'tier_key_invalid' };
  // 只接受配置里真实存在的档位键，顺带挡掉 __proto__ / constructor 这类原型键
  if (!Object.prototype.hasOwnProperty.call(config, tierKey)) {
    return { ok: false, reason: 'tier_key_unknown' };
  }
  const option = config[tierKey];
  if (Array.isArray(option)) {
    // 名次必须是**数字类型**的整数：Number('2') 这类宽松转换会把「本来就不合法的
    // 输入形态」也放进来，严格拒绝能压缩可构造的输入面（前端传的是 JSON 数字）。
    if (typeof tierRank !== 'number' || !Number.isInteger(tierRank)
      || tierRank < 1 || tierRank > option.length) {
      return { ok: false, reason: 'tier_rank_invalid' };
    }
    return { ok: true, tierKey, tierRank, optionCount: option.length };
  }
  // 单值档位（非数组）不接受名次
  if (tierRank !== undefined && tierRank !== null && tierRank !== '') {
    return { ok: false, reason: 'tier_rank_not_applicable' };
  }
  return { ok: true, tierKey, tierRank: null, optionCount: 1 };
}

function numbersClose(a, b) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.011;
}

// extra_data 是学生自述内容，必须限长：它是 JSON 列，放任学生塞任意大的对象
// 既能撑大存储，也能把审核端的展示区刷爆。
const MAX_EXTRA_DATA_BYTES = 4096;
const MAX_REMARK_LENGTH = 500;

/**
 * 规范化学生提交的 extra_data（服务端权威口径）。
 *
 * extra_data 承载学生的申报事实（课程均分、档位选择、次数），这些必须保留 —— 它们
 * 参与分值反算，且前端依赖它们回填。但其中有两个字段会直接影响审核人的判断，不能
 * 由学生自说自话：
 *
 *   · tiered_label：审核端、我的申报、导出都直接展示它。学生只要传
 *     { tiered_key: 'school', tiered_label: '国家级·第1名' }，分值按校级如实计算，
 *     审核人看到的却是「国家级」—— 用真分值配假标签，把审核引向错误结论。
 *   · metric_name：同理会造成展示口径与数据库不一致。
 *
 * 这两个字段一律由服务端按指标配置重新生成，其余字段原样保留。
 */
function sanitizeApplicationExtraData(metric = {}, extraData = {}) {
  const data = extraData && typeof extraData === 'object' && !Array.isArray(extraData)
    ? { ...extraData }
    : {};
  if (metric.name) data.metric_name = metric.name;
  if (metric.score_type === 'tiered') {
    const tierKey = data.tiered_key ?? data.tieredKey ?? data.key;
    const tierRank = data.tiered_rank ?? data.rank;
    if (tierKey !== undefined && tierKey !== null) {
      data.tiered_label = buildTierLabel(metric.score_config, tierKey, tierRank);
    }
  }
  return data;
}

/** extra_data 体积校验（以序列化后的字节数计，避免多字节内容绕过）。 */
function validateExtraDataSize(extraData) {
  let serialized;
  try {
    serialized = JSON.stringify(extraData ?? {});
  } catch {
    return { ok: false, reason: 'extra_data_unserializable' };
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_EXTRA_DATA_BYTES) {
    return { ok: false, reason: 'extra_data_too_large' };
  }
  return { ok: true, value: serialized };
}

/** 申报说明长度校验。 */
function validateRemark(remark) {
  if (remark === undefined || remark === null || remark === '') return { ok: true, value: null };
  if (typeof remark !== 'string') return { ok: false, reason: 'remark_not_string' };
  if (remark.length > MAX_REMARK_LENGTH) return { ok: false, reason: 'remark_too_long' };
  return { ok: true, value: remark };
}

/**
 * Derive the submitted score from the metric definition and extra_data.
 * The client value is retained only as a consistency check; it is never the
 * source of truth for fixed, tiered, or formula metrics.
 */
/**
 * 只按指标规则算出「应有分值」，不与任何申报值比对。
 * 审核人改正档位／次数时需要它反算分值，而不该采信前端传来的数字。
 * 返回 { ok: true, value: <未取整的期望值> } 或 { ok: false, reason }。
 */
function expectedScoreFor(metric = {}, extraData = {}) {
  const data = extraData && typeof extraData === 'object' && !Array.isArray(extraData) ? extraData : {};
  const type = metric.score_type || 'fixed';
  let expected;

  if (type === 'formula') {
    const averageRaw = data.course_avg ?? data.avg_score ?? data.courseAvg;
    const average = typeof averageRaw === 'number' ? averageRaw : Number(averageRaw);
    if (!Number.isFinite(average) || average < 0 || average > 100) {
      return { ok: false, reason: 'formula_input_invalid' };
    }
    expected = Math.min(50, average * 0.5);
  } else if (type === 'tiered') {
    const config = parseConfig(metric.score_config);
    const key = data.tiered_key ?? data.tieredKey ?? data.key;
    if (key === undefined || key === null || config === null) {
      return { ok: false, reason: 'tier_selection_invalid' };
    }
    let selected = config[key];
    if (Array.isArray(selected)) {
      const rankRaw = data.rank ?? data.tiered_rank;
      const rank = Number(rankRaw);
      if (Number.isInteger(rank) && rank >= 0 && rank <= selected.length) {
        selected = selected[rank === 0 ? selected.length - 1 : rank - 1];
      } else {
        const supplied = Number(data.score);
        const matches = Number.isFinite(supplied) ? selected.filter(v => Number(v) === supplied) : [];
        if (matches.length !== 1) return { ok: false, reason: 'tier_selection_invalid' };
        selected = matches[0];
      }
    } else if (selected && typeof selected === 'object') {
      selected = selected.score;
    }
    expected = Number(selected);
    if (!Number.isFinite(expected)) return { ok: false, reason: 'tier_selection_invalid' };
    // 同一档位可能拿到多个同级别奖项（例如两个省级一等奖），按次数累加；
    // 累计上限由该指标自身的 max_score 兜住（见 applyCumulativeCaps）。
    const tierCountRaw = data.count === undefined || data.count === null || data.count === '' ? 1 : data.count;
    const tierCount = typeof tierCountRaw === 'number' ? tierCountRaw : Number(tierCountRaw);
    if (!Number.isInteger(tierCount) || tierCount < 1 || tierCount > 20) {
      return { ok: false, reason: 'count_invalid' };
    }
    // 单选指标（学生干部等）分值固定：count 只允许 1。否则构造 count=3 就能把
    // 「班长 3 分」放大成 9 分 —— 界面不显示次数选择器并不能挡住直接构造的请求。
    if (Number(metric.is_single_choice) === 1 && tierCount !== 1) {
      return { ok: false, reason: 'count_on_single_choice' };
    }
    expected *= tierCount;
  } else {
    const unitRaw = metric.score_value;
    const unit = typeof unitRaw === 'number' ? unitRaw : Number(unitRaw);
    if (!Number.isFinite(unit)) return { ok: false, reason: 'metric_value_invalid' };
    const countRaw = data.count === undefined || data.count === null || data.count === '' ? 1 : data.count;
    const count = typeof countRaw === 'number' ? countRaw : Number(countRaw);
    if (!Number.isInteger(count) || count < 1 || count > 20 || (metric.is_one_time && count !== 1)) {
      return { ok: false, reason: 'count_invalid' };
    }
    // 同分级分支：单选指标不允许次数放大
    if (Number(metric.is_single_choice) === 1 && count !== 1) {
      return { ok: false, reason: 'count_on_single_choice' };
    }
    expected = unit * count;
  }

  if (!Number.isFinite(expected)) return { ok: false, reason: 'expected_score_invalid' };
  return { ok: true, value: expected };
}

/**
 * 校验学生申报的分值是否与指标规则一致，一致才接受。
 * 比对逻辑与取值计算已拆开：审核人改正档位时只需要 expectedScoreFor。
 */
function resolveClaimedScore(metric = {}, rawScore, extraData = {}) {
  const computed = expectedScoreFor(metric, extraData);
  if (!computed.ok) return computed;
  const submitted = typeof rawScore === 'number' ? rawScore : Number(rawScore);
  if (!numbersClose(submitted, computed.value)) {
    return { ok: false, reason: 'score_mismatch', expected: computed.value };
  }
  return { ok: true, value: Number(computed.value.toFixed(2)) };
}

function validateAttachments(rawAttachments) {
  if (rawAttachments === undefined || rawAttachments === null) {
    return { ok: rawAttachments === undefined, value: [] };
  }
  if (!Array.isArray(rawAttachments)) {
    return { ok: false, reason: 'attachments_not_array' };
  }

  if (rawAttachments.length > 20) return { ok: false, reason: 'too_many_attachments' };
  const value = [];
  const seen = new Set();
  for (const item of rawAttachments) {
    if (typeof item !== 'string' || !item || item.length > 512) {
      return { ok: false, reason: 'attachment_invalid' };
    }
    // Only accept server-generated relative upload paths.  Do not normalize
    // before checking, otherwise traversal segments could be hidden.
    if (!/^\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(item)
      || item.includes('..') || item.includes('\\') || item.endsWith('/')) {
      return { ok: false, reason: 'attachment_path_invalid' };
    }
    if (seen.has(item)) return { ok: false, reason: 'duplicate_attachment' };
    seen.add(item);
    value.push(item);
  }
  return { ok: true, value };
}

const ALLOWED_TRANSITIONS = new Map([
  ['pending', new Set(['approved', 'rejected'])],
  ['rejected', new Set(['appealing'])],
  ['appealing', new Set(['approved', 'rejected'])],
]);

function canTransitionStatus(from, to) {
  return Boolean(ALLOWED_TRANSITIONS.get(from)?.has(to));
}

// ── 累加上限 ────────────────────────────────────────────────────────────────
// 这三张表是计分办法里「封顶」规则的唯一来源（key 必须与 metric_categories.name
// 完全一致）。审批与申诉两条写入路径必须共用同一个裁剪函数：此前只有审批路径做了
// 裁剪，申诉路径直接落库，学生只要刻意被驳回一次、再申诉「批准」，就能把同一二级
// 分类顶穿上限。
// 二级分类（即计分办法里的「板块」）上限。键必须与 metric_categories.name 完全一致：
// 此前这里填的是指标名（学科竞赛（团体）等），而调用方传入的是二级分类名
// （专业技能/思想素养实践/体美劳实践…），两者完全对不上，导致这一段裁剪从未生效。
// 数值来自计分办法：专业成绩 50 / 专业技能 10 / 思想素养基础 8 / 思想素养实践 17 / 体美劳实践 15。
const CAT_CAPS = {
  '专业成绩': 50,      // 学习成绩 60 = 专业成绩 50 + 专业技能 10
  '专业技能': 10,
  '思想素养基础': 8,   // 思想道德素质 25 = 基础 8 + 实践 17
  '思想素养实践': 17,
  '体美劳实践': 15,    // 体美劳素质 15 全部为实践分，无基础分
  // 注：不再为「体美劳基础」配置上限。该二级分类下没有指标，且计分办法中体美劳
  // 素质 15 分全为实践分，配一个 8 分上限属于臆造的规则。
};

// 跨指标合并上限组：组内指标累计不超过 cap。
//
// 当前为空，且**这是有意的**：逐条核对《信息工程学院学生综合测评计分办法（2024版
// 试行）》后，每一条都是「上限达到 X 分不再累计」的单项封顶（团体竞赛 8、创新
// 创业孵化项目 4、教师科研/教研项目 6…），并没有任何「两项合计不超过」的表述。
//
// 此前这里写的是 { cats: ['学科竞赛（团体）', '创新创业项目'], cap: 8 }：
//   - '学科竞赛（团体）'、'创新创业项目' 是**指标名**，不是二级分类名（真实分类只有
//     专业成绩/专业技能/思想素养基础/思想素养实践/体美劳基础/体美劳实践），因此
//     这段上限从未生效 —— 属于「因为写错而恰好没有误裁」；
//   - 一旦有人把键名改成能匹配上的值，团体竞赛 8 分 + 创新创业孵化 4 分就会被合并
//     裁到 8 分，与计分办法不符，直接少算学生的分。
//
// 保留这一机制：若某学院确有合并封顶规定，按**指标名**填入 metrics 即可。
const CAP_GROUPS = [
  // 学生干部合计上限。文档思想道德素质 4) 开头：「担任不同级别学生干部适当加分，
  // 上限达到10分不再累加」—— 这个 10 分是**跨所有干部类别合计**的（班级干部 +
  // 学院学生会 + 学院社团 + 学校学生组织 + 学校社团）。此前每个干部指标各自
  // max_score=10 且无合并封顶，一个人最多可拿 5×10=50 分，与文档相差五倍。
  {
    metrics: ['班级学生干部', '学院学生会干部', '学院社团干部', '学校学生组织干部', '学校社团负责人'],
    cap: 10,
    label: '学生干部加分',
  },
];

// 一级大类上限
const L1_CAPS = { '学习成绩': 60, '思想道德素质': 25, '体美劳素质': 15 };

/**
 * 在「二级分类 / 跨分类合并组 / 一级大类」三重上限下裁剪一条申报的分值。
 * 必须在调用方已开启的事务连接上执行（审批与申诉路径都持有该申请行的 FOR UPDATE）。
 *
 * @returns {{ score: number, warnings: string[] }}
 */
async function applyCumulativeCaps(conn, {
  userId, semesterId, applicationId, cat2Name, cat1Name, score,
  metricId, metricName, metricMaxScore, isDeduction = false,
}) {
  let finalScore = score;
  const warnings = [];
  if (!Number.isFinite(finalScore)) return { score: finalScore, warnings };

  const usedBy = async (sql, params) => {
    const [rows] = await conn.query(sql, params);
    return parseFloat(rows[0].total) || 0;
  };

  // ① 同一指标的累计上限。计分办法里的「上限达到X分不再累加」是按**条目**定义的
  //    （学科竞赛（团体）8、论文发表 10、职业资格证书 6…），而这些数值正是各指标
  //    自身的 max_score。放在最前面裁剪，学生最直接的体感就是这个。
  //    扣分项（负分）按办法是「扣分累计」，不设上限。
  const metricCap = Number(metricMaxScore);
  if (metricId && !isDeduction && Number.isFinite(metricCap) && metricCap > 0) {
    const used = await usedBy(
      `SELECT COALESCE(SUM(a.score_approved), 0) AS total
       FROM applications a
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
         AND a.metric_id = ? AND a.id != ?`,
      [userId, semesterId, metricId, applicationId],
    );
    const remain = Math.max(0, metricCap - used);
    if (finalScore > remain) {
      warnings.push(`「${metricName || '该项目'}」已累计 ${used} 分，上限 ${metricCap} 分，本次最多可加 ${remain} 分，已自动裁剪`);
      finalScore = remain;
    }
  }

  const cat2Cap = CAT_CAPS[cat2Name];
  if (cat2Cap !== undefined) {
    const used = await usedBy(
      `SELECT COALESCE(SUM(a.score_approved), 0) AS total
       FROM applications a
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
         AND mc2.name = ? AND a.id != ?`,
      [userId, semesterId, cat2Name, applicationId],
    );
    const remain = Math.max(0, cat2Cap - used);
    if (finalScore > remain) {
      warnings.push(`「${cat2Name}」已累计 ${used} 分，上限 ${cat2Cap} 分，本次最多可加 ${remain} 分，已自动裁剪`);
      finalScore = remain;
    }
  }

  // 合并组按**指标名**匹配：合并封顶说的是「这几项加起来不超过 X 分」，
  // 单位是指标，不是分类（原来的 cats 用的是分类名，永远匹配不上）。
  const group = CAP_GROUPS.find(g => Array.isArray(g.metrics) && g.metrics.includes(metricName));
  if (group) {
    const placeholders = group.metrics.map(() => '?').join(',');
    const used = await usedBy(
      `SELECT COALESCE(SUM(a.score_approved), 0) AS total
       FROM applications a
       JOIN metrics m ON a.metric_id = m.id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
         AND m.name IN (${placeholders}) AND a.id != ?`,
      [userId, semesterId, ...group.metrics, applicationId],
    );
    const remain = Math.max(0, group.cap - used);
    if (finalScore > remain) {
      warnings.push(`「${group.label}」已累计 ${used} 分，合并上限 ${group.cap} 分，本次最多可加 ${remain} 分，已自动裁剪`);
      finalScore = remain;
    }
  }

  const l1Cap = L1_CAPS[cat1Name];
  if (l1Cap !== undefined) {
    const used = await usedBy(
      `SELECT COALESCE(SUM(a.score_approved), 0) AS total
       FROM applications a
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
         AND mc1.name = ? AND a.id != ?`,
      [userId, semesterId, cat1Name, applicationId],
    );
    const remain = Math.max(0, l1Cap - used);
    if (finalScore > remain) {
      warnings.push(`「${cat1Name}」已累计 ${used} 分，大类上限 ${l1Cap} 分，本次最多可加 ${remain} 分，已自动裁剪`);
      finalScore = remain;
    }
  }

  return { score: finalScore, warnings };
}

module.exports = {
  validateScore, validateSingleAwardScore, validateAttachments, canTransitionStatus, resolveClaimedScore,
  expectedScoreFor, applyCumulativeCaps, CAT_CAPS, CAP_GROUPS, L1_CAPS,
  normalizeTierSelection, buildTierLabel, TIER_LABELS,
  sanitizeApplicationExtraData, validateExtraDataSize, validateRemark,
  MAX_EXTRA_DATA_BYTES, MAX_REMARK_LENGTH,
};
