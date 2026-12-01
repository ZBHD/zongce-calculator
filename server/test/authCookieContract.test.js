const jwt = require('jsonwebtoken');

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  getConnection: jest.fn(),
}));

const pool = require('../src/config/db');
const { requireAuth } = require('../src/middleware/auth');
const { login } = require('../src/controllers/authController');

function response() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    getHeader(name) { return this.headers[name]; },
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function request({ method = 'GET', cookie = '', authorization, csrf } = {}) {
  const headers = { cookie };
  if (authorization !== undefined) headers.authorization = authorization;
  if (csrf !== undefined) headers['x-csrf-token'] = csrf;
  return {
    method,
    headers,
    path: '/api/workflow/status',
    ip: '127.0.0.1',
    get(name) { return headers[String(name).toLowerCase()]; },
  };
}

function sessionToken() {
  return jwt.sign(
    { id: 7, jti: 'cookie-contract-jti' },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', issuer: 'zongce-server', expiresIn: '1h' },
  );
}

describe('HttpOnly session authentication contract', () => {
  const originalCookieOnly = process.env.AUTH_COOKIE_ONLY;
  const user = {
    id: 7,
    student_id: 'QA-COOKIE',
    role: 'college_admin',
    college_id: 146,
    class_name: null,
    is_archived: 0,
  };

  beforeEach(() => {
    process.env.AUTH_COOKIE_ONLY = 'true';
    pool.query.mockReset();
  });

  afterEach(() => {
    if (originalCookieOnly === undefined) delete process.env.AUTH_COOKIE_ONLY;
    else process.env.AUTH_COOKIE_ONLY = originalCookieOnly;
  });

  test.each(['Bearer null', 'Bearer definitely-invalid'])('uses the session cookie when a stale %s header is present', async (authorization) => {
    // isBlacklisted() query, then mutable identity lookup, then audit write.
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[user]])
      .mockResolvedValue([]);
    const req = request({
      authorization,
      cookie: `zongce_session=${encodeURIComponent(sessionToken())}`,
    });
    const res = response();
    const next = jest.fn();

    await requireAuth(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.authSource).toBe('cookie');
    expect(req.user.id).toBe(user.id);
    expect(res.statusCode).toBe(200);
  });

  test('requires the readable CSRF cookie and matching header for cookie writes', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[user]])
      .mockResolvedValue([]);
    const token = sessionToken();
    const req = request({
      method: 'POST',
      cookie: `zongce_session=${encodeURIComponent(token)}; zongce_csrf=csrf-123`,
    });
    const res = response();
    const next = jest.fn();

    await requireAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toContain('CSRF');

    // The denied request records an audit event asynchronously. That write now
    // also reads the audit hash-chain tail before inserting, so it issues two
    // queries on its own schedule and will interleave with this request's
    // lookups. Match on the SQL instead of relying on call order.
    pool.query.mockReset();
    pool.query.mockImplementation(async (sql) => {
      if (/revoked_tokens/.test(sql)) return [[]];
      if (/FROM users/.test(sql)) return [[user]];
      return [[]];
    });
    const validReq = request({
      method: 'POST',
      cookie: `zongce_session=${encodeURIComponent(token)}; zongce_csrf=csrf-123`,
      csrf: 'csrf-123',
    });
    const validRes = response();
    const validNext = jest.fn();

    await requireAuth(validReq, validRes, validNext);
    expect(validNext).toHaveBeenCalledTimes(1);
    expect(validReq.authSource).toBe('cookie');
  });

  test('rejects a request with neither a session cookie nor a usable bearer', async () => {
    const req = request({ authorization: 'Bearer undefined' });
    const res = response();
    const next = jest.fn();

    await requireAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.body.message).toBe('未登录');
  });

  test('does not expose the JWT in cookie-only login responses', async () => {
    const bcrypt = require('bcryptjs');
    const password = 'Password!Aa1';
    const hash = await bcrypt.hash(password, 4);
    pool.query.mockResolvedValueOnce([[
      { ...user, name: 'Cookie 管理员', password: hash, is_first_login: 0 },
    ]]).mockResolvedValue([]);
    const res = response();

    await login({
      body: { student_id: user.student_id, password },
      headers: {},
      ip: '127.0.0.1',
      get() { return ''; },
    }, res);

    expect(res.body.success).toBe(true);
    expect(res.body.token).toBeUndefined();
    expect(res.body.csrf_token).toMatch(/^[a-f0-9]{64}$/);
    expect(res.headers['Set-Cookie']).toHaveLength(2);
    expect(res.headers['Set-Cookie'][0]).toContain('HttpOnly');
  });

  test('in migration mode falls back to a cookie only for an empty bearer value', async () => {
    process.env.AUTH_COOKIE_ONLY = 'false';
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[user]])
      .mockResolvedValue([]);
    const req = request({
      authorization: 'Bearer ',
      cookie: `zongce_session=${encodeURIComponent(sessionToken())}`,
    });
    const res = response();
    const next = jest.fn();

    await requireAuth(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.authSource).toBe('cookie');
  });

  test('in migration mode does not let an invalid non-empty bearer shadow the cookie', async () => {
    process.env.AUTH_COOKIE_ONLY = 'false';
    const req = request({
      authorization: 'Bearer invalid-token',
      cookie: `zongce_session=${encodeURIComponent(sessionToken())}`,
    });
    const res = response();
    const next = jest.fn();

    await requireAuth(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.body.message).toContain('Token');
  });
});
