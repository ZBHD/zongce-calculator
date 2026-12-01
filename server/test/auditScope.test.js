jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const pool = require('../src/config/db');
const { list, getById } = require('../src/controllers/auditEventsController');

const response = () => ({ statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

describe('school audit scope', () => {
  beforeEach(() => pool.query.mockReset());

  test('school admin list excludes platform events and super-admin actors', async () => {
    pool.query.mockResolvedValueOnce([[{ total: 0 }]]).mockResolvedValueOnce([[]]);
    await list({ user: { role: 'school_admin' }, query: {} }, response());
    const sql = pool.query.mock.calls.map(([statement]) => String(statement)).join('\n');
    expect(sql).toMatch(/event_type NOT LIKE/);
    expect(sql).toMatch(/actor_role IS NULL OR actor_role <>/);
  });

  test('school admin cannot fetch a platform audit detail', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = response();
    await getById({ user: { role: 'school_admin' }, params: { id: '4' } }, res);
    expect(res.statusCode).toBe(404);
  });
});
