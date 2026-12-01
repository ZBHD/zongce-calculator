process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';
process.env.AUTH_COOKIE_ONLY = 'false';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));
jest.mock('../src/middleware/tokenBlacklist', () => ({ isBlacklisted: jest.fn().mockResolvedValue(false) }));
jest.mock('../src/services/auditLogger', () => ({ recordAudit: jest.fn().mockResolvedValue({}) }));

const jwt = require('jsonwebtoken');
const pool = require('../src/config/db');
const { requireAuth } = require('../src/middleware/auth');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('first-login server gate', () => {
  test('allows only password change and logout before first password change', async () => {
    const token = jwt.sign({ id: 9, role: 'super_admin', jti: 'first-login-jti' }, process.env.JWT_SECRET, { issuer: 'zongce-server' });
    pool.query.mockResolvedValue([[{ id: 9, student_id: 'P-9', role: 'super_admin', is_archived: 0, is_first_login: 1, sessions_revoked_at: null }]]);

    const denied = response();
    const next = jest.fn();
    await requireAuth({ headers: { authorization: `Bearer ${token}` }, method: 'GET', path: '/overview', originalUrl: '/api/platform/overview', ip: '127.0.0.1', get: () => '' }, denied, next);
    expect(denied.statusCode).toBe(428);
    expect(next).not.toHaveBeenCalled();

    const allowed = response();
    const changeNext = jest.fn();
    await requireAuth({ headers: { authorization: `Bearer ${token}` }, method: 'POST', path: '/change-password', originalUrl: '/api/auth/change-password', ip: '127.0.0.1', get: () => '' }, allowed, changeNext);
    expect(allowed.statusCode).toBe(200);
    expect(changeNext).toHaveBeenCalled();
  });
});
