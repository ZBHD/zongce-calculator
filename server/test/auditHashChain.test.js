/**
 * 审计哈希链契约。
 *
 * 链的价值在于：任何对 audit_events 的直接改动（拿到 DB 凭据后 UPDATE 一行、
 * DELETE 一条不利记录）都无法再悄悄发生。这些测试锁定三件事：
 *   1. 改动任一参与判定的字段 → 该行 entry_hash 必然变化 → 校验时暴露；
 *   2. 前驱哈希参与计算 → 删掉中间一条会让其后所有记录的 prev_hash 对不上；
 *   3. 字段书写顺序不影响哈希 → 不会因为对象键序差异误报。
 */
jest.mock('../src/config/db', () => ({ query: jest.fn(), getConnection: jest.fn() }));
jest.mock('../src/middleware/securityLog', () => ({ securityLog: jest.fn() }));

const { canonicalRecord, hashEntry, GENESIS_HASH, REQUIRED_EVENT_TYPES } = require('../src/services/auditLogger');

const BASE = {
  event_type: 'application.reviewed',
  actor_id: 6,
  tenant_id: 2,
  request_id: 'req-abc',
  ip: '10.0.0.1',
  user_agent: 'jest',
  outcome: 'success',
  actor_role: 'class_committee',
  failure_reason: null,
  target_type: 'application',
  target_id: '36',
  metadata: '{"status":"approved"}',
  before_state: '{"score":1}',
  after_state: '{"score":2}',
};

describe('哈希链：内容完整性', () => {
  test('同样内容算出同样的哈希', () => {
    expect(hashEntry(GENESIS_HASH, BASE)).toBe(hashEntry(GENESIS_HASH, BASE));
  });

  test.each([
    ['event_type', { event_type: 'application.created' }],
    ['actor_id', { actor_id: 7 }],
    ['outcome', { outcome: 'denied' }],
    ['actor_role', { actor_role: 'student' }],
    ['target_id', { target_id: '37' }],
    ['metadata', { metadata: '{"status":"rejected"}' }],
    ['before_state', { before_state: '{"score":99}' }],
    ['after_state', { after_state: '{"score":99}' }],
    ['failure_reason', { failure_reason: '被驳回' }],
    ['ip', { ip: '10.9.9.9' }],
    ['user_agent', { user_agent: 'curl' }],
    ['request_id', { request_id: 'req-evil' }],
    ['tenant_id', { tenant_id: 9 }],
  ])('改写 %s 后哈希必然变化', (_field, patch) => {
    const mutated = { ...BASE, ...patch };
    expect(hashEntry(GENESIS_HASH, mutated)).not.toBe(hashEntry(GENESIS_HASH, BASE));
  });

  test('前驱哈希参与计算：换前驱则本条哈希不同', () => {
    const a = hashEntry(GENESIS_HASH, BASE);
    const b = hashEntry('a'.repeat(64), BASE);
    expect(a).not.toBe(b);
  });

  test('字段书写顺序不影响哈希（规范化只取固定字段列表）', () => {
    const reordered = {};
    for (const key of Object.keys(BASE).reverse()) reordered[key] = BASE[key];
    expect(hashEntry(GENESIS_HASH, reordered)).toBe(hashEntry(GENESIS_HASH, BASE));
  });

  test('规范化输出只包含参与判定的字段，顺序固定', () => {
    const parsed = JSON.parse(canonicalRecord({ ...BASE, id: 123, created_at: '2026-01-01' }));
    // id / created_at 由数据库生成，不参与哈希（否则时间精度差异会造成误报）
    expect(parsed).toHaveLength(14);
    expect(parsed[0]).toBe('application.reviewed');
    expect(canonicalRecord(BASE)).toBe(JSON.stringify(parsed));
  });

  test('哈希为 64 位十六进制（SHA-256）', () => {
    expect(hashEntry(GENESIS_HASH, BASE)).toMatch(/^[0-9a-f]{64}$/);
  });

  test('字段为 null 与空字符串产生不同哈希（不会被静默归一）', () => {
    const nulled = { ...BASE, failure_reason: null };
    const emptied = { ...BASE, failure_reason: '' };
    expect(hashEntry(GENESIS_HASH, nulled)).not.toBe(hashEntry(GENESIS_HASH, emptied));
  });
});

describe('删除记录必然断链', () => {
  test('链式构造中删掉中间一条，后续记录的 prev_hash 对不上', () => {
    const records = [
      { ...BASE, target_id: '1' },
      { ...BASE, target_id: '2' },
      { ...BASE, target_id: '3' },
    ];
    // 构造链
    const chain = [];
    let prev = GENESIS_HASH;
    for (const record of records) {
      const hash = hashEntry(prev, record);
      chain.push({ record, prev, hash });
      prev = hash;
    }
    // 校验完整链：每条 prev 都等于上一条 hash
    for (let i = 1; i < chain.length; i += 1) {
      expect(chain[i].prev).toBe(chain[i - 1].hash);
    }
    // 删掉第 2 条之后：第 3 条的 prev 指向的是已不存在的哈希
    const afterDeletion = [chain[0], chain[2]];
    expect(afterDeletion[1].prev).not.toBe(afterDeletion[0].hash);
  });
});

