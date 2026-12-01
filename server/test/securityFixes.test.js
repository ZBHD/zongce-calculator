process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
jest.mock('../src/services/auditLogger', () => ({ recordAudit: jest.fn().mockResolvedValue({}) }));
jest.mock('../src/middleware/securityLog', () => ({ securityLog: jest.fn() }));

const { nextFailureState, isLocked, remainingLockMinutes } = require('../src/services/loginLockout');
const { validatePasswordStrength, validateInitialPassword } = require('../src/services/passwordPolicy');
const { createHostBoundary } = require('../src/middleware/hostBoundary');
const { applyCumulativeCaps } = require('../src/services/applicationRules');

const response = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

describe('账号级登录锁定策略', () => {
  const opts = { maxAttempts: 3, windowMinutes: 15 };

  test('未达阈值只累加计数，不锁定', () => {
    expect(nextFailureState(0, new Date('2026-01-01T00:00:00Z'), opts))
      .toEqual({ failedCount: 1, lockedUntil: null });
    expect(nextFailureState(1, new Date('2026-01-01T00:00:00Z'), opts))
      .toEqual({ failedCount: 2, lockedUntil: null });
  });

  test('达到阈值即按窗口时长锁定', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const state = nextFailureState(2, now, opts);
    expect(state.failedCount).toBe(3);
    expect(state.lockedUntil.toISOString()).toBe('2026-01-01T00:15:00.000Z');
  });

  test('锁定判定按截止时间，过期即自动解锁', () => {
    const lockedUntil = '2026-01-01T00:15:00Z';
    expect(isLocked(lockedUntil, new Date('2026-01-01T00:14:59Z'))).toBe(true);
    expect(isLocked(lockedUntil, new Date('2026-01-01T00:15:01Z'))).toBe(false);
    expect(isLocked(null)).toBe(false);
  });

  test('剩余锁定分钟数向上取整且至少 1 分钟', () => {
    const lockedUntil = '2026-01-01T00:15:00Z';
    expect(remainingLockMinutes(lockedUntil, new Date('2026-01-01T00:13:30Z'))).toBe(2);
    expect(remainingLockMinutes(lockedUntil, new Date('2026-01-01T00:14:59Z'))).toBe(1);
    expect(remainingLockMinutes(lockedUntil, new Date('2026-01-01T00:16:00Z'))).toBe(0);
  });
});

describe('密码策略', () => {
  test('自助改密要求 8 位 + 大小写 + 特殊字符', () => {
    expect(validatePasswordStrength('123456').ok).toBe(false);
    expect(validatePasswordStrength('abcdefgh').ok).toBe(false);
    expect(validatePasswordStrength('Abcdefg!').ok).toBe(true);
    expect(validatePasswordStrength(undefined).ok).toBe(false);
  });

  test('管理员下发的初始密码只校验长度，强度由首登强制改密保证', () => {
    // 学校实际流程会下发统一初始口令，这里刻意放宽；风险由 is_first_login 兜住
    expect(validateInitialPassword('123456').ok).toBe(true);
    expect(validateInitialPassword('12345').ok).toBe(false);
    expect(validateInitialPassword(null).ok).toBe(false);
  });
});

describe('Host 隔离', () => {
  const boundary = createHostBoundary({ businessHost: 'zc.example.cn', adminHost: 'admin.zc.example.cn' });

  const run = (host, path) => {
    const req = { hostname: host, path, get: (name) => (name.toLowerCase() === 'host' ? host : undefined), headers: {} };
    const res = response();
    const next = jest.fn();
    boundary(req, res, next);
    return { res, next };
  };

  test('业务域访问平台路径被拒（含大小写变体）', () => {
    // Express 路由匹配默认大小写不敏感：若这里按原样比较，/API/platform/... 会被判成
    // 非平台路径而放行，随后被路由到平台控制面接口 —— host 隔离形同虚设。
    expect(run('zc.example.cn', '/api/platform/overview').res.statusCode).toBe(404);
    expect(run('zc.example.cn', '/API/platform/overview').res.statusCode).toBe(404);
    expect(run('zc.example.cn', '/Api/Platform/overview').res.statusCode).toBe(404);
    expect(run('zc.example.cn', '/PLATFORM/dashboard').res.statusCode).toBe(404);
  });

  test('管理域不暴露业务路径', () => {
    expect(run('admin.zc.example.cn', '/api/colleges').res.statusCode).toBe(404);
    expect(run('admin.zc.example.cn', '/api/platform/overview').next).toHaveBeenCalled();
    expect(run('admin.zc.example.cn', '/api/health').next).toHaveBeenCalled();
  });

  test('未登记 Host 一律拒绝，伪造转发头直接 400', () => {
    expect(run('evil.example.com', '/api/health').res.statusCode).toBe(404);
    const req = {
      hostname: 'zc.example.cn', path: '/api/health',
      get: (name) => (name.toLowerCase() === 'x-forwarded-host' ? 'admin.zc.example.cn' : 'zc.example.cn'),
      headers: {},
    };
    expect(createHostBoundary({ businessHost: 'zc.example.cn', adminHost: 'admin.zc.example.cn' })(req, response(), jest.fn()).statusCode).toBe(400);
  });
});

