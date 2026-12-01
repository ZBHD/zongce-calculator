process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  getConnection: jest.fn(),
}));

const {
  normalizeIds,
  parseUserPagination,
  canAccessUser,
  canManageRole,
  create: createUser,
  batchImport,
  batchUpdate,
  batchArchive,
  batchRestore,
} = require('../src/controllers/usersController');
const {
  canReadCalculatedScore,
  validateCalculationPayload,
} = require('../src/controllers/calculateController');
const {
  canViewImportHistory,
  normalizeHistoryPagination,
  parseRollbackMetricIds,
} = require('../src/controllers/importHistoryController');
const pool = require('../src/config/db');
const { getImportHistories, getImportHistoryById } = require('../src/services/importHistoryService');

describe('user access and input contracts', () => {
  test('normalizes rollback metric IDs from import metadata', () => {
    expect(parseRollbackMetricIds({ created_metric_ids: [3, '2', 3, 0, -1, 'x'] })).toEqual([3, 2]);
    expect(parseRollbackMetricIds({ created_metric_ids: [] })).toEqual([]);
    expect(parseRollbackMetricIds(null)).toEqual([]);
  });
  test('normalizes bounded, integer, unique ids', () => {
    expect(normalizeIds([3, '2', 3])).toEqual({ ok: true, ids: [3, 2] });
    expect(normalizeIds([]).ok).toBe(false);
    expect(normalizeIds([1.2]).ok).toBe(false);
    expect(normalizeIds(new Array(501).fill(1)).ok).toBe(false);
  });

  test('bounds user list pagination', () => {
    expect(parseUserPagination('2', '50')).toEqual({ ok: true, page: 2, pageSize: 50 });
    expect(parseUserPagination('0', '20').ok).toBe(false);
    expect(parseUserPagination('1', '1000').ok).toBe(false);
  });

  test('enforces tenant/class scope for user reads', () => {
    expect(canAccessUser({ id: 9, role: 'counselor' }, { id: 2, class_name: 'A' }, ['A'])).toBe(true);
    expect(canAccessUser({ id: 9, role: 'counselor' }, { id: 2, class_name: 'B' }, ['A'])).toBe(false);
    expect(canAccessUser({ id: 9, role: 'college_admin', college_id: 1 }, { id: 2, college_id: 2 })).toBe(false);
    expect(canAccessUser({ id: 9, role: 'school_admin' }, { id: 2, college_id: 2 })).toBe(true);
    expect(canAccessUser(
      { id: 9, role: 'counselor' },
      { id: 2, class_name: 'A', college_id: 2 },
      [{ class_name: 'A', college_id: 1 }],
    )).toBe(false);
    expect(canAccessUser(
      { id: 9, role: 'class_committee', class_name: 'A', college_id: 1 },
      { id: 2, class_name: 'A', college_id: 2 },
    )).toBe(false);
  });

  test('limits college-admin role creation', () => {
    expect(canManageRole('college_admin', 'student')).toBe(true);
    expect(canManageRole('college_admin', 'school_admin')).toBe(false);
    expect(canManageRole('school_admin', 'school_admin')).toBe(true);
  });
});

