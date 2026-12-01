jest.mock('../src/config/db', () => ({ query: jest.fn().mockResolvedValue([{}]) }));
jest.mock('../src/middleware/securityLog', () => ({ securityLog: jest.fn() }));

const pool = require('../src/config/db');
const { recordAudit, safeMetadata, requestId } = require('../src/services/auditLogger');

describe('audit event logger', () => {
  beforeEach(() => pool.query.mockClear());

  test('redacts credentials and bounds metadata', () => {
    const text = safeMetadata({ password: 'secret', nested: { authorization: 'Bearer token' }, value: 'x'.repeat(5000) });
    expect(text).not.toContain('secret');
    expect(text).not.toContain('Bearer token');
    expect(text.length).toBeLessThanOrEqual(20000);
  });

  test('writes structured event with request and tenant context', async () => {
    const req = {
      user: { id: 7, college_id: 3 },
      requestId: 'req-123', ip: '10.0.0.1',
      get: () => 'jest-agent',
    };
    await recordAudit('application.created', req, { password: 'hidden' }, { targetType: 'application', targetId: 9 });
    // 先读链尾哈希（SELECT），再写入（INSERT）
    expect(pool.query).toHaveBeenCalledTimes(2);
    const params = pool.query.mock.calls.find(([sql]) => /INSERT INTO audit_events/.test(sql))[1];
    expect(params.slice(0, 4)).toEqual(['application.created', 7, 3, 'req-123']);
    expect(params[6]).toBe('success');
    expect(params[9]).not.toContain('hidden');
  });

  test('records actor role, failure reason and state snapshots', async () => {
    const req = { user: { id: 8, role: 'counselor', college_id: 4 }, requestId: 'req-state' };
    const payload = await recordAudit('application.reviewed', req, { reason: '材料不完整' }, {
      outcome: 'denied', targetType: 'application', targetId: 12,
      beforeState: { status: 'pending', password: 'do-not-store' },
      afterState: { status: 'returned' },
    });
    expect(payload.actor_role).toBe('counselor');
    expect(payload.failure_reason).toBe('材料不完整');
    expect(payload.before_state).not.toContain('do-not-store');
    const params = pool.query.mock.calls.find(([sql]) => /INSERT INTO audit_events/.test(sql))[1];
    expect(params).toContain('counselor');
    expect(params).toContain('材料不完整');
  });

  test('redacts credentials in failure reason', async () => {
    await recordAudit('auth.denied', {}, { reason: 'password=secret token=abc123' }, { outcome: 'denied' });
    const params = pool.query.mock.calls.find(([sql]) => /INSERT INTO audit_events/.test(sql))[1];
    expect(params).toContain('password=[REDACTED] token=[REDACTED]');
  });

  test('redacts credentials embedded in request paths', () => {
    const text = safeMetadata({ path: '/api/items?token=abc123&x=1' });
    expect(text).not.toContain('abc123');
    expect(text).toContain('[REDACTED]');
  });

  test('generates a request id when one is missing', () => {
    const id = requestId({});
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
