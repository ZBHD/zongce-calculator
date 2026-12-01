/**
 * 防篡改契约：学生与班委能构造出的每一类越权取值。
 *
 * 前提：申报分值永远由服务端按指标配置反算，客户端数字只作一致性校验。
 * 但分值正确还不够 —— 展示口径、档位标签、说明长度同样是攻击面：
 *
 *   学生  → 用真分值配假标签（tiered_label 写「国家级」而实际按校级计分）误导审核；
 *           往 JSON/TEXT 列塞超长内容做存储滥用；
 *   班委  → 改档位时伪造档位名、偷偷改次数 count、给出不存在的档位、不写理由。
 *
 * 这里的每一条都对应一个曾经真实存在的缺口。
 */
const {
  sanitizeApplicationExtraData,
  validateExtraDataSize,
  validateRemark,
  normalizeTierSelection,
  buildTierLabel,
  MAX_EXTRA_DATA_BYTES,
  MAX_REMARK_LENGTH,
} = require('../src/services/applicationRules');

const TIERED_METRIC = {
  name: '文艺竞赛（团体）',
  score_type: 'tiered',
  score_config: { city: [5, 4.5, 3.5, 2.5, 1.5], school: [4, 3.5, 3, 2, 1], national: [8, 7, 6, 5, 4] },
};

describe('学生：展示口径字段由服务端重写', () => {
  test('伪造 tiered_label 被覆盖为真实档位名', () => {
    // 分值按校级如实计算，学生却把标签写成国家级，试图让审核人以为这是国家级奖项
    const result = sanitizeApplicationExtraData(TIERED_METRIC, {
      tiered_key: 'school', tiered_rank: 2, tiered_label: '国家级·第1名',
    });
    expect(result.tiered_label).toBe('校级·第2名');
    expect(result.tiered_key).toBe('school');
  });

  test('伪造 metric_name 被覆盖为数据库里的指标名', () => {
    const result = sanitizeApplicationExtraData(TIERED_METRIC, { metric_name: '学科竞赛（个人）' });
    expect(result.metric_name).toBe('文艺竞赛（团体）');
  });

  test('学生的档位选择本身不被篡改（只改展示口径）', () => {
    const result = sanitizeApplicationExtraData(TIERED_METRIC, { tiered_key: 'national', tiered_rank: 1 });
    expect(result.tiered_key).toBe('national');
    expect(result.tiered_rank).toBe(1);
    expect(result.tiered_label).toBe('国家级·第1名');
  });

  test('非分级指标不生成 tiered_label', () => {
    const result = sanitizeApplicationExtraData(
      { name: '英语四级', score_type: 'fixed' }, { count: 1 },
    );
    expect(result.tiered_label).toBeUndefined();
    expect(result.metric_name).toBe('英语四级');
  });

  test('其余自述字段原样保留（前端依赖它们回填）', () => {
    const result = sanitizeApplicationExtraData(TIERED_METRIC, {
      tiered_key: 'city', tiered_rank: 2, count: 1, cadre_group: 'class', score: 4.5,
    });
    expect(result.count).toBe(1);
    expect(result.cadre_group).toBe('class');
    expect(result.score).toBe(4.5);
  });

  test.each([[null], [undefined], ['字符串'], [123], [[]]])(
    '非对象 extra_data（%p）不会让重写抛错',
    (value) => {
      expect(() => sanitizeApplicationExtraData(TIERED_METRIC, value)).not.toThrow();
    },
  );
});

describe('学生：自述内容的长度与体积上限', () => {
  test('extra_data 超过 4KB 被拒绝', () => {
    const huge = { note: 'x'.repeat(MAX_EXTRA_DATA_BYTES + 1) };
    expect(validateExtraDataSize(huge)).toMatchObject({ ok: false, reason: 'extra_data_too_large' });
  });

  test('多字节内容按字节数计，不能靠中文绕过', () => {
    // 每个汉字 3 字节，1500 个即 4500 字节 > 4096
    const huge = { note: '测'.repeat(1500) };
    expect(validateExtraDataSize(huge)).toMatchObject({ ok: false, reason: 'extra_data_too_large' });
  });

  test('正常体量的 extra_data 通过', () => {
    expect(validateExtraDataSize({ course_avg: 90, metric_name: '课程平均分' }))
      .toMatchObject({ ok: true });
  });

  test('循环引用不会让体积校验抛错', () => {
    const cyclic = {};
    cyclic.self = cyclic;
    expect(validateExtraDataSize(cyclic)).toMatchObject({ ok: false, reason: 'extra_data_unserializable' });
  });

  test('remark 超过 500 字被拒绝', () => {
    expect(validateRemark('字'.repeat(MAX_REMARK_LENGTH + 1)))
      .toMatchObject({ ok: false, reason: 'remark_too_long' });
  });

  test('remark 非字符串被拒绝', () => {
    expect(validateRemark({ $ne: null })).toMatchObject({ ok: false, reason: 'remark_not_string' });
    expect(validateRemark(['a'])).toMatchObject({ ok: false, reason: 'remark_not_string' });
  });

  test('空 remark 归一为 null', () => {
    expect(validateRemark('')).toMatchObject({ ok: true, value: null });
    expect(validateRemark(null)).toMatchObject({ ok: true, value: null });
  });
});

