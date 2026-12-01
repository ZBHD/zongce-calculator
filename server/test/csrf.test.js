const {
  parseCookies,
  csrfMatches,
  setAuthCookies,
  clearAuthCookies,
} = require('../src/middleware/csrf');

describe('session cookie and CSRF safeguards', () => {
  test('parses encoded cookie values without throwing on malformed values', () => {
    expect(parseCookies('a=hello%20world; bad=%E0%A4%A; empty=')).toEqual({ a: 'hello world', bad: '', empty: '' });
  });

  test('requires a matching readable CSRF cookie and request header', () => {
    const req = { headers: { cookie: 'zongce_csrf=abc123', 'x-csrf-token': 'abc123' } };
    expect(csrfMatches(req)).toBe(true);
    req.headers['x-csrf-token'] = 'wrong';
    expect(csrfMatches(req)).toBe(false);
    delete req.headers['x-csrf-token'];
    expect(csrfMatches(req)).toBe(false);
  });

  test('issues HttpOnly session and readable CSRF cookies', () => {
    const headers = {};
    const res = {
      getHeader(name) { return headers[name]; },
      setHeader(name, value) { headers[name] = value; },
    };
    const csrf = setAuthCookies(res, 'jwt-token', 'csrf-token');
    expect(csrf).toBe('csrf-token');
    expect(headers['Set-Cookie']).toHaveLength(2);
    expect(headers['Set-Cookie'][0]).toContain('HttpOnly');
    expect(headers['Set-Cookie'][0]).toContain('SameSite=Lax');
    expect(headers['Set-Cookie'][1]).not.toContain('HttpOnly');
    clearAuthCookies(res);
    expect(headers['Set-Cookie'][2]).toContain('Max-Age=0');
    expect(headers['Set-Cookie'][3]).toContain('Max-Age=0');
  });
});