describe('counselor user-management scope', () => {
  beforeEach(() => pool.query.mockReset());

  const response = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  test('college admin can create a counselor in its own college', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 10, role: 'college_admin', college_id: 2 }]])
      .mockResolvedValueOnce([{ insertId: 99 }]);
    const res = response();
    await createUser({
      user: { id: 10 },
      body: {
        student_id: 'C-001', name: '辅导员一', role: 'counselor',
        class_name: null, college_id: 2, password: 'strong-pass',
      },
    }, res);
    expect(res.statusCode).toBe(201);
    expect(res.body.data.id).toBe(99);
    expect(pool.query.mock.calls[1][1][2]).toBe('counselor');
    expect(pool.query.mock.calls[1][1][4]).toBe(2);
  });

  test('counselor can create a student in an assigned class', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([{ insertId: 100 }]);
    const res = response();
    await createUser({
      user: { id: 20 },
      body: {
        student_id: 'S-001', name: '学生一', role: 'student',
        class_name: '2026级计算机1班', password: 'strong-pass',
      },
    }, res);
    expect(res.statusCode).toBe(201);
    expect(pool.query.mock.calls[2][1][4]).toBe(2);
  });

  test('counselor cannot create a student outside assigned class or college', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]]);
    const res = response();
    await createUser({
      user: { id: 20 },
      body: {
        student_id: 'S-002', name: '越权学生', role: 'student',
        class_name: '2026级数学1班', college_id: 2, password: 'strong-pass',
      },
    }, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toContain('管辖班级');
    expect(pool.query).toHaveBeenCalledTimes(2);

    pool.query.mockReset()
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]]);
    const crossCollege = response();
    await createUser({
      user: { id: 20 },
      body: {
        student_id: 'S-003', name: '跨院学生', role: 'student',
        class_name: '2026级计算机1班', college_id: 3, password: 'strong-pass',
      },
    }, crossCollege);
    expect(crossCollege.statusCode).toBe(403);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('counselor batch import only creates records in assigned classes', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([{ insertId: 101 }]);
    const res = response();
    await batchImport({
      user: { id: 20 },
      body: { users: [
        { student_id: 'S-010', name: '本班学生', class_name: '2026级计算机1班', password: 'strong-pass' },
        { student_id: 'S-011', name: '跨班学生', class_name: '2026级数学1班', password: 'strong-pass' },
      ] },
    }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.created).toBe(1);
    expect(res.body.errors).toHaveLength(1);
    expect(res.body.errors[0].reason).toContain('管辖范围');
  });

  test('counselor batch update enforces target and destination class scope', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 30, role: 'student', class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const ok = response();
    await batchUpdate({ user: { id: 20 }, body: { ids: [30], class_name: '2026级计算机1班' } }, ok);
    expect(ok.statusCode).toBe(200);
    expect(ok.body.affected).toBe(1);

    pool.query.mockReset()
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 31, role: 'student', class_name: '2026级计算机1班', college_id: 2 }]]);
    const badDestination = response();
    await batchUpdate({ user: { id: 20 }, body: { ids: [31], class_name: '2026级数学1班' } }, badDestination);
    expect(badDestination.statusCode).toBe(403);

    pool.query.mockReset()
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 32, role: 'student', class_name: '2026级数学1班', college_id: 3 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]]);
    const badTarget = response();
    await batchUpdate({ user: { id: 20 }, body: { ids: [32], role: 'class_committee' } }, badTarget);
    expect(badTarget.statusCode).toBe(403);

    pool.query.mockReset()
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 33, role: 'counselor', class_name: '2026级计算机1班', college_id: 2 }]]);
    const peerCounselor = response();
    await batchUpdate({ user: { id: 20 }, body: { ids: [33], role: 'student' } }, peerCounselor);
    expect(peerCounselor.statusCode).toBe(403);
  });

  test('counselor can archive and restore assigned users but not foreign users', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 40, role: 'student', class_name: '2026级计算机1班', college_id: 2, is_archived: 0 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const archived = response();
    await batchArchive({ user: { id: 20 }, body: { ids: [40] } }, archived);
    expect(archived.statusCode).toBe(200);
    expect(archived.body.affected).toBe(1);

    pool.query
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 40, role: 'student', class_name: '2026级计算机1班', college_id: 2, is_archived: 1 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const restored = response();
    await batchRestore({ user: { id: 20 }, body: { ids: [40] } }, restored);
    expect(restored.statusCode).toBe(200);
    expect(restored.body.affected).toBe(1);

    pool.query.mockReset()
      .mockResolvedValueOnce([[{ id: 20, role: 'counselor', college_id: 2 }]])
      .mockResolvedValueOnce([[{ id: 41, role: 'student', class_name: '2026级数学1班', college_id: 3, is_archived: 0 }]])
      .mockResolvedValueOnce([[{ class_name: '2026级计算机1班', college_id: 2 }]]);
    const foreign = response();
    await batchArchive({ user: { id: 20 }, body: { ids: [41] } }, foreign);
    expect(foreign.statusCode).toBe(403);
  });
});

