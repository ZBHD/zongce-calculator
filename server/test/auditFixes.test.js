'use strict';

jest.mock('../src/config/db', () => ({ query: jest.fn(), getConnection: jest.fn() }));

const ExcelJS = require('exceljs');
const pool = require('../src/config/db');
const { fetchClassCappedRankings } = require('../src/services/exportPackageService');
const { generateReport } = require('../src/controllers/reportController');
const { get: getMetric } = require('../src/controllers/metricsController');
const { parseBatchExcel } = require('../src/controllers/usersController');

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headersSent: false,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    setHeader() {},
  };
}

describe('audit fixes: role scoping, report scoring, metric filtering & excel parsing', () => {
  beforeEach(() => {
    pool.query.mockReset();
  });

  test('fetchClassCappedRankings includes class_committee, LEFT JOINs applications, applies 60/25/15 caps and assigns competition ranks', async () => {
    pool.query.mockResolvedValueOnce([[
      { user_id: 1, total: 95 },
      { user_id: 2, total: 95 },
      { user_id: 3, total: 80 },
      { user_id: 4, total: 0 },
    ]]);

    const rows = await fetchClassCappedRankings(5, '计科2401', 2);

    expect(pool.query).toHaveBeenCalledTimes(1);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain("u.role IN ('student','class_committee')");
    expect(sql).toContain('LEFT JOIN applications a');
    expect(sql).toContain('LEAST(');
    expect(sql).toContain(', 60)');
    expect(sql).toContain(', 25)');
    expect(sql).toContain(', 15)');
    expect(params).toEqual([5, '计科2401', 2]);

    expect(rows.map(r => ({ id: r.id, total: r.total, rank: r._rank }))).toEqual([
      { id: 1, total: 95, rank: 1 },
      { id: 2, total: 95, rank: 1 },
      { id: 3, total: 80, rank: 3 },
      { id: 4, total: 0, rank: 4 },
    ]);
  });

  test('reportController.generateReport queries student OR class_committee rather than role = student only', async () => {
    pool.query.mockResolvedValueOnce([[]]);
    const res = mockRes();

    await generateReport(
      { params: { userId: '12', semesterId: '1' }, user: { id: 12, role: 'class_committee' } },
      res
    );

    expect(pool.query).toHaveBeenCalledTimes(1);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain("u.role IN ('student','class_committee')");
    expect(sql).not.toContain("role = 'student'");
    expect(params).toEqual(['12']);
    expect(res.statusCode).toBe(404);
  });

  test('metricsController.get filters internal fields for student and unknown non-staff roles, but keeps them for school_admin', async () => {
    const sampleMetric = {
      id: 10,
      name: '国家奖学金',
      college_id: 3,
      created_by: 99,
      deleted_at: null,
      sort_order: 5,
      is_active: 1,
    };

    pool.query.mockResolvedValueOnce([[{ ...sampleMetric }]]);
    const studentRes = mockRes();
    await getMetric({ params: { id: '10' }, user: { role: 'student', college_id: 3 } }, studentRes);
    expect(studentRes.body.data.college_id).toBeUndefined();
    expect(studentRes.body.data.created_by).toBeUndefined();
    expect(studentRes.body.data.deleted_at).toBeUndefined();
    expect(studentRes.body.data.sort_order).toBeUndefined();

    pool.query.mockResolvedValueOnce([[{ ...sampleMetric }]]);
    const unknownRes = mockRes();
    await getMetric({ params: { id: '10' }, user: { role: 'guest' } }, unknownRes);
    expect(unknownRes.body.data.college_id).toBeUndefined();
    expect(unknownRes.body.data.created_by).toBeUndefined();

    pool.query.mockResolvedValueOnce([[{ ...sampleMetric }]]);
    const adminRes = mockRes();
    await getMetric({ params: { id: '10' }, user: { role: 'school_admin' } }, adminRes);
    expect(adminRes.body.data.college_id).toBe(3);
    expect(adminRes.body.data.created_by).toBe(99);
    expect(adminRes.body.data.sort_order).toBe(5);
  });

  test('usersController.parseBatchExcel parses multiple sheets, skips <4-col sheets, and builds preview', async () => {
    const wb = new ExcelJS.Workbook();
    const s1 = wb.addWorksheet('学生');
    s1.addRow(['学号', '姓名', '角色', '班级', '学院ID', '密码']);
    s1.addRow(['2024001', '张三', 'student', '计科2401', 2, 'Pass123!']);
    s1.addRow(['2024002', '李四', '', '计科2401', '', '']);

    const s2 = wb.addWorksheet('班委');
    s2.addRow(['学号', '姓名', '角色', '班级', '学院ID', '密码']);
    s2.addRow(['2024003', '王五', 'class_committee', '计科2402', 3, 'Abc123!']);

    const s3 = wb.addWorksheet('学院表');
    s3.addRow(['学院ID', '名称', '编码']);
    s3.addRow([1, '计算机学院', 'CS']);

    const buffer = await wb.xlsx.writeBuffer();
    const res = mockRes();
    await parseBatchExcel({ file: { buffer: Buffer.from(buffer) } }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.users).toEqual([
      { student_id: '2024001', name: '张三', role: 'student', class_name: '计科2401', college_id: 2, password: 'Pass123!' },
      { student_id: '2024002', name: '李四', role: 'student', class_name: '计科2401', college_id: null, password: '123456' },
      { student_id: '2024003', name: '王五', role: 'class_committee', class_name: '计科2402', college_id: 3, password: 'Abc123!' },
    ]);
    expect(res.body.data.preview[0]).toEqual(['学号', '姓名', '角色', '班级', '学院ID', '密码']);
    expect(res.body.data.preview).toHaveLength(4);
  });
});