describe('班委：改档位只能选配置里真实存在的档位', () => {
  test('接受合法的档位与名次', () => {
    expect(normalizeTierSelection(TIERED_METRIC, 'national', 3))
      .toMatchObject({ ok: true, tierKey: 'national', tierRank: 3 });
  });

  test('拒绝不存在的档位键', () => {
    expect(normalizeTierSelection(TIERED_METRIC, 'galaxy', 1))
      .toMatchObject({ ok: false, reason: 'tier_key_unknown' });
  });

  test.each(['__proto__', 'constructor', 'prototype', 'toString'])(
    '拒绝原型链上的键 %p（防原型污染）',
    (key) => {
      expect(normalizeTierSelection(TIERED_METRIC, key, 1)).toMatchObject({ ok: false });
    },
  );

  test.each([[0], [-1], [6], [1.5], ['2'], [null], [undefined], [Number.NaN], [true]])(
    '拒绝越界、非整数或非数字类型的名次 %p',
    (rank) => {
      expect(normalizeTierSelection(TIERED_METRIC, 'city', rank)).toMatchObject({ ok: false });
    },
  );

  test('名次上限受该档位实际选项数约束', () => {
    expect(normalizeTierSelection(TIERED_METRIC, 'city', 5)).toMatchObject({ ok: true });
    expect(normalizeTierSelection(TIERED_METRIC, 'city', 6)).toMatchObject({ ok: false });
  });

  test('非字符串档位键被拒绝', () => {
    expect(normalizeTierSelection(TIERED_METRIC, 123, 1)).toMatchObject({ ok: false, reason: 'tier_key_invalid' });
    expect(normalizeTierSelection(TIERED_METRIC, '', 1)).toMatchObject({ ok: false });
  });

  test('指标没有合法档位配置时一律拒绝', () => {
    expect(normalizeTierSelection({ score_config: null }, 'national', 1)).toMatchObject({ ok: false });
    expect(normalizeTierSelection({ score_config: '[1,2]' }, 'national', 1)).toMatchObject({ ok: false });
  });

  test('单值档位不接受名次', () => {
    const single = { score_config: { first: 3, second: 2 } };
    expect(normalizeTierSelection(single, 'first', null)).toMatchObject({ ok: true, tierRank: null });
    expect(normalizeTierSelection(single, 'first', 1)).toMatchObject({ ok: false, reason: 'tier_rank_not_applicable' });
  });
});

describe('班委：档位名由服务端生成，伪造无效', () => {
  test('按配置生成名次标签', () => {
    expect(buildTierLabel(TIERED_METRIC.score_config, 'national', 1)).toBe('国家级·第1名');
    expect(buildTierLabel(TIERED_METRIC.score_config, 'city', 2)).toBe('市级·第2名');
  });

  test('同档最后一名显示为「参与」（与前端口径一致）', () => {
    expect(buildTierLabel(TIERED_METRIC.score_config, 'national', 5)).toBe('国家级·参与');
  });

  test('越界名次退化为档位名，不会拼出误导性标签', () => {
    expect(buildTierLabel(TIERED_METRIC.score_config, 'national', 99)).toBe('国家级');
  });

  test('未知档位键退化为原始键，不会凭空生成国家级', () => {
    expect(buildTierLabel(TIERED_METRIC.score_config, 'galaxy', 1)).toBe('galaxy');
  });

  test('配置缺失时退化为档位名而不是抛错', () => {
    expect(buildTierLabel(null, 'national', 1)).toBe('国家级');
    expect(buildTierLabel('not-json', 'national', 1)).toBe('国家级');
  });
});

describe('单选指标：禁止用次数放大分值', () => {
  // 真实漏洞：班级学生干部（单选，班长档 3 分）提交 count=3 时，
  // 服务端返回 success 并记录了 9 分 —— 界面不显示次数选择器挡不住直接构造的请求。
  const { expectedScoreFor } = require('../src/services/applicationRules');

  const tieredSingle = {
    score_type: 'tiered', score_config: { monitor: 3, academic: 2 }, is_single_choice: 1,
  };
  const fixedSingle = { score_type: 'fixed', score_value: 2, is_single_choice: 1 };

  test('分级单选：count=1 通过', () => {
    expect(expectedScoreFor(tieredSingle, { tiered_key: 'monitor', count: 1 }))
      .toMatchObject({ ok: true, value: 3 });
  });

  test.each([2, 3, 9])('分级单选：count=%p 被拒绝', (count) => {
    expect(expectedScoreFor(tieredSingle, { tiered_key: 'monitor', count }))
      .toMatchObject({ ok: false, reason: 'count_on_single_choice' });
  });

  test('固定分单选：count=1 通过', () => {
    expect(expectedScoreFor(fixedSingle, { count: 1 })).toMatchObject({ ok: true, value: 2 });
  });

  test('固定分单选：count=5 被拒绝（否则 2 分变 10 分）', () => {
    expect(expectedScoreFor(fixedSingle, { count: 5 }))
      .toMatchObject({ ok: false, reason: 'count_on_single_choice' });
  });

  test('非单选指标仍可用次数累加', () => {
    expect(expectedScoreFor({ score_type: 'fixed', score_value: 0.5, is_single_choice: 0 }, { count: 3 }))
      .toMatchObject({ ok: true, value: 1.5 });
    expect(expectedScoreFor({ score_type: 'tiered', score_config: { national: [10, 9] }, is_single_choice: 0 },
      { tiered_key: 'national', tiered_rank: 2, count: 2 }))
      .toMatchObject({ ok: true, value: 18 });
  });
});
