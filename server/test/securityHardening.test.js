jest.mock('../src/config/db', () => ({ query: jest.fn(), getConnection: jest.fn() }));

const pool = require('../src/config/db');
const { sanitizeZipEntryName, resolveScopedCollegeId } = require('../src/controllers/exportController');
const { sanitizeSemesterForRole, getActive } = require('../src/controllers/semestersController');
const { list: listAppeals } = require('../src/controllers/appealsController');
const { get: getMetric, validateMetricInput } = require('../src/controllers/metricsController');

function response() {
  return { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}

describe('export boundary hardening', () => {
  test('sanitizes every ZIP path component', () => {
    expect(sanitizeZipEntryName('../a/..\\secret\0')).toBe('a_secret_');
    expect(sanitizeZipEntryName('')).toBe('_');
  });

  test('college admins cannot override their scoped college with a query parameter', () => {
    expect(resolveScopedCollegeId('college_admin', 2, 2)).toEqual({ ok: true, collegeId: 2 });
    expect(resolveScopedCollegeId('college_admin', 2, 9)).toEqual({ ok: false });
    expect(resolveScopedCollegeId('school_admin', null, 9)).toEqual({ ok: true, collegeId: 9 });
  });
});

describe('semester snapshot privacy', () => {
  test('only school admins receive stats snapshots', () => {
    const row = { id: 1, name: 'x', stats_snapshot: '[{"student_id":"s"}]' };
    expect(sanitizeSemesterForRole(row, 'student')).toEqual({ id: 1, name: 'x' });
    expect(sanitizeSemesterForRole(row, 'college_admin')).toEqual({ id: 1, name: 'x' });
    expect(sanitizeSemesterForRole(row, 'school_admin')).toEqual(row);
  });

  test('active endpoint strips snapshot for non-platform admins', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 1, is_active: 1, stats_snapshot: 'secret' }]]);
    const res = response();
    await getActive({ user: { role: 'student' } }, res);
    expect(res.body.data.stats_snapshot).toBeUndefined();
  });
});

describe('appeal and metric boundaries', () => {
  beforeEach(() => pool.query.mockReset());

  test('class committee appeal list includes college scope', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = response();
    await listAppeals({ user: { id: 1, role: 'class_committee', class_name: '一班', college_id: 3 }, query: {} }, res);
    expect(pool.query.mock.calls[0][0]).toContain('u.college_id = ?');
    expect(pool.query.mock.calls[0][1]).toContain(3);
  });

  test('metric input rejects non-finite, negative and oversized values', () => {
    expect(validateMetricInput({ name: 'x', max_score: 10, score_value: 1 })).toBe(true);
    expect(validateMetricInput({ name: 'x', max_score: -1 })).toBe(false);
    expect(validateMetricInput({ name: 'x', max_score: 'NaN' })).toBe(false);
    expect(validateMetricInput({ name: 'x'.repeat(300), max_score: 1 })).toBe(false);
  });

  test('student metric detail cannot read inactive rows', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = response();
    await getMetric({ params: { id: 8 }, user: { role: 'student' } }, res);
    expect(pool.query.mock.calls[0][0]).toContain('is_active = 1');
  });
});
