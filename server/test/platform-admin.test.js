process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
}));
jest.mock('../src/services/auditLogger', () => ({
  recordAudit: jest.fn().mockResolvedValue({}),
}));

const pool = require('../src/config/db');
const { requirePlatformAdmin } = require('../src/middleware/auth');
const migration = require('../src/migrations/add-platform-admin');
const platform = require('../src/services/platformAdmin');
const controller = require('../src/controllers/platformController');
const { recordAudit } = require('../src/services/auditLogger');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('platform admin backend contracts', () => {
  beforeEach(() => pool.query.mockReset());

  test('migration adds super_admin and is idempotent', async () => {
    pool.query.mockResolvedValue([]);
    await expect(migration()).resolves.toBeUndefined();
    await expect(migration()).resolves.toBeUndefined();
    const sql = pool.query.mock.calls.map(([statement]) => String(statement)).join('\n');
    expect(sql).toMatch(/super_admin/);
    expect(sql).toMatch(/platform_registry/);
    expect(sql).toMatch(/platform_settings/);
  });

  test('requirePlatformAdmin re-reads role and rejects school/ordinary users', async () => {
    const next = jest.fn();
    pool.query.mockResolvedValueOnce([[{ id: 5, role: 'school_admin', is_archived: 0 }]]);
    await requirePlatformAdmin({ user: { id: 5 } }, response(), next);
    expect(next).not.toHaveBeenCalled();
    const denied = response();
    pool.query.mockResolvedValueOnce([[{ id: 5, role: 'student', is_archived: 0 }]]);
    await requirePlatformAdmin({ user: { id: 5 } }, denied, next);
    expect(denied.statusCode).toBe(403);
    const allowed = response();
    pool.query.mockResolvedValueOnce([[{ id: 7, role: 'super_admin', is_archived: 0 }]]);
    await requirePlatformAdmin({ user: { id: 7 } }, allowed, next);
    expect(next).toHaveBeenCalled();
  });

  test('platform account status change and audit detail are auditable', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 9, role: 'super_admin', is_archived: 0 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const req = { params: { id: '9' }, body: { archived: true }, user: { id: 1, role: 'super_admin' } };
    const res = response();
    await controller.updateAccountStatus(req, res);
    expect(res.statusCode).toBe(200);
    expect(recordAudit).toHaveBeenCalledWith(expect.stringContaining('platform.account'), expect.anything(), expect.anything(), expect.anything());

    pool.query.mockReset();
    pool.query.mockResolvedValueOnce([[{ id: 12, event_type: 'platform.registry.updated', metadata: '{"password":"[REDACTED]"}' }]]);
    const detail = response();
    await controller.getAuditById({ params: { id: '12' }, user: { id: 1, role: 'super_admin' } }, detail);
    expect(detail.body.data.password).toBeUndefined();
    expect(detail.statusCode).toBe(200);
  });

  test('settings rejects unknown or secret fields', async () => {
    const req = { body: { jwt_secret: 'x', maintenance_mode: true }, user: { id: 1, role: 'super_admin' } };
    const res = response();
    await controller.updateSettings(req, res);
    expect(res.statusCode).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('archiving or restoring an account revokes its existing sessions', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 9, role: 'super_admin', is_archived: 0 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    await platform.setAccountArchived(9, true);
    expect(pool.query.mock.calls[2][0]).toMatch(/platform_session_revocations/);
  });
});
