process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-for-jest-only';

jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  getConnection: jest.fn(),
}));
jest.mock('../src/services/auditLogger', () => ({
  recordAudit: jest.fn().mockResolvedValue({}),
}));
jest.mock('../src/middleware/securityLog', () => ({
  securityLog: jest.fn(),
}));
jest.mock('../src/services/imagePreview', () => ({
  createImagePreview: jest.fn(),
}));
jest.mock('../src/services/importHistoryService', () => ({
  getImportHistories: jest.fn(),
  getImportHistoryById: jest.fn(),
  getImportStatistics: jest.fn(),
}));

const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const pool = require('../src/config/db');
const { createImagePreview } = require('../src/services/imagePreview');
const { getImportHistoryById } = require('../src/services/importHistoryService');

const appealsController = require('../src/controllers/appealsController');
const applicationsController = require('../src/controllers/applicationsController');
const usersController = require('../src/controllers/usersController');
const authController = require('../src/controllers/authController');
const announcementsController = require('../src/controllers/announcementsController');
const uploadController = require('../src/controllers/uploadController');
const exportPackageService = require('../src/services/exportPackageService');
const metricsController = require('../src/controllers/metricsController');
const semestersController = require('../src/controllers/semestersController');
const importHistoryController = require('../src/controllers/importHistoryController');

function createRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    setHeader(k, v) { this.headers[k] = v; return this; },
    getHeader(k) { return this.headers[k]; },
  };
}

function createConn(queryImpl) {
  return {
    beginTransaction: jest.fn().mockResolvedValue(),
    commit: jest.fn().mockResolvedValue(),
    rollback: jest.fn().mockResolvedValue(),
    release: jest.fn(),
    query: queryImpl || jest.fn(),
  };
}

