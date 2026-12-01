/**
 * 审核改档位时的分值契约。
 *
 * 两个曾经真实出错的点：
 *  1. max_score 在计分办法里是「该指标的累计上限」，不是单次上限。把它当单次上限
 *     会让「报两个省级一等奖（6+6=12，指标上限 8）」被直接拒绝，而正确行为是接受
 *     申报、审核时按上限裁剪。
 *  2. 审核人把档位改高（例如省级第2名 → 国家级第3名）后，新的分值必须照常走完
 *     「指标 → 二级分类 → 合并组 → 一级大类」四层累计上限，并给出可读的提示，
 *     而不是绕过裁剪直接落库。
 */
const {
  validateSingleAwardScore,
  applyCumulativeCaps,
  expectedScoreFor,
} = require('../src/services/applicationRules');

/** 按 SQL 特征返回不同层级的「已累计分值」。 */
function makeConn(totals = {}) {
  const calls = [];
  return {
    calls,
    query: jest.fn(async (sql, params) => {
      calls.push({ sql, params });
      if (/a\.metric_id = \?/.test(sql)) return [[{ total: totals.metric ?? 0 }]];
      if (/mc1\.name = \?/.test(sql)) return [[{ total: totals.l1 ?? 0 }]];
      if (/m\.name IN/.test(sql)) return [[{ total: totals.group ?? 0 }]];
      if (/mc2\.name = \?/.test(sql)) return [[{ total: totals.cat2 ?? 0 }]];
      return [[{ total: 0 }]];
    }),
  };
}

const BASE = {
  userId: 10, semesterId: 2, applicationId: 99,
  cat2Name: '专业技能', cat1Name: '学习成绩',
  metricId: 9, metricName: '学科竞赛（个人）', metricMaxScore: 10,
};

describe('单次分值校验：累计上限不是单次上限', () => {
  test('加分项：单条 6 分不因指标累计上限 8 而被拒', () => {
    expect(validateSingleAwardScore(6, { maxScore: 8, isDeduction: false }))
      .toMatchObject({ ok: true, value: 6 });
  });

  test('加分项：单条 8 分等于累计上限，通过', () => {
    expect(validateSingleAwardScore(8, { maxScore: 8, isDeduction: false }))
      .toMatchObject({ ok: true, value: 8 });
  });

  test('加分项：负数仍然拒绝', () => {
    expect(validateSingleAwardScore(-1, { maxScore: 8, isDeduction: false }))
      .toMatchObject({ ok: false, reason: 'score_below_min' });
  });

  test('扣分项：max_score 仍是扣分下限（-max）', () => {
    expect(validateSingleAwardScore(-2, { maxScore: 2, isDeduction: true }))
      .toMatchObject({ ok: true, value: -2 });
    expect(validateSingleAwardScore(-3, { maxScore: 2, isDeduction: true }))
      .toMatchObject({ ok: false, reason: 'score_below_min' });
  });

  test('非有限分值一律拒绝', () => {
    expect(validateSingleAwardScore(Number.NaN, { maxScore: 8 })).toMatchObject({ ok: false });
  });
});

describe('改档位反算：档位决定分值，不采信前端数字', () => {
  const metric = {
    score_type: 'tiered',
    score_config: { provincial: [8, 7, 6, 5, 3], national: [10, 9, 8, 7, 5] },
  };

  test('省级第2名 → 国家级第3名：7 分变 8 分', () => {
    expect(expectedScoreFor(metric, { tiered_key: 'provincial', tiered_rank: 2 }))
      .toMatchObject({ ok: true, value: 7 });
    expect(expectedScoreFor(metric, { tiered_key: 'national', tiered_rank: 3 }))
      .toMatchObject({ ok: true, value: 8 });
  });

  test('降低标准同样成立：国家级第1名 → 省级第1名：10 分变 8 分', () => {
    expect(expectedScoreFor(metric, { tiered_key: 'national', tiered_rank: 1 }))
      .toMatchObject({ ok: true, value: 10 });
    expect(expectedScoreFor(metric, { tiered_key: 'provincial', tiered_rank: 1 }))
      .toMatchObject({ ok: true, value: 8 });
  });

  test('同档多个奖项按次数累加', () => {
    expect(expectedScoreFor(metric, { tiered_key: 'national', tiered_rank: 3, count: 2 }))
      .toMatchObject({ ok: true, value: 16 });
  });

  test('无效档位被拒绝', () => {
    expect(expectedScoreFor(metric, { tiered_key: 'galaxy', tiered_rank: 1 }))
      .toMatchObject({ ok: false });
  });
});

