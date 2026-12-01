const crypto = require('crypto');

const SESSION_COOKIE = process.env.AUTH_COOKIE_NAME || 'zongce_session';
const CSRF_COOKIE = process.env.CSRF_COOKIE_NAME || 'zongce_csrf';
const MAX_AGE = 7 * 24 * 60 * 60;

function parseCookies(header = '') {
  return String(header).split(';').reduce((out, part) => {
    const index = part.indexOf('=');
    if (index < 0) return out;
    const key = part.slice(0, index).trim();
    if (!key) return out;
    try { out[key] = decodeURIComponent(part.slice(index + 1).trim()); } catch { out[key] = ''; }
    return out;
  }, {});
}

function cookieOptions({ httpOnly = false, maxAge = MAX_AGE } = {}) {
  const requestedSameSite = String(process.env.COOKIE_SAMESITE || 'lax').toLowerCase();
  const sameSite = ['strict', 'lax', 'none'].includes(requestedSameSite) ? requestedSameSite : 'lax';
  // SameSite=None is rejected by browsers unless Secure is also present.
  const secure = process.env.COOKIE_SECURE === 'true';
  // Never emit an invalid SameSite=None cookie on a temporary HTTP install.
  const effectiveSameSite = sameSite === 'none' && !secure ? 'lax' : sameSite;
  const path = process.env.COOKIE_PATH || '/';
  const parts = [`Path=${path}`, `Max-Age=${Math.max(0, Math.floor(maxAge))}`, `SameSite=${effectiveSameSite[0].toUpperCase()}${effectiveSameSite.slice(1)}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (process.env.COOKIE_DOMAIN) parts.push(`Domain=${process.env.COOKIE_DOMAIN}`);
  return parts.join('; ');
}

function appendSetCookie(res, value) {
  const current = res.getHeader('Set-Cookie');
  const values = current ? (Array.isArray(current) ? current : [current]) : [];
  res.setHeader('Set-Cookie', [...values, value]);
}

function issueCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

function setAuthCookies(res, token, csrfToken = issueCsrfToken()) {
  appendSetCookie(res, `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieOptions({ httpOnly: true })}`);
  appendSetCookie(res, `${CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; ${cookieOptions()}`);
  return csrfToken;
}

function clearAuthCookies(res) {
  appendSetCookie(res, `${SESSION_COOKIE}=; ${cookieOptions({ httpOnly: true, maxAge: 0 })}`);
  appendSetCookie(res, `${CSRF_COOKIE}=; ${cookieOptions({ maxAge: 0 })}`);
}

function csrfTokenFromRequest(req) {
  const get = typeof req.get === 'function' ? (name) => req.get(name) : (name) => req.headers?.[name];
  const header = get('x-csrf-token') || get('x-xsrf-token');
  return header ? String(header) : '';
}

function csrfMatches(req) {
  const cookies = parseCookies(req.headers.cookie);
  const expected = cookies[CSRF_COOKIE];
  const supplied = csrfTokenFromRequest(req);
  if (!expected || !supplied || expected.length !== supplied.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied));
}

module.exports = {
  SESSION_COOKIE,
  CSRF_COOKIE,
  parseCookies,
  issueCsrfToken,
  setAuthCookies,
  clearAuthCookies,
  cookieOptions,
  csrfMatches,
};
