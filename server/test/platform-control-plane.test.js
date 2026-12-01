process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
jest.mock('../src/services/auditLogger', () => ({ recordAudit: jest.fn().mockResolvedValue({}) }));

const pool = require('../src/config/db');
const migration = require('../src/migrations/add-platform-control-plane');
const service = require('../src/services/platformAdmin');
const controller = require('../src/controllers/platformController');

function response() { return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } }; }

describe('platform control-plane vertical slice', () => {
  beforeEach(() => pool.query.mockReset());

  test('additive migration is repeatable and contains canonical entities', async () => {
    // mysql2 的 query() 返回 [rows, fields]；这里 mock 成 [[], []] 才能让迁移里
    // 读取结果集的语句（如 information_schema 探测）拿到空的 rows 数组。
    // 同文件的其它用例（[[]]、[[{...}]]、[{insertId}]）用的也是这个形状。
    pool.query.mockResolvedValue([[], []]);
    await expect(migration()).resolves.toBeUndefined();
    await expect(migration()).resolves.toBeUndefined();
    const sql = pool.query.mock.calls.map(([statement]) => String(statement)).join('\n');
    for (const entity of ['platform_schools', 'school_authorizations', 'deployment_jobs', 'deployment_events', 'security_alerts', 'approval_requests', 'step_up_tokens', 'backup_refs', 'device_credentials', 'audit_outbox']) expect(sql).toContain(entity);
  });

  test('school creation validates and returns a draft', async () => {
    pool.query
      .mockResolvedValueOnce([{ insertId: 4 }])
      .mockResolvedValueOnce([[{ id: 4, school_id: 'school_demo', instance_id: 'instance_demo', school_code: 'DEMO', name: '演示院校', status: 'draft' }]]);
    const result = await service.createSchool({ school_id: 'school_demo', instance_id: 'instance_demo', school_code: 'DEMO', name: '演示院校' }, 1);
    expect(result.status).toBe('draft');
    expect(pool.query.mock.calls[0][0]).toContain('INSERT INTO platform_schools');
  });

  test('deployment creation is idempotent by school and key', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 9 }])
      .mockResolvedValueOnce([{ insertId: 1 }])
      .mockResolvedValueOnce([[{ id: 9, school_id: 'school_demo', idempotency_key: 'k1', status: 'queued' }]]);
    const first = await service.createDeployment({ school_id: 'school_demo', idempotency_key: 'k1' }, 1);
    expect(first.created).toBe(true);
    pool.query.mockResolvedValueOnce([[{ id: 9, school_id: 'school_demo', idempotency_key: 'k1', status: 'queued' }]]);
    const replay = await service.createDeployment({ school_id: 'school_demo', idempotency_key: 'k1' }, 1);
    expect(replay.created).toBe(false);
  });

  test('deployment controller returns 400 without idempotency key', async () => {
    const res = response();
    await controller.createDeployment({ params: { id: '1' }, body: {}, get: () => undefined, user: { id: 1 } }, res);
    expect(res.statusCode).toBe(400);
  });
});