describe('Round-2 Security & Logic Audit Regression Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('1a. class_committee cannot handle own appeal (403)', async () => {
    const conn = createConn(jest.fn().mockResolvedValueOnce([[{
      id: 10, appeal_status: 'pending', application_id: 20,
      app_status: 'appealing', score_claimed: 5, metric_id: 1,
      user_id: 77, semester_id: 1, class_name: '网工1班', college_id: 1,
      metric_name: '竞赛', max_score: 10, is_deduction: 0, is_archived: 0,
      workflow_stage: 'student_filling',
    }]]));
    pool.getConnection.mockResolvedValueOnce(conn);
    const res = createRes();
    await appealsController.handle({
      params: { id: '10' },
      body: { status: 'approved' },
      user: { id: 77, role: 'class_committee', class_name: '网工1班', college_id: 1 },
    }, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/自己/);
    expect(conn.rollback).toHaveBeenCalled();
  });

  test('1b. class_committee cannot handle appeal from same class_name in different college (403)', async () => {
    const conn = createConn(jest.fn().mockResolvedValueOnce([[{
      id: 11, appeal_status: 'pending', application_id: 21,
      app_status: 'appealing', score_claimed: 5, metric_id: 1,
      user_id: 99, semester_id: 1, class_name: '1班', college_id: 2,
      metric_name: '竞赛', max_score: 10, is_deduction: 0, is_archived: 0,
      workflow_stage: 'student_filling',
    }]]));
    pool.getConnection.mockResolvedValueOnce(conn);
    const res = createRes();
    await appealsController.handle({
      params: { id: '11' },
      body: { status: 'approved' },
      user: { id: 77, role: 'class_committee', class_name: '1班', college_id: null },
    }, res);
    expect(res.statusCode).toBe(403);
  });

  test('2a. appealsController.create & handle reject when workflow_stage is locked (409)', async () => {
    const conn1 = createConn(jest.fn().mockResolvedValueOnce([[{
      id: 20, user_id: 69, status: 'rejected', semester_id: 1,
      class_name: '网工1班', college_id: 1, is_archived: 0, workflow_stage: 'class_submitted',
    }]]));
    pool.getConnection.mockResolvedValueOnce(conn1);
    const res1 = createRes();
    await appealsController.create({
      body: { application_id: 20, reason: '这是一个超过十个字的合法申诉理由' },
      user: { id: 69, role: 'student' },
    }, res1);
    expect(res1.statusCode).toBe(409);

    const conn2 = createConn(jest.fn().mockResolvedValueOnce([[{
      id: 10, appeal_status: 'pending', application_id: 20,
      app_status: 'appealing', score_claimed: 5, metric_id: 1,
      user_id: 69, semester_id: 1, class_name: '网工1班', college_id: 1,
      metric_name: '竞赛', max_score: 10, is_deduction: 0, is_archived: 0,
      workflow_stage: 'finalized',
    }]]));
    pool.getConnection.mockResolvedValueOnce(conn2);
    const res2 = createRes();
    await appealsController.handle({
      params: { id: '10' },
      body: { status: 'approved' },
      user: { id: 77, role: 'class_committee', class_name: '网工1班', college_id: 1 },
    }, res2);
    expect(res2.statusCode).toBe(409);
  });

  test('2b. applicationsController create/review/remove reject when workflow_stage is locked (409)', async () => {
    const connCreate = createConn(jest.fn()
      .mockResolvedValueOnce([[{ id: 69, college_id: 1, is_archived: 0, workflow_stage: 'counselor_confirmed' }]])
      .mockResolvedValueOnce([[{ id: 1, is_active: 1, is_archived: 0, submit_deadline: null, end_date: null }]]));
    pool.getConnection.mockResolvedValueOnce(connCreate);
    const resCreate = createRes();
    await applicationsController.create({
      body: { semester_id: 1, metric_id: 1, score_claimed: 2 },
      user: { id: 69, role: 'student' },
    }, resCreate);
    expect(resCreate.statusCode).toBe(409);

    const connReview = createConn(jest.fn().mockResolvedValueOnce([[{
      score_claimed: 2, user_id: 69, status: 'pending', metric_id: 1, semester_id: 1,
      extra_data: null, class_name: '网工1班', college_id: 1, is_archived: 0,
      workflow_stage: 'college_submitted', metric_name: '志愿', score_type: 'fixed',
      score_value: 2, score_config: null, is_one_time: 0, max_score: 5,
      is_deduction: 0, is_active: 1, is_single_choice: 0,
    }]]));
    pool.getConnection.mockResolvedValueOnce(connReview);
    const resReview = createRes();
    await applicationsController.review({
      params: { id: '1' },
      body: { status: 'approved' },
      user: { id: 77, role: 'class_committee', class_name: '网工1班', college_id: 1 },
    }, resReview);
    expect(resReview.statusCode).toBe(409);

    const connRemove = createConn(jest.fn().mockResolvedValueOnce([[{
      status: 'pending', user_id: 69, is_archived: 0, workflow_stage: 'class_submitted',
    }]]));
    pool.getConnection.mockResolvedValueOnce(connRemove);
    const resRemove = createRes();
    await applicationsController.remove({
      params: { id: '1' },
      user: { id: 69, role: 'student' },
    }, resRemove);
    expect(resRemove.statusCode).toBe(409);
  });

  test('3. usersController blocks creating/promoting college_admin without college_id', async () => {
    // update: school_admin updating an unbound college_admin without supplying college_id
    pool.query
      .mockResolvedValueOnce([[{ id: 1, role: 'school_admin', college_id: null, class_name: null }]])
      .mockResolvedValueOnce([[{ id: 50, role: 'college_admin', college_id: null, class_name: null }]]);
    const resUpd = createRes();
    await usersController.update({
      params: { id: '50' },
      body: { role: 'college_admin' },
      user: { id: 1, role: 'school_admin' },
    }, resUpd);
    expect(resUpd.statusCode).toBe(400);

    // batchImport: college_admin without college_id
    pool.query.mockResolvedValueOnce([[{ id: 1, role: 'school_admin', college_id: null, class_name: null }]]);
    const resImp = createRes();
    await usersController.batchImport({
      body: { users: [{ student_id: 'CA01', name: '院管', role: 'college_admin', password: 'Password@1' }] },
      user: { id: 1, role: 'school_admin' },
    }, resImp);
    expect(resImp.statusCode).toBe(200);
    expect(resImp.body.created).toBe(0);
    expect(resImp.body.errors[0].reason).toMatch(/学院/);

    // batchUpdate: setting role=college_admin on unbound target
    pool.query
      .mockResolvedValueOnce([[{ id: 1, role: 'school_admin', college_id: null, class_name: null }]])
      .mockResolvedValueOnce([[{ id: 50, role: 'college_admin', college_id: null, class_name: null }]]);
    const resBatch = createRes();
    await usersController.batchUpdate({
      body: { ids: [50], role: 'college_admin' },
      user: { id: 1, role: 'school_admin' },
    }, resBatch);
    expect(resBatch.statusCode).toBe(400);
  });

  test('4. authController.login rejects archived users with 403 and sets no cookies', async () => {
    pool.query.mockResolvedValueOnce([[{
      id: 99, student_id: 'S001', password: '$2a$10$invalidhashvalue', is_archived: 1,
    }]]);
    const res = createRes();
    await authController.login({
      body: { student_id: 'S001', password: 'any' },
      ip: '127.0.0.1',
      headers: {},
    }, res);
    expect(res.statusCode).toBe(403);
    expect(res.headers['Set-Cookie']).toBeUndefined();
    expect(res.body.token).toBeUndefined();
  });

  test('5. announcementsController isolates same-named classes across colleges', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 10, role: 'student', class_name: '1班', college_id: 2 }]])
      .mockResolvedValueOnce([[{
        id: 1, title: '学院1通知', content: '仅学院1', priority: 'normal',
        target_role: 'student', target_class: '1班',
        starts_at: null, expires_at: null, status: 'published',
        created_at: new Date(), created_by: 5,
        creator_name: '张辅导员', creator_role: 'counselor',
        creator_college_id: 1, creator_class_name: null,
      }]])
      .mockResolvedValueOnce([[{ counselor_id: 5, class_name: '1班', college_id: 1 }]]);
    const res = createRes();
    await announcementsController.list({ user: { id: 10 } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  test('6. uploadController catch block returns 500 cleanly without ReferenceError and unlinks preview', async () => {
    const unlinkSpy = jest.spyOn(fs, 'unlink').mockImplementation((_p, cb) => { if (cb) cb(null); });
    createImagePreview.mockResolvedValueOnce({ filename: 'test.png.prev.jpg', sizeBytes: 123 });
    pool.query.mockRejectedValueOnce(new Error('DB insert failed'));
    const res = createRes();
    await uploadController.uploadFile({
      user: { id: 1 },
      body: {},
      file: {
        filename: 'test.png',
        originalname: 'test.png',
        mimetype: 'image/png',
        size: 1024,
        path: path.join(__dirname, 'test.png'),
      },
    }, res);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ success: false, message: '文件记录失败' });
    expect(unlinkSpy).toHaveBeenCalledTimes(2);
    unlinkSpy.mockRestore();
  });

  test('7. exportPackageService escapes formula injection and caps academic total at 60', async () => {
    expect(exportPackageService.escapeExcelFormula('=CMD()')).toBe("'=CMD()");
    expect(exportPackageService.escapeExcelFormula('+1+1')).toBe("'+1+1");
    expect(exportPackageService.escapeExcelFormula('-1')).toBe("'-1");
    expect(exportPackageService.escapeExcelFormula('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(exportPackageService.escapeExcelFormula('\t=1')).toBe("'\t=1");
    expect(exportPackageService.escapeExcelFormula('2024001')).toBe('2024001');

    pool.query
      .mockResolvedValueOnce([[{ name: '2025-2026学年' }]])
      .mockResolvedValueOnce([[
        { student_id: '=1+1', student_name: '@evil', class_name: '1班', academic_total: '75.50' },
      ]]);
    const buf = await exportPackageService.buildAcademicBuffer(1, '1班', 1);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet('学业成绩');
    const dataRow = ws.getRow(3);
    expect(dataRow.getCell(2).value).toBe("'=1+1");
    expect(dataRow.getCell(3).value).toBe("'@evil");
    expect(dataRow.getCell(4).value).toBe(60);
  });

  test('8. metricsController.batchUpdate accepts string IDs and validates/avoids double-stringifying score_config', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id: 101 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);
    const res = createRes();
    await metricsController.batchUpdate({
      user: { id: 2, role: 'college_admin', college_id: 1 },
      body: { ids: ['101'], updates: { score_config: '{"a":1}' } },
    }, res);
    expect(res.statusCode).toBe(200);
    const updateCall = pool.query.mock.calls[1];
    expect(updateCall[1][0]).toBe('{"a":1}');

    pool.query.mockResolvedValueOnce([[{ id: 101 }]]);
    const resBad = createRes();
    await metricsController.batchUpdate({
      user: { id: 2, role: 'college_admin', college_id: 1 },
      body: { ids: [101], updates: { score_config: '{bad json' } },
    }, resBad);
    expect(resBad.statusCode).toBe(400);
  });

  test('9. semestersController.update blocks reactivating an archived semester (409)', async () => {
    pool.query.mockResolvedValueOnce([[{ id: 3, is_archived: 1 }]]);
    const res = createRes();
    await semestersController.update({
      params: { id: '3' },
      body: { is_active: true },
      user: { id: 1, role: 'school_admin' },
    }, res);
    expect(res.statusCode).toBe(409);
  });

  test('10. importHistoryController.rollback scopes UPDATE metrics by college_id for college_admin', async () => {
    getImportHistoryById.mockResolvedValueOnce({
      id: 8, status: 'completed', college_id: 5, user_id: 20,
      metadata: { created_metric_ids: [11, 12] },
    });
    const conn = createConn(jest.fn()
      .mockResolvedValueOnce([{ affectedRows: 2 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]));
    pool.getConnection.mockResolvedValueOnce(conn);

    const res = createRes();
    await importHistoryController.rollback({
      params: { id: '8' },
      user: { id: 20, role: 'college_admin', college_id: 5 },
    }, res);
    expect(res.statusCode).toBe(200);
    const [sql, params] = conn.query.mock.calls[0];
    expect(sql).toMatch(/AND college_id=\?/);
    expect(params).toEqual([11, 12, 5]);
  });

  test('11. semestersController.list formats Date objects as local YYYY-MM-DD without UTC shift', async () => {
    pool.query.mockResolvedValueOnce([[{
      id: 2,
      name: '2026-2027学年第一学期',
      start_date: new Date(2026, 7, 31, 0, 0, 0),
      end_date: new Date(2027, 0, 14, 0, 0, 0),
      submit_deadline: new Date(2026, 8, 30, 0, 0, 0),
      stats_snapshot: '{"secret":1}',
    }]]);
    const res = createRes();
    await semestersController.list({ user: { id: 1, role: 'student' } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.data[0].start_date).toBe('2026-08-31');
    expect(res.body.data[0].end_date).toBe('2027-01-14');
    expect(res.body.data[0].submit_deadline).toBe('2026-09-30');
    expect(res.body.data[0].stats_snapshot).toBeUndefined();
  });
});