describe('累加上限裁剪（审批与申诉共用）', () => {
  const fakeConn = (totals) => {
    let index = 0;
    return { query: jest.fn(async () => [[{ total: totals[index++] ?? 0 }]]) };
  };
  const base = { userId: 1, semesterId: 1, applicationId: 9 };

  test('按指标累计封顶：同一条目已达该指标上限则本次裁剪为 0', async () => {
    // 计分办法的「上限达到X分不再累加」是按条目定义的，这些值就是指标的 max_score。
    const result = await applyCumulativeCaps(fakeConn([10]), {
      ...base, cat2Name: '专业技能', cat1Name: '学习成绩', score: 6,
      metricId: 7, metricName: '职业资格证书', metricMaxScore: 10,
    });
    expect(result.score).toBe(0);
    expect(result.warnings.join()).toContain('职业资格证书');
  });

  test('按指标累计封顶：扣分项不设上限（扣分按办法累计）', async () => {
    const result = await applyCumulativeCaps(fakeConn([0]), {
      ...base, cat2Name: '专业技能', cat1Name: '学习成绩', score: -2,
      metricId: 5, metricName: '课程不及格', metricMaxScore: 10, isDeduction: true,
    });
    expect(result.score).toBe(-2);
    expect(result.warnings).toEqual([]);
  });

  test('二级分类封顶：板块已用满则裁剪为 0 并给出提示', async () => {
    // CAT_CAPS['专业技能'] = 10
    const result = await applyCumulativeCaps(fakeConn([10]), { ...base, cat2Name: '专业技能', cat1Name: '学习成绩', score: 10 });
    expect(result.score).toBe(0);
    expect(result.warnings.join()).toContain('专业技能');
  });

  test('不做跨指标合并裁剪：计分办法里没有合并封顶规定', async () => {
    // 逐条核对《信息工程学院学生综合测评计分办法（2024版试行）》：每一条都是
    // 「上限达到 X 分不再累计」的单项封顶（团体竞赛 8、创新创业孵化项目 4、
    // 教师科研/教研项目 6…），没有任何「两项合计不超过」的表述。因此团体竞赛与
    // 创新创业孵化项目各自按自身 max_score 封顶，不做合并裁剪 —— 此前把这两个
    // 指标名当成二级分类名写进 CAP_GROUPS，恰好因为匹配不上而没有误裁；这里锁定
    // 该行为，避免以后有人「修好」键名反而少算学生的分。
    const result = await applyCumulativeCaps(fakeConn([8]), {
      ...base, cat2Name: '学科竞赛（团体）', cat1Name: '学习成绩', score: 6,
      metricName: '学科竞赛（团体）', metricMaxScore: null,
    });
    expect(result.score).toBe(6);
    expect(result.warnings).toEqual([]);
  });

  test('一级大类封顶：学习成绩 60 已用 58 只放行 2 分', async () => {
    // 用一个既无指标上限、也无二级分类上限与合并组的分类，隔离出一级大类的裁剪
    const result = await applyCumulativeCaps(fakeConn([58]), { ...base, cat2Name: '无上限分类', cat1Name: '学习成绩', score: 5 });
    expect(result.score).toBe(2);
    expect(result.warnings.join()).toContain('学习成绩');
  });

  test('专业成绩板块有独立的 50 分上限', async () => {
    // 文档：学习成绩 60 = 专业成绩 50 + 专业技能 10，专业成绩板块自身封顶 50
    const result = await applyCumulativeCaps(fakeConn([48]), { ...base, cat2Name: '专业成绩', cat1Name: '学习成绩', score: 5 });
    expect(result.score).toBe(2);
    expect(result.warnings.join()).toContain('专业成绩');
  });

  test('未超限时原样通过且不产生提示', async () => {
    const result = await applyCumulativeCaps(fakeConn([0, 0, 0]), { ...base, cat2Name: '学科竞赛（个人）', cat1Name: '学习成绩', score: 7 });
    expect(result.score).toBe(7);
    expect(result.warnings).toEqual([]);
  });
});
