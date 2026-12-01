process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({ query: jest.fn() }));

const pool = require('../src/config/db');
const { calculateFromDB, canReadCalculatedScore } = require('../src/controllers/calculateController');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

const req = (id, params) => ({ user: { id }, params });
const run = async (caller, target, rows = []) => {
  pool.query.mockReset();
  pool.query
    .mockResolvedValueOnce([[caller]])          // 查调用者
    .mockResolvedValueOnce([[target]])          // 查被查对象
    .mockResolvedValueOnce([[{ id: 2 }]])       // 学期存在性
    .mockResolvedValueOnce([rows]);             // 已通过申报汇总
  const res = response();
  await calculateFromDB(req(caller.id, { userId: String(target?.id), semesterId: '2' }), res);
  return res;
};

const COMMITTEE = { id: 77, role: 'class_committee', college_id: 1, class_name: '网工1班', is_archived: 0 };
const STUDENT = { id: 69, role: 'student', college_id: 1, class_name: '网工1班', is_archived: 0 };
const MATE = { id: 70, role: 'student', college_id: 1, class_name: '网工1班', is_archived: 0 };
const COUNSELOR = { id: 88, role: 'counselor', college_id: 1, class_name: null, is_archived: 0 };
const SCHOOL_ADMIN = { id: 1, role: 'school_admin', college_id: null, class_name: null, is_archived: 0 };

/**
 * 班委本人也是学生：他的申报同样要审批、同样算综测分。
 *
 * 此前 /calculate/from-db 一律要求被查对象 role === 'student'，班委查自己会直接拿到
 * 404「学生不存在」—— 前端就算做出成绩页也永远是空的。修的是「查自己」这一条，
 * 查别人的矩阵一个字没动。
 */
describe('综测分数：本人可查，不看角色', () => {
  test('班委查自己拿到分数（此前 404 学生不存在）', async () => {
    const res = await run(COMMITTEE, COMMITTEE, [{ score_approved: '5.00', cat1_name: '学习成绩' }]);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { academic: 5, total: 5, approvedCount: 1 } });
  });

  test('学生查自己拿到分数', async () => {
    const res = await run(STUDENT, STUDENT, [{ score_approved: '46.35', cat1_name: '学习成绩' }]);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.total).toBe(46.35);
  });

  test('三类分数按 60/25/15 封顶后相加', async () => {
    const res = await run(STUDENT, STUDENT, [
      { score_approved: '80', cat1_name: '学习成绩' },
      { score_approved: '30', cat1_name: '思想道德素质' },
      { score_approved: '20', cat1_name: '体美劳素质' },
    ]);
    expect(res.body.data).toMatchObject({ academic: 60, moral: 25, physical: 15, total: 100 });
  });
});

describe('综测分数：越权面没有放宽', () => {
  test('班委可以查本班学生', async () => {
    const res = await run(COMMITTEE, MATE, []);
    expect(res.statusCode).toBe(200);
  });

  test('班委查不到别班学生', async () => {
    const res = await run(COMMITTEE, { id: 71, role: 'student', college_id: 1, class_name: '网工2班', is_archived: 0 }, []);
    expect(res.statusCode).toBe(403);
  });

  test('学生查不了任何别人（同班同学或班委也不行）', async () => {
    const res = await run(STUDENT, MATE, []);
    expect(res.statusCode).toBe(403);
    const resCommittee = await run(STUDENT, COMMITTEE, []);
    expect(resCommittee.statusCode).toBe(403);
  });

  test('校级管理员可查询班委的综测成绩（班委也是学生）', async () => {
    const res = await run(SCHOOL_ADMIN, COMMITTEE, [{ score_approved: '12.00', cat1_name: '学习成绩' }]);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.total).toBe(12);
  });

  test('被查对象不是学生、又非本人时返回 404，不暴露该账号存在', async () => {
    const res = await run(STUDENT, COUNSELOR, []);
    expect(res.statusCode).toBe(404);
  });

  test('canReadCalculatedScore 对本人恒为真，与学生身份无关', () => {
    for (const role of ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin']) {
      expect(canReadCalculatedScore({ id: 5, role }, { id: 5, role })).toBe(true);
    }
  });
});
