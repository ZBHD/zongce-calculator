process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
jest.mock('../src/services/auditLogger', () => ({ recordAudit: jest.fn().mockResolvedValue({}) }));
jest.mock('../src/middleware/securityLog', () => ({ securityLog: jest.fn() }));

const { canManageRole } = require('../src/controllers/usersController');
const { requireMetricsWrite, ALLOWED_ROLES } = require('../src/middleware/metricsWrite');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

// 校级只管宏观/全校，学院内部事务（学生、班委、辅导员、指标、模板）归院级。
// 这组断言是「隐藏菜单不等于授权」的守门人：如果哪天有人只改前端而放宽了
// 后端矩阵，这里会先红。
describe('校级 / 院级职责边界', () => {
  test('校级只能管理院级及以上账号', () => {
    expect(canManageRole('school_admin', 'college_admin')).toBe(true);
    expect(canManageRole('school_admin', 'school_admin')).toBe(true);
    expect(canManageRole('school_admin', 'counselor')).toBe(false);
    expect(canManageRole('school_admin', 'student')).toBe(false);
    expect(canManageRole('school_admin', 'class_committee')).toBe(false);
  });

  test('院级管理本院学生/班委/辅导员，但不能创建院级自身', () => {
    expect(canManageRole('college_admin', 'student')).toBe(true);
    expect(canManageRole('college_admin', 'class_committee')).toBe(true);
    expect(canManageRole('college_admin', 'counselor')).toBe(true);
    // 这两条同时保证「院级管理员必须由校级创建」这条唯一供给路径
    expect(canManageRole('college_admin', 'college_admin')).toBe(false);
    expect(canManageRole('college_admin', 'school_admin')).toBe(false);
  });

  test('辅导员只能管理学生与班委', () => {
    expect(canManageRole('counselor', 'student')).toBe(true);
    expect(canManageRole('counselor', 'class_committee')).toBe(true);
    expect(canManageRole('counselor', 'counselor')).toBe(false);
    expect(canManageRole('counselor', 'college_admin')).toBe(false);
  });

  test('学生不能管理任何角色（含自己）', () => {
    expect(canManageRole('student', 'student')).toBe(false);
    expect(canManageRole('student', 'college_admin')).toBe(false);
  });
});

describe('指标（评分标准）写权限', () => {
  beforeEach(() => { delete process.env.METRICS_SCHOOL_ADMIN_WRITE; });
  afterAll(() => { delete process.env.METRICS_SCHOOL_ADMIN_WRITE; });

  const run = (user) => {
    const res = response();
    const next = jest.fn();
    requireMetricsWrite({ user, ip: '127.0.0.1', path: '/api/metrics', get: () => undefined }, res, next);
    return { res, next };
  };

  test('院级可写', () => {
    const { res, next } = run({ id: 1, role: 'college_admin' });
    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
  });

  test('校级默认只读：写请求返回 403', () => {
    const { res, next } = run({ id: 2, role: 'school_admin' });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  test('METRICS_SCHOOL_ADMIN_WRITE=true 是通用指标冻结的回退出口', () => {
    process.env.METRICS_SCHOOL_ADMIN_WRITE = 'true';
    const { next } = run({ id: 2, role: 'school_admin' });
    expect(next).toHaveBeenCalled();
  });

  test('未登录 401，其它角色 403', () => {
    expect(run(undefined).res.statusCode).toBe(401);
    expect(run({ id: 3, role: 'counselor' }).res.statusCode).toBe(403);
    expect(run({ id: 4, role: 'student' }).res.statusCode).toBe(403);
  });

  test('允许的角色只有院级', () => {
    expect(ALLOWED_ROLES).toEqual(['college_admin']);
  });
});
