const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { studentRoleIn } = require('../constants/roles');

const UPLOADS_DIR = path.join(__dirname, '../../uploads');

function escapeExcelFormula(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /^[\t\r\n]*[=+\-@]/.test(str) ? `'${str}` : str;
}

// Keep archive names platform-independent and prevent traversal/control chars.
function sanitizeZipEntryName(value) {
  const parts = String(value ?? '').split(/[\\/]+/)
    .filter(part => part && part !== '.' && part !== '..')
    .map(part => part.replace(/[\x00-\x1f\x7f]/g, '_').replace(/[:*?"<>|]/g, '_'));
  return parts.join('_').replace(/^\.+$/, '_') || '_';
}

function resolveScopedCollegeId(role, requestedCollegeId, ownCollegeId) {
  const requested = requestedCollegeId == null || requestedCollegeId === '' ? null : Number(requestedCollegeId);
  if (requested !== null && (!Number.isInteger(requested) || requested < 1)) return { ok: false };
  if (role === 'college_admin') {
    if (ownCollegeId == null) return { ok: false };
    return requested == null || Number(ownCollegeId) === requested
      ? { ok: true, collegeId: Number(ownCollegeId) } : { ok: false };
  }
  return { ok: true, collegeId: requested ?? (ownCollegeId == null ? null : Number(ownCollegeId)) };
}

// 标准竞赛排名（1224）：同分同名次，下一个不同分 = 前面人数+1
function assignRank(sorted, scoreKey) {
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      sorted[i]._rank = 1;
    } else if (sorted[i][scoreKey] === sorted[i - 1][scoreKey]) {
      sorted[i]._rank = sorted[i - 1]._rank;
    } else {
      sorted[i]._rank = i + 1;
    }
  }
}

/** 把一组申报行里的附件按自定义 entryName 写进 archiver 实例，统一防路径穿越。 */
function appendAttachmentsToArchive(archive, rows, buildEntryName) {
  const uploadsRoot = path.resolve(UPLOADS_DIR);
  for (const row of rows) {
    let urls;
    try {
      urls = Array.isArray(row.attachment_urls)
        ? row.attachment_urls
        : JSON.parse(row.attachment_urls);
    } catch { continue; }
    if (!Array.isArray(urls) || urls.length === 0) continue;

    for (const url of urls) {
      const filename = path.basename(url);
      const filePath = path.resolve(UPLOADS_DIR, filename);
      if (!filePath.startsWith(uploadsRoot + path.sep) && filePath !== uploadsRoot) continue;
      if (!fs.existsSync(filePath)) continue;
      archive.file(filePath, { name: buildEntryName(row, filename) });
    }
  }
}

/** 校验并解析排名/学习成绩导出的目标班级范围。 */
async function resolveRankingClassScope(req) {
  const { class_name } = req.query;
  const role = req.user.role;

  if (role === 'class_committee') {
    return { ok: true, className: req.user.class_name };
  }
  if (role === 'counselor') {
    if (!class_name) return { ok: false, status: 400, message: '缺少 class_name 参数' };
    const [[cc]] = await pool.query(
      `SELECT id FROM counselor_classes
       WHERE counselor_id=? AND class_name=? AND (college_id=? OR college_id IS NULL)`,
      [req.user.id, class_name, req.user.college_id]
    );
    if (!cc) return { ok: false, status: 403, message: '该班级不在你的管辖范围内' };
    return { ok: true, className: class_name };
  }
  if (role === 'college_admin') {
    if (class_name) {
      const [[check]] = await pool.query(
        'SELECT id FROM users WHERE class_name=? AND college_id=(SELECT college_id FROM users WHERE id=?) LIMIT 1',
        [class_name, req.user.id]
      );
      if (!check) return { ok: false, status: 403, message: '该班级不属于本学院' };
      return { ok: true, className: class_name };
    }
    return { ok: true, className: '' };
  }
  return { ok: true, className: class_name || '' };
}

// 通用：生成某班综测排名xlsx buffer
async function buildRankingBuffer(semesterId, className, collegeId = null) {
  const ExcelJS = require('exceljs');
  const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
  const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
  let sql = `SELECT u.id AS user_id, u.student_id, u.name AS student_name, u.class_name,
      mc1.name AS cat1_name, SUM(COALESCE(a.score_approved, a.score_claimed)) AS cat_score
     FROM applications a
     JOIN users u ON a.user_id = u.id
     JOIN metrics m ON a.metric_id = m.id
     JOIN metric_categories mc2 ON m.category_id = mc2.id
     JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
     WHERE a.semester_id=? AND a.status='approved'`;
  const params = [semesterId];
  // 只有调用方明确指定班级时才加班级过滤。此前这里无条件拼 `AND u.class_name=?`，
  // 而校级导出传入的 className 是空串，于是条件变成 `u.class_name=''` ——
  // 所有学生都有班级名，一行都匹配不到，导出的排名表永远是空的（只有表头）。
  if (className) { sql += ' AND u.class_name=?'; params.push(className); }
  if (collegeId != null) { sql += ' AND u.college_id=?'; params.push(collegeId); }
  sql += ' GROUP BY u.id, mc1.name';
  const [scoreRows] = await pool.query(sql, params);
  const studentMap = {};
  for (const row of scoreRows) {
    if (!studentMap[row.user_id]) studentMap[row.user_id] = { user_id: row.user_id, student_id: row.student_id, name: row.student_name, class_name: row.class_name || '', academic: 0, moral: 0, physical: 0 };
    const s = parseFloat(row.cat_score) || 0;
    if (row.cat1_name === '学习成绩') studentMap[row.user_id].academic = Math.min(s, 60);
    else if (row.cat1_name === '思想道德素质') studentMap[row.user_id].moral = Math.min(s, 25);
    else if (row.cat1_name === '体美劳素质') studentMap[row.user_id].physical = Math.min(s, 15);
  }
  const sorted = Object.values(studentMap).map(s => ({ ...s, total: Math.round((s.academic + s.moral + s.physical) * 100) / 100 })).sort((a, b) => b.total - a.total);
  assignRank(sorted, 'total');
  sorted.forEach(s => { s.rank = s._rank; });
  // 各分类内部排名
  const acadSorted = [...sorted].sort((a, b) => b.academic - a.academic);
  assignRank(acadSorted, 'academic');
  acadSorted.forEach(s => { const t = sorted.find(x => x.user_id === s.user_id); if (t) t.academicRank = s._rank; });
  const moralSorted = [...sorted].sort((a, b) => b.moral - a.moral);
  assignRank(moralSorted, 'moral');
  moralSorted.forEach(s => { const t = sorted.find(x => x.user_id === s.user_id); if (t) t.moralRank = s._rank; });
  const physSorted = [...sorted].sort((a, b) => b.physical - a.physical);
  assignRank(physSorted, 'physical');
  physSorted.forEach(s => { const t = sorted.find(x => x.user_id === s.user_id); if (t) t.physicalRank = s._rank; });
  const students = sorted.slice().sort((a, b) => a.student_id.localeCompare(b.student_id));

  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('综合成绩');

  const border = {
    top: { style: 'thin' }, left: { style: 'thin' },
    bottom: { style: 'thin' }, right: { style: 'thin' },
  };
  const centerAlign = { horizontal: 'center', vertical: 'middle', wrapText: true };

  // 行1：标题，合并 A1:K1
  ws.mergeCells('A1:K1');
  const t = ws.getCell('A1');
  t.value = `${semName}\n${className || '全部班级'}综合测评排名`;
  t.font = { bold: true, size: 13 };
  t.alignment = centerAlign;
  t.border = border;
  ws.getRow(1).height = 40;

  // 行2+3 表头合并
  ws.mergeCells('A2:A3'); ws.mergeCells('B2:B3'); ws.mergeCells('C2:C3');
  ws.mergeCells('D2:E2'); ws.mergeCells('F2:G2'); ws.mergeCells('H2:I2');
  ws.mergeCells('J2:J3'); ws.mergeCells('K2:K3');

  const headers2 = [
    { col: 'A', val: '序号' }, { col: 'B', val: '学号' }, { col: 'C', val: '姓名' },
    { col: 'D', val: '学习成绩' }, { col: 'F', val: '思想道德素质' }, { col: 'H', val: '体美劳素质' },
    { col: 'J', val: '总分' }, { col: 'K', val: '排名' },
  ];
  headers2.forEach(({ col, val }) => {
    const c = ws.getCell(`${col}2`);
    c.value = val; c.font = { bold: true }; c.alignment = centerAlign; c.border = border;
  });
  ws.getRow(2).height = 20;

  const headers3 = [
    { col: 'D', val: '总分' }, { col: 'E', val: '排名' },
    { col: 'F', val: '总分' }, { col: 'G', val: '排名' },
    { col: 'H', val: '总分' }, { col: 'I', val: '排名' },
  ];
  headers3.forEach(({ col, val }) => {
    const c = ws.getCell(`${col}3`);
    c.value = val; c.font = { bold: true }; c.alignment = centerAlign; c.border = border;
  });
  // 行3合并单元格的边框补充
  ['A3', 'B3', 'C3', 'J3', 'K3'].forEach(addr => {
    ws.getCell(addr).border = border;
  });
  ws.getRow(3).height = 18;

  // 数据行
  students.forEach((s, i) => {
    const row = ws.addRow([
      i + 1,
      escapeExcelFormula(s.student_id),
      escapeExcelFormula(s.name),
      s.academic, s.academicRank, s.moral, s.moralRank, s.physical, s.physicalRank, s.total, s.rank,
    ]);
    row.eachCell(cell => { cell.alignment = centerAlign; cell.border = border; });
  });

  // 列宽
  ws.columns = [
    { width: 6 }, { width: 16 }, { width: 10 }, { width: 8 }, { width: 6 }, { width: 10 }, { width: 6 }, { width: 8 }, { width: 6 }, { width: 8 }, { width: 6 },
  ];
  return workbook.xlsx.writeBuffer();
}

// 通用：生成某班学习成绩排名xlsx buffer
async function buildAcademicBuffer(semesterId, className, collegeId = null) {
  const ExcelJS = require('exceljs');
  const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
  const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
  // 与 buildRankingBuffer 同样的问题：不能无条件按班级过滤，否则校级导出
  // （className 为空串）会拼出 `u.class_name=''`，结果永远为空表。
  let academicSql = `SELECT u.student_id, u.name AS student_name, u.class_name,
      SUM(COALESCE(a.score_approved, a.score_claimed)) AS academic_total
     FROM applications a JOIN users u ON a.user_id=u.id JOIN metrics m ON a.metric_id=m.id
     JOIN metric_categories mc2 ON m.category_id=mc2.id JOIN metric_categories mc1 ON mc2.parent_id=mc1.id
     WHERE a.semester_id=? AND a.status='approved' AND mc1.name='学习成绩'`;
  const academicParams = [semesterId];
  if (className) { academicSql += ' AND u.class_name=?'; academicParams.push(className); }
  if (collegeId != null) { academicSql += ' AND u.college_id=?'; academicParams.push(collegeId); }
  academicSql += ' GROUP BY u.id ORDER BY u.student_id';
  const [rows] = await pool.query(academicSql, academicParams);
  const cappedRows = rows.map(s => ({
    ...s,
    academic_total: Math.round(Math.max(0, Math.min(parseFloat(s.academic_total) || 0, 60)) * 100) / 100,
  }));
  const allSorted = [...cappedRows].sort((a, b) => b.academic_total - a.academic_total);
  assignRank(allSorted, 'academic_total');
  const rankMap = {}; allSorted.forEach(s => { rankMap[s.student_id] = s._rank; });
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('学业成绩');
  const border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  const centerAlign = { horizontal: 'center', vertical: 'middle', wrapText: true };
  ws.mergeCells('A1:E1');
  const t = ws.getCell('A1');
  t.value = `${semName}\n${className || '全部班级'}学习成绩排名`;
  t.font = { bold: true, size: 13 };
  t.alignment = centerAlign;
  t.border = border;
  ws.getRow(1).height = 40;
  ['A2', 'B2', 'C2', 'D2', 'E2'].forEach((addr, i) => {
    const c = ws.getCell(addr);
    c.value = ['序号', '学号', '姓名', '总计', '排名'][i];
    c.font = { bold: true }; c.alignment = centerAlign; c.border = border;
  });
  ws.getRow(2).height = 20;
  cappedRows.forEach((s, i) => {
    const row = ws.addRow([
      i + 1,
      escapeExcelFormula(s.student_id),
      escapeExcelFormula(s.student_name),
      s.academic_total,
      rankMap[s.student_id],
    ]);
    row.eachCell(cell => { cell.alignment = centerAlign; cell.border = border; });
  });
  ws.columns = [{ width: 6 }, { width: 16 }, { width: 10 }, { width: 10 }, { width: 6 }];
  return workbook.xlsx.writeBuffer();
}

async function fetchClassCappedRankings(semesterId, className, collegeId = null) {
  const params = [semesterId, className];
  const classScope = collegeId == null ? '' : ' AND u.college_id = ?';
  if (collegeId != null) params.push(collegeId);
  const [rows] = await pool.query(
    `SELECT u.id AS user_id,
            ROUND(
              LEAST(COALESCE(SUM(CASE WHEN mc1.name = '学习成绩' THEN COALESCE(a.score_approved, a.score_claimed) ELSE 0 END), 0), 60) +
              LEAST(COALESCE(SUM(CASE WHEN mc1.name = '思想道德素质' THEN COALESCE(a.score_approved, a.score_claimed) ELSE 0 END), 0), 25) +
              LEAST(COALESCE(SUM(CASE WHEN mc1.name = '体美劳素质' THEN COALESCE(a.score_approved, a.score_claimed) ELSE 0 END), 0), 15),
              2
            ) AS total
     FROM users u
     LEFT JOIN applications a ON a.user_id = u.id AND a.semester_id = ? AND a.status = 'approved'
     LEFT JOIN metrics m ON m.id = a.metric_id
     LEFT JOIN metric_categories mc2 ON mc2.id = m.category_id
     LEFT JOIN metric_categories mc1 ON mc1.id = mc2.parent_id
     WHERE u.class_name = ? AND ${studentRoleIn('u')}${classScope}
     GROUP BY u.id
     ORDER BY total DESC, u.id ASC`,
    params
  );
  const normalized = rows.map(row => ({
    user_id: row.user_id,
    id: row.user_id,
    total: Math.round((parseFloat(row.total) || 0) * 100) / 100,
  }));
  assignRank(normalized, 'total');
  return normalized;
}

module.exports = {
  escapeExcelFormula,
  sanitizeZipEntryName,
  resolveScopedCollegeId,
  assignRank,
  appendAttachmentsToArchive,
  resolveRankingClassScope,
  buildRankingBuffer,
  buildAcademicBuffer,
  fetchClassCappedRankings,
};