describe('calculation access contract', () => {
  test('rejects malformed or oversized calculation arrays', () => {
    expect(validateCalculationPayload({ academic: { teamComps: [] } })).toBe(true);
    expect(validateCalculationPayload({ academic: { teamComps: new Array(501).fill({}) } })).toBe(false);
    expect(validateCalculationPayload({ moral: { teamPolitical: {} } })).toBe(false);
    expect(validateCalculationPayload(null)).toBe(false);
  });

  test('students only read themselves and managers need scope', () => {
    expect(canReadCalculatedScore({ id: 1, role: 'student' }, { id: 2 })).toBe(false);
    expect(canReadCalculatedScore({ id: 1, role: 'student' }, { id: 1 })).toBe(true);
    expect(canReadCalculatedScore({ id: 3, role: 'counselor' }, { id: 2, class_name: 'A' }, ['A'])).toBe(true);
    expect(canReadCalculatedScore({ id: 3, role: 'counselor' }, { id: 2, class_name: 'B' }, ['A'])).toBe(false);
    expect(canReadCalculatedScore({ id: 4, role: 'college_admin', college_id: 1 }, { id: 2, college_id: 2 })).toBe(false);
  });
});

describe('import history access and pagination contracts', () => {
  beforeEach(() => pool.query.mockReset());

  test('restricts history records to school-wide or matching college', () => {
    expect(canViewImportHistory({ id: 1, role: 'school_admin' }, { user_id: 9, college_id: 2 })).toBe(true);
    expect(canViewImportHistory({ id: 1, role: 'college_admin', college_id: 2 }, { user_id: 9, college_id: 2 })).toBe(true);
    expect(canViewImportHistory({ id: 1, role: 'college_admin', college_id: 2 }, { user_id: 9, college_id: 3 })).toBe(false);
  });

  test('bounds history pagination', () => {
    expect(normalizeHistoryPagination('2', '50')).toEqual({ ok: true, page: 2, limit: 50 });
    expect(normalizeHistoryPagination('0', '20').ok).toBe(false);
    expect(normalizeHistoryPagination('1', '1000').ok).toBe(false);
  });

  test('uses the users.name schema field and applies tenant scope in SQL', async () => {
    pool.query
      .mockResolvedValueOnce([[
        {
          id: 10,
          user_id: 9,
          operator_name: '操作员',
          operator_role: 'college_admin',
          college_id: 2,
          metadata: '{"file_name":"x.docx"}',
        },
      ]])
      .mockResolvedValueOnce([[{ total: 1 }]]);

    const result = await getImportHistories(
      { role: 'college_admin', userId: 9, collegeId: 2 },
      1,
      20,
      {},
    );
    expect(result.total).toBe(1);
    expect(result.histories[0].metadata).toEqual({ file_name: 'x.docx' });
    expect(pool.query.mock.calls[0][0]).toContain('u.name as operator_name');
    expect(pool.query.mock.calls[0][0]).toContain('ih.college_id = ?');
    expect(pool.query.mock.calls[0][1]).toContain(2);
  });

  test('formats malformed metadata without throwing', async () => {
    pool.query.mockResolvedValueOnce([[{
      id: 11,
      user_id: 9,
      operator_name: '操作员',
      operator_role: 'college_admin',
      college_id: 2,
      metadata: '{broken',
    }]]);
    const result = await getImportHistoryById(11);
    expect(result.metadata).toEqual({});
  });
});
const uploadRoute = require('../src/routes/upload');

test('upload route maps multipart validation errors to a client error', () => {
  const error = new Error('文件类型与扩展名不匹配');
  const req = {};
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const next = jest.fn();

  uploadRoute.handleUploadError(error, req, res, next);

  expect(next).not.toHaveBeenCalled();
  expect(res.statusCode).toBe(400);
  expect(res.body.success).toBe(false);
});