describe('强制留痕的事件清单', () => {
  test('覆盖改分值、改规则、改权限、改保留期四类', () => {
    for (const eventType of [
      'application.reviewed', 'appeal.handled', 'auth.password_changed',
      'metric.created', 'metric.updated', 'metric.deleted',
      'platform.settings.updated', 'platform.account.status_changed',
      'semester.locked',
    ]) {
      expect(REQUIRED_EVENT_TYPES.has(eventType)).toBe(true);
    }
  });

  test('学生自助类与只读类不在强制清单里（避免审计故障阻断正常提交）', () => {
    for (const eventType of ['application.created', 'appeal.created', 'platform.settings.view', 'http.request']) {
      expect(REQUIRED_EVENT_TYPES.has(eventType)).toBe(false);
    }
  });
});

describe('模块加载与健康检查可用性', () => {
  // 这一组来自一次真实事故：getAuditHealth 里引用了拼错的变量名，模块本身能 require，
  // 直到部署后 /api/health 被调用才抛 ReferenceError —— 健康检查 500、部署回滚、
  // PM2 重启循环。低级错误，但代价是整站不可用，必须由测试挡住。
  const services = [
    'auditLogger', 'auditRetention', 'applicationRules', 'imagePreview',
    'loginLockout', 'passwordPolicy', 'sessionRevocation',
  ];

  test.each(services)('service 模块 %s 可以安全加载', (name) => {
    expect(() => require(`../src/services/${name}`)).not.toThrow();
  });

  test('getAuditHealth 在没有数据库连接时也能安全调用', () => {
    const { getAuditHealth } = require('../src/services/auditLogger');
    let result;
    expect(() => { result = getAuditHealth(); }).not.toThrow();
    expect(result).toMatchObject({
      degraded: expect.any(Boolean),
      failure_count: expect.any(Number),
      success_count: expect.any(Number),
    });
    expect(result).toHaveProperty('chain_tail_hash');
    expect(result).toHaveProperty('chain_broken');
  });

  test('重复调用 getAuditHealth 结果稳定（不依赖未初始化的模块级状态）', () => {
    const { getAuditHealth } = require('../src/services/auditLogger');
    expect(getAuditHealth()).toEqual(getAuditHealth());
  });

  test('resetChainCache 可调用且不抛错', () => {
    const { resetChainCache, getAuditHealth } = require('../src/services/auditLogger');
    expect(() => resetChainCache()).not.toThrow();
    expect(getAuditHealth().chain_tail_hash).toBeNull();
  });
});

describe('数据库往返不改变哈希（首次上线实战踩到的两个坑）', () => {
  // 真实事故：哈希覆盖了 target_id + 三个 JSON 列，而这两类值在
  // 「写入 → MySQL → 读回」之后形式会变 —— VARCHAR 列把数字 36 变成字符串 '36'，
  // JSON 列被重新排版成 {"a": 1}。校验端因此永远重算不出写入时的哈希，
  // 一次性误报 151 条「记录被篡改」。这些用例锁定两端一致性。
  const G = GENESIS_HASH;

  test('数字与字符串形式的同一 target_id 哈希相同', () => {
    expect(hashEntry(G, { ...BASE, target_id: 36 }))
      .toBe(hashEntry(G, { ...BASE, target_id: '36' }));
  });

  test('JSON 带空格与紧凑格式哈希相同（MySQL 会重新排版）', () => {
    expect(hashEntry(G, { ...BASE, metadata: '{"a":1,"b":2}' }))
      .toBe(hashEntry(G, { ...BASE, metadata: '{"a": 1, "b": 2}' }));
  });

  test('JSON 字符串与已解析对象哈希相同（mysql2 对 JSON 列返回对象）', () => {
    expect(hashEntry(G, { ...BASE, metadata: '{"status":"approved"}' }))
      .toBe(hashEntry(G, { ...BASE, metadata: { status: 'approved' } }));
  });

  test('对象键序不同哈希相同', () => {
    expect(hashEntry(G, { ...BASE, before_state: '{"a":1,"b":2}' }))
      .toBe(hashEntry(G, { ...BASE, before_state: '{"b":2,"a":1}' }));
  });

  test('JSON 内容真的不同时哈希仍然变化（不能被归一化抹平）', () => {
    expect(hashEntry(G, { ...BASE, metadata: '{"score":1}' }))
      .not.toBe(hashEntry(G, { ...BASE, metadata: '{"score":2}' }));
  });

  test('数字 null 与字符串 "null" 不会被混同', () => {
    expect(hashEntry(G, { ...BASE, target_id: null }))
      .not.toBe(hashEntry(G, { ...BASE, target_id: 'null' }));
  });
});
