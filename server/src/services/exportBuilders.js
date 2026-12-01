'use strict';

/**
 * 各类导出的打包实现 —— 供 exportJobs 的后台 worker 调用。
 *
 * 这些逻辑逐字搬自 exportController 的同步版本，产物结构必须完全一致：
 * 「班级/学号_姓名/项目/附件」这套约定班委已经在用，不能改。
 *
 * 每个 builder 提供两个函数：
 *   describe(params) → 预计条目总数。进度条要用它算百分比；算不出来就返回 0，
 *                      此时进度停在 50%（"进行中"），不要伪造一个假的精确值。
 *   build(archive, params) → 把内容塞进 archiver 实例。
 */

const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { buildRankingBuffer, buildAcademicBuffer, sanitizeZipEntryName } = require('./exportPackageService');

const UPLOADS_DIR = path.join(__dirname, '../../uploads');

/** 数一下这批申报行里总共能落进包里的附件个数（与 addAttachments 口径一致）。 */
function countAttachments(rows) {
  let n = 0;
  for (const row of rows) {
    let urls;
    try { urls = Array.isArray(row.attachment_urls) ? row.attachment_urls : JSON.parse(row.attachment_urls); }
    catch { continue; }
    if (!Array.isArray(urls)) continue;
    for (const url of urls) {
      const fpath = path.resolve(UPLOADS_DIR, path.basename(url));
      if (!fpath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) continue;
      if (fs.existsSync(fpath)) n += 1;
    }
  }
  return n;
}

function addAttachments(archive, rows, nameFor) {
  let added = 0;
  for (const row of rows) {
    let urls;
    try { urls = Array.isArray(row.attachment_urls) ? row.attachment_urls : JSON.parse(row.attachment_urls); }
    catch { continue; }
    if (!Array.isArray(urls) || !urls.length) continue;
    for (const url of urls) {
      const fname = path.basename(url);
      const fpath = path.resolve(UPLOADS_DIR, fname);
      if (!fpath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) continue;
      if (!fs.existsSync(fpath)) continue;
      archive.file(fpath, { name: nameFor(row, fname) });
      added += 1;
    }
  }
  return added;
}

const ATTACH_SELECT = `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name, u.class_name, u.college_id
   FROM applications a
   JOIN users u ON a.user_id = u.id
   JOIN metrics m ON a.metric_id = m.id
   WHERE a.semester_id = ? AND a.status = 'approved'
     AND a.attachment_urls IS NOT NULL AND a.attachment_urls != 'null' AND a.attachment_urls != '[]'`;

// ── 班级佐证材料（class_committee / college_admin / school_admin）──────────────
// 结构：班级 / 学号_姓名 / 项目 / 附件
const materials = {
  async describe({ semesterId, collegeId, className }) {
    let sql = ATTACH_SELECT;
    const params = [semesterId];
    if (collegeId != null) { sql += ' AND u.college_id = ?'; params.push(collegeId); }
    if (className) { sql += ' AND u.class_name = ?'; params.push(className); }
    const [rows] = await pool.query(sql, params);
    return countAttachments(rows);
  },
  async build(archive, { semesterId, collegeId, className }) {
    let sql = ATTACH_SELECT;
    const params = [semesterId];
    if (collegeId != null) { sql += ' AND u.college_id = ?'; params.push(collegeId); }
    if (className) { sql += ' AND u.class_name = ?'; params.push(className); }
    const [rows] = await pool.query(sql, params);
    addAttachments(archive, rows, (row, fname) =>
      `${sanitizeZipEntryName(row.class_name || '未分班')}/${sanitizeZipEntryName(`${row.student_id}_${row.student_name}`)}/${sanitizeZipEntryName(row.metric_name)}/${sanitizeZipEntryName(fname)}`
    );
  },
};

