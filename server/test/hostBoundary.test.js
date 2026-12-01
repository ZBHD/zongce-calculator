const { createHostBoundary } = require('../src/middleware/hostBoundary');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    send(body) { this.body = body; return this; },
  };
}

describe('host boundary', () => {
  const boundary = createHostBoundary({ businessHost: 'zc.example.com', adminHost: 'admin.zc.example.com' });

  test('business host cannot reach platform API or page', () => {
    for (const path of ['/api/platform/overview', '/platform/dashboard']) {
      const res = response();
      const next = jest.fn();
      boundary({ hostname: 'zc.example.com', path }, res, next);
      expect(res.statusCode).toBe(404);
      expect(next).not.toHaveBeenCalled();
    }
  });

  test('admin host cannot reach business API or role pages', () => {
    for (const path of ['/api/users', '/school/dashboard']) {
      const res = response();
      const next = jest.fn();
      boundary({ hostname: 'admin.zc.example.com', path }, res, next);
      expect(res.statusCode).toBe(404);
      expect(next).not.toHaveBeenCalled();
    }
  });

  test('admin host keeps auth and platform routes available', () => {
    for (const path of ['/api/auth/login', '/api/auth/csrf', '/api/platform/overview', '/platform/dashboard', '/assets/app.js']) {
      const res = response();
      const next = jest.fn();
      boundary({ hostname: 'admin.zc.example.com', path }, res, next);
      expect(res.statusCode).toBe(200);
      expect(next).toHaveBeenCalled();
    }
  });
});