describe('改档位提高分值后的累计上限裁剪', () => {
  test('指标累计上限：已有 5 分、上限 10，改档得 8 分 → 裁到 5 分并提示', async () => {
    const conn = makeConn({ metric: 5 });
    const result = await applyCumulativeCaps(conn, { ...BASE, score: 8 });
    expect(result.score).toBe(5);
    expect(result.warnings.join('')).toContain('学科竞赛（个人）');
    expect(result.warnings.join('')).toContain('上限 10 分');
  });

  test('二级分类上限：专业技能已累计 9 分、上限 10 → 本次最多 1 分', async () => {
    const conn = makeConn({ metric: 0, cat2: 9 });
    const result = await applyCumulativeCaps(conn, { ...BASE, score: 8 });
    expect(result.score).toBe(1);
    expect(result.warnings.join('')).toContain('专业技能');
  });

  test('一级大类上限：学习成绩已累计 58 分、上限 60 → 本次最多 2 分', async () => {
    const conn = makeConn({ metric: 0, cat2: 0, l1: 58 });
    const result = await applyCumulativeCaps(conn, { ...BASE, score: 8 });
    expect(result.score).toBe(2);
    expect(result.warnings.join('')).toContain('学习成绩');
  });

  test('已顶满上限时裁到 0 分而不是负数', async () => {
    const conn = makeConn({ metric: 10 });
    const result = await applyCumulativeCaps(conn, { ...BASE, score: 8 });
    expect(result.score).toBe(0);
  });

  test('未超上限时不改动、不产生提示', async () => {
    const conn = makeConn({ metric: 2, cat2: 2, l1: 10 });
    const result = await applyCumulativeCaps(conn, { ...BASE, score: 4 });
    expect(result.score).toBe(4);
    expect(result.warnings).toHaveLength(0);
  });

  test('扣分项不设累计上限，保持原值', async () => {
    const conn = makeConn({ metric: 100 });
    const result = await applyCumulativeCaps(conn, {
      ...BASE, score: -2, metricName: '课程不及格', metricMaxScore: 2, isDeduction: true,
    });
    expect(result.score).toBe(-2);
  });

  test('三层各自查一次累计（指标 / 二级分类 / 一级大类）', async () => {
    const conn = makeConn({ metric: 0, cat2: 0, l1: 0 });
    await applyCumulativeCaps(conn, { ...BASE, score: 3 });
    const sqls = conn.calls.map(c => c.sql).join('\n');
    expect(sqls).toMatch(/a\.metric_id = \?/);
    expect(sqls).toMatch(/mc2\.name = \?/);
    expect(sqls).toMatch(/mc1\.name = \?/);
  });
});

describe('合并封顶配置', () => {
  const { CAP_GROUPS, CAT_CAPS } = require('../src/services/applicationRules');

  test('学生干部类有 10 分合并上限（文档思想道德素质 4)：担任不同级别学生干部上限10分）', () => {
    const cadre = CAP_GROUPS.find(g => g.label === '学生干部加分');
    expect(cadre).toBeTruthy();
    expect(cadre.cap).toBe(10);
    // 文档 4) 的 (1)~(5) 五类干部都要计入同一个上限
    expect(cadre.metrics).toEqual(expect.arrayContaining([
      '班级学生干部', '学院学生会干部', '学院社团干部', '学校学生组织干部', '学校社团负责人',
    ]));
  });

  test('竞赛类不做合并封顶（文档逐条独立封顶，无「合计不超过」表述）', () => {
    // 团体竞赛 8 + 创新创业孵化 4 若被合并裁到 8，会少算学生的分
    const merged = CAP_GROUPS.filter(g =>
      g.metrics.includes('学科竞赛（团体）') || g.metrics.includes('创新创业孵化项目'));
    expect(merged).toHaveLength(0);
  });

  test('合并组按指标名匹配而不是分类名', async () => {
    const probe = { metrics: ['学科竞赛（团体）', '创新创业孵化项目'], cap: 8, label: '测试用临时组' };
    CAP_GROUPS.push(probe);
    try {
      const conn = makeConn({ metric: 0, group: 3 });
      // 必须是被配置进组的那个指标名，否则不会触发合并组裁剪
      const result = await applyCumulativeCaps(conn, {
        ...BASE, metricName: '学科竞赛（团体）', score: 6,
      });
      const groupSql = conn.calls.map(c => c.sql).find(s => /m\.name IN/.test(s));
      expect(groupSql).toBeTruthy();
      // 组内已累计 3 分、上限 8 分 → 本次最多 5 分
      expect(result.score).toBe(5);
    } finally {
      // 只移除本次加进去的那一个，不能用 length=0 ——
      // 那会把真实的「学生干部加分」组一起清掉，污染同进程内的其他用例。
      const i = CAP_GROUPS.indexOf(probe);
      if (i >= 0) CAP_GROUPS.splice(i, 1);
    }
  });

  test('干部类合并上限实际生效：已用 8 分，再报 3 分只放行 2 分', async () => {
    const conn = makeConn({ metric: 0, group: 8 });
    const result = await applyCumulativeCaps(conn, {
      ...BASE, metricName: '学院社团干部', score: 3,
    });
    expect(result.score).toBe(2);
    expect(result.warnings.join('')).toContain('学生干部加分');
  });

  test('CAT_CAPS 不含臆造的「体美劳基础」上限', () => {
    expect(CAT_CAPS['体美劳基础']).toBeUndefined();
    expect(CAT_CAPS['体美劳实践']).toBe(15);
    expect(CAT_CAPS['专业技能']).toBe(10);
  });
});