// ── 辅导员包：管辖班级 / （排名.xlsx + 学习成绩.xlsx + 佐证材料/）───────────────
const counselorPackage = {
  async describe(params) {
    const { classes, scopePairs, scopeParams, semesterId } = params;
    const [rows] = await pool.query(
      `${ATTACH_SELECT} AND (${scopePairs})`, [semesterId, ...scopeParams]
    );
    // 每个班两个 xlsx + 该班附件
    return (classes?.length || 0) * 2 + countAttachments(rows);
  },
  async build(archive, params) {
    const { semesterId, classes, scopePairs, scopeParams, counselorCollegeId } = params;
    const [rows] = await pool.query(
      `${ATTACH_SELECT} AND (${scopePairs})`, [semesterId, ...scopeParams]
    );
    for (const assignment of classes) {
      const className = assignment.class_name;
      const gradeMatch = className.match(/(\d{4})/);
      const grade = gradeMatch ? `${gradeMatch[1]}级` : '其他年级';
      const prefix = `${grade}/${className}`;
      const scopedCollegeId = assignment.college_id ?? counselorCollegeId;
      try {
        const buf = await buildRankingBuffer(semesterId, className, scopedCollegeId);
        archive.append(buf, { name: `${sanitizeZipEntryName(prefix)}/${sanitizeZipEntryName(className)}_综测排名.xlsx` });
      } catch { /* 单个班的排名算不出来不该让整包失败 */ }
      try {
        const buf = await buildAcademicBuffer(semesterId, className, scopedCollegeId);
        archive.append(buf, { name: `${sanitizeZipEntryName(prefix)}/${sanitizeZipEntryName(className)}_学习成绩排名.xlsx` });
      } catch { /* 同上 */ }
      const classAttach = rows.filter(r => r.class_name === className
        && (scopedCollegeId == null ? r.college_id == null : String(r.college_id) === String(scopedCollegeId)));
      addAttachments(archive, classAttach, (row, fname) =>
        `${sanitizeZipEntryName(prefix)}/佐证材料/${sanitizeZipEntryName(`${row.student_id}_${row.student_name}`)}/${sanitizeZipEntryName(row.metric_name)}/${sanitizeZipEntryName(fname)}`
      );
    }
  },
};

// ── 学院包：学院/年级/班级/（排名 + 学习成绩 + 佐证材料/）──────────────────────
const collegePackage = {
  async describe(params) {
    const { semesterId, collegeId, classes } = params;
    const [rows] = await pool.query(
      `${ATTACH_SELECT} AND u.college_id = ?`, [semesterId, collegeId]
    );
    return (classes?.length || 0) * 2 + countAttachments(rows);
  },
  async build(archive, params) {
    const { semesterId, collegeId, collegeName, classes } = params;
    const [rows] = await pool.query(
      `${ATTACH_SELECT} AND u.college_id = ?`, [semesterId, collegeId]
    );
    const rootDir = `${collegeName}_综测材料包`;
    for (const className of classes) {
      const gradeMatch = className.match(/(\d{4})/);
      const grade = gradeMatch ? `${gradeMatch[1]}级` : '其他年级';
      const prefix = `${rootDir}/${grade}/${className}`;
      try {
        const buf = await buildRankingBuffer(semesterId, className, collegeId);
        archive.append(buf, { name: `${sanitizeZipEntryName(prefix)}/${sanitizeZipEntryName(className)}_综测排名.xlsx` });
      } catch { /* 跳过 */ }
      try {
        const buf = await buildAcademicBuffer(semesterId, className, collegeId);
        archive.append(buf, { name: `${sanitizeZipEntryName(prefix)}/${sanitizeZipEntryName(className)}_学习成绩排名.xlsx` });
      } catch { /* 跳过 */ }
      const classAttach = rows.filter(r => r.class_name === className
        && String(r.college_id) === String(collegeId));
      addAttachments(archive, classAttach, (row, fname) =>
        `${sanitizeZipEntryName(prefix)}/佐证材料/${sanitizeZipEntryName(`${row.student_id}_${row.student_name}`)}/${sanitizeZipEntryName(row.metric_name)}/${sanitizeZipEntryName(fname)}`
      );
    }
  },
};

// ── 单班材料包（院级 / 辅导员）：排名 + 学习成绩 + 佐证材料（同级）──────────────
const classPackage = {
  async describe({ semesterId, className, collegeId }) {
    const [rows] = await pool.query(
      `${ATTACH_SELECT} AND u.class_name = ? AND u.college_id ${collegeId == null ? 'IS NULL' : '= ?'}`,
      collegeId == null ? [semesterId, className] : [semesterId, className, collegeId]
    );
    return 2 + countAttachments(rows);
  },
  async build(archive, { semesterId, className, collegeId }) {
    const [rows] = await pool.query(
      `${ATTACH_SELECT} AND u.class_name = ? AND u.college_id ${collegeId == null ? 'IS NULL' : '= ?'}`,
      collegeId == null ? [semesterId, className] : [semesterId, className, collegeId]
    );
    try {
      const buf = await buildRankingBuffer(semesterId, className, collegeId);
      archive.append(buf, { name: `${sanitizeZipEntryName(className)}_综测排名.xlsx` });
    } catch { /* 跳过 */ }
    try {
      const buf = await buildAcademicBuffer(semesterId, className, collegeId);
      archive.append(buf, { name: `${sanitizeZipEntryName(className)}_学习成绩排名.xlsx` });
    } catch { /* 跳过 */ }
    addAttachments(archive, rows, (row, fname) =>
      `佐证材料/${sanitizeZipEntryName(`${row.student_id}_${row.student_name}`)}/${sanitizeZipEntryName(row.metric_name)}/${sanitizeZipEntryName(fname)}`
    );
  },
};

const BUILDERS = {
  materials,
  'college-package': collegePackage,
  'counselor-package': counselorPackage,
  'college-class-package': classPackage,
  'counselor-class-package': classPackage,
};

module.exports = BUILDERS;
