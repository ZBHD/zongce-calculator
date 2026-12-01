const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const pool = require('../config/db');
const {
  sanitizeZipEntryName,
  resolveScopedCollegeId,
  assignRank,
  appendAttachmentsToArchive,
  resolveRankingClassScope,
  buildRankingBuffer,
  buildAcademicBuffer,
  fetchClassCappedRankings,
} = require('../services/exportPackageService');

// GET /api/export/materials/:semesterId
// 将该学期所有已审批通过申请的附件打包为 ZIP 下载
// ZIP 内目录结构（- 表层级，_ 表同层并列）：班级/学号_姓名/项目名称/附件
async function exportMaterials(req, res) {
  try {
    const { semesterId } = req.params;
    const role = req.user.role;

    let query = `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name, u.class_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       WHERE a.semester_id = ? AND a.status = 'approved' AND a.attachment_urls IS NOT NULL AND a.attachment_urls != 'null' AND a.attachment_urls != '[]'`;
    const params = [semesterId];

    if (role === 'class_committee') {
      query += ' AND u.class_name = ? AND ' + (req.user.college_id == null ? 'u.college_id IS NULL' : 'u.college_id = ?');
      params.push(req.user.class_name);
      if (req.user.college_id != null) params.push(req.user.college_id);
    } else if (role === 'counselor') {
      const [ccRows] = await pool.query('SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [req.user.id]);
      const classNames = ccRows.map(r => r.class_name);
      if (classNames.length === 0) return res.status(403).json({ success: false, message: '无管辖班级' });
      const scopes = ccRows.map(() => '(u.class_name=? AND (u.college_id=? OR ? IS NULL))').join(' OR ');
      query += ` AND (${scopes})`;
      for (const row of ccRows) params.push(row.class_name, row.college_id, row.college_id);
    } else if (role === 'college_admin') {
      query += ' AND u.college_id = (SELECT college_id FROM users WHERE id=?)';
      params.push(req.user.id);
    }

    const [rows] = await pool.query(query, params);
    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
    const className = role === 'class_committee' ? req.user.class_name : '';
    const zipFname = className ? `${className}${semName}佐证材料.zip` : `佐证材料_${semName}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipFname)}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    appendAttachmentsToArchive(archive, rows, (row, filename) =>
      `${sanitizeZipEntryName(row.class_name || '未分班')}/${sanitizeZipEntryName(`${row.student_id}_${row.student_name}`)}/${sanitizeZipEntryName(row.metric_name)}/${sanitizeZipEntryName(filename)}`
    );

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: e.message });
    }
  }
}

// GET /api/export/report/:userId/:semesterId — 个人综测报告 PDF
async function exportReport(req, res) {
  let PDFDocument;
  try {
    PDFDocument = require('pdfkit');
  } catch (e) {
    return res.status(500).json({ success: false, message: 'pdfkit 未安装，请运行 npm install pdfkit' });
  }
  try {
    const { userId, semesterId } = req.params;
    const requesterId = req.user.id;
    const requesterRole = req.user.role;

    if (String(requesterId) !== String(userId)) {
      if (!['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(requesterRole)) {
        return res.status(403).json({ success: false, message: '权限不足' });
      }
      const [[targetUser]] = await pool.query('SELECT class_name, college_id FROM users WHERE id=?', [userId]);
      if (!targetUser) return res.status(404).json({ success: false, message: '用户不存在' });
      if (requesterRole === 'class_committee') {
        if (targetUser.class_name !== req.user.class_name
          || (req.user.college_id != null && targetUser.college_id !== req.user.college_id)) {
          return res.status(403).json({ success: false, message: '只能查看本班学生的报告' });
        }
      } else if (requesterRole === 'counselor') {
        const [[cc]] = await pool.query(
          `SELECT id FROM counselor_classes
           WHERE counselor_id=? AND class_name=? AND (college_id=? OR college_id IS NULL)`,
          [req.user.id, targetUser.class_name, targetUser.college_id]
        );
        if (!cc) return res.status(403).json({ success: false, message: '只能查看管辖班级学生的报告' });
      } else if (requesterRole === 'college_admin') {
        const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
        const callerCollegeId = caller?.college_id ?? req.user.college_id;
        if (callerCollegeId == null || targetUser.college_id == null
          || String(targetUser.college_id) !== String(callerCollegeId)) {
          return res.status(403).json({ success: false, message: '只能查看本学院学生的报告' });
        }
      }
    }

    const [userRows] = await pool.query(
      'SELECT student_id, name, class_name, college_id FROM users WHERE id = ?', [userId]
    );
    if (!userRows.length) return res.status(404).json({ success: false, message: '用户不存在' });
    const user = userRows[0];

    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id = ?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;

    const [appRows] = await pool.query(
      `SELECT m.name AS metric_name, mc1.name AS cat1_name,
              COALESCE(a.score_approved, a.score_claimed) AS score
       FROM applications a
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
       ORDER BY mc1.name, m.name`,
      [userId, semesterId]
    );

    let academic = 0, moral = 0, physical = 0;
    for (const r of appRows) {
      const s = parseFloat(r.score) || 0;
      if (r.cat1_name === '学习成绩') academic += s;
      else if (r.cat1_name === '思想道德素质') moral += s;
      else if (r.cat1_name === '体美劳素质') physical += s;
    }
    academic = Math.min(academic, 60);
    moral = Math.min(moral, 25);
    physical = Math.min(physical, 15);
    const total = Math.round((academic + moral + physical) * 100) / 100;

    const classRows = await fetchClassCappedRankings(semesterId, user.class_name, user.college_id);
    const studentRow = classRows.find(r => String(r.id) === String(userId));
    const classRank = studentRow ? studentRow._rank : '-';
    const classTotal = classRows.length;

    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const filename = encodeURIComponent(`${user.name}_${semName}_综测报告.pdf`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
    doc.pipe(res);

    const fontPath = path.join(__dirname, '../assets/fonts/simhei.ttf');
    if (fs.existsSync(fontPath)) {
      doc.registerFont('SimHei', fontPath);
      doc.font('SimHei');
    }

    doc.fontSize(18).text('综合测评报告', { align: 'center' });
    doc.fontSize(12).text(`${semName}`, { align: 'center' });
    doc.moveDown();

    doc.fontSize(12)
      .text(`姓名：${user.name}   学号：${user.student_id}   班级：${user.class_name || '-'}`)
      .moveDown(0.5);

    doc.text('─'.repeat(60)).moveDown(0.5);
    doc.fontSize(13).text('各维度得分').moveDown(0.3);
    doc.fontSize(12)
      .text(`学习成绩（满分60）：${academic}`)
      .text(`思想道德素质（满分25）：${moral}`)
      .text(`体美劳素质（满分15）：${physical}`)
      .text(`综测总分：${total}`)
      .moveDown(0.5);

    doc.text(`班级排名：第 ${classRank} 名 / 共 ${classTotal} 人`).moveDown(0.5);

    doc.text('─'.repeat(60)).moveDown(0.5);
    doc.fontSize(13).text('已通过项目清单').moveDown(0.3);
    doc.fontSize(11);
    if (appRows.length === 0) {
      doc.text('（暂无已通过项目）');
    } else {
      appRows.forEach((r, i) => {
        doc.text(`${i + 1}. [${r.cat1_name}] ${r.metric_name}  +${parseFloat(r.score) || 0}分`);
      });
    }

    doc.end();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// 打包某班级的排名表 + 学业表 + 佐证材料到 archive
async function appendClassBundle(archive, { semesterId, className, scopedCollegeId, prefix, attachRows }) {
  try {
    const buf = await buildRankingBuffer(semesterId, className, scopedCollegeId);
    archive.append(buf, { name: `${prefix ? sanitizeZipEntryName(prefix) + '/' : ''}${sanitizeZipEntryName(className)}_综测排名.xlsx` });
  } catch {}
  try {
    const buf = await buildAcademicBuffer(semesterId, className, scopedCollegeId);
    archive.append(buf, { name: `${prefix ? sanitizeZipEntryName(prefix) + '/' : ''}${sanitizeZipEntryName(className)}_学习成绩排名.xlsx` });
  } catch {}

  const attachDir = prefix ? `${sanitizeZipEntryName(prefix)}/佐证材料` : '佐证材料';
  appendAttachmentsToArchive(archive, attachRows, (row, fname) =>
    `${attachDir}/${sanitizeZipEntryName(`${row.student_id}_${row.student_name}`)}/${sanitizeZipEntryName(row.metric_name)}/${sanitizeZipEntryName(fname)}`
  );
}

// GET /api/export/college-package/:semesterId
async function exportCollegePackage(req, res) {
  try {
    const { semesterId } = req.params;
    const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
    const scope = resolveScopedCollegeId(req.user.role, req.query.college_id, caller?.college_id ?? req.user.college_id);
    if (!scope.ok || scope.collegeId == null) return res.status(403).json({ success: false, message: '无权访问该学院' });
    const colId = scope.collegeId;
    const [[college]] = await pool.query('SELECT name FROM colleges WHERE id=?', [colId]);
    const collegeName = college?.name || `学院${colId}`;

    const [classRows] = await pool.query(
      `SELECT DISTINCT class_name FROM users WHERE college_id=? AND class_name IS NOT NULL AND class_name!='' AND class_name NOT IN (SELECT name FROM colleges) ORDER BY class_name`,
      [colId]
    );
    const classes = classRows.map(r => r.class_name);

    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name, u.class_name, u.college_id
       FROM applications a
       JOIN users u ON a.user_id=u.id
       JOIN metrics m ON a.metric_id=m.id
       WHERE a.semester_id=? AND a.status='approved' AND u.college_id=?
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      [semesterId, colId]
    );

    const filename = encodeURIComponent(`${collegeName}_综测材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    const rootDir = `${collegeName}_综测材料包`;
    for (const className of classes) {
      const gradeMatch = className.match(/(\d{4})/);
      const grade = gradeMatch ? `${gradeMatch[1]}级` : '其他年级';
      const prefix = `${rootDir}/${grade}/${className}`;
      const classAttach = attachRows.filter(r => r.class_name === className
        && (colId == null ? r.college_id == null : String(r.college_id) === String(colId)));
      await appendClassBundle(archive, { semesterId, className, scopedCollegeId: colId, prefix, attachRows: classAttach });
    }

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/counselor-package/:semesterId
async function exportCounselorPackage(req, res) {
  try {
    const { semesterId } = req.params;
    const [ccRows] = await pool.query('SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [req.user.id]);
    if (!ccRows.length) return res.status(400).json({ success: false, message: '暂无管辖班级' });
    const scopePairs = ccRows.map(() => '(u.class_name=? AND ((u.college_id=? ) OR (u.college_id IS NULL AND ? IS NULL)))').join(' OR ');
    const scopeParams = ccRows.flatMap(r => [r.class_name, r.college_id, r.college_id]);

    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name, u.class_name, u.college_id
       FROM applications a
       JOIN users u ON a.user_id=u.id
       JOIN metrics m ON a.metric_id=m.id
       WHERE a.semester_id=? AND a.status='approved' AND (${scopePairs})
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      [semesterId, ...scopeParams]
    );

    const counselorName = req.user.name || `辅导员${req.user.id}`;
    const filename = encodeURIComponent(`${counselorName}_班级材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    for (const assignment of ccRows) {
      const className = assignment.class_name;
      const gradeMatch = className.match(/(\d{4})/);
      const grade = gradeMatch ? `${gradeMatch[1]}级` : '其他年级';
      const prefix = `${grade}/${className}`;
      const scopedCollegeId = assignment.college_id ?? req.user.college_id;
      const classAttach = attachRows.filter(r => r.class_name === className
        && (scopedCollegeId == null ? r.college_id == null : String(r.college_id) === String(scopedCollegeId)));
      await appendClassBundle(archive, { semesterId, className, scopedCollegeId, prefix, attachRows: classAttach });
    }

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/college-class-package/:semesterId?class_name=
async function exportCollegeClassPackage(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;
    if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });

    const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
    const colId = caller?.college_id ?? req.user.college_id;
    const [[check]] = await pool.query(
      'SELECT id FROM users WHERE class_name=? AND college_id=? LIMIT 1',
      [class_name, colId]
    );
    if (!check) return res.status(403).json({ success: false, message: '该班级不属于本学院' });

    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name
       FROM applications a
       JOIN users u ON a.user_id=u.id
       JOIN metrics m ON a.metric_id=m.id
       WHERE a.semester_id=? AND a.status='approved' AND u.class_name=? AND u.college_id=?
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      [semesterId, class_name, colId]
    );

    const filename = encodeURIComponent(`${class_name}_材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    await appendClassBundle(archive, { semesterId, className: class_name, scopedCollegeId: colId, prefix: '', attachRows });
    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/counselor-class-package/:semesterId?class_name=
async function exportCounselorClassPackage(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;
    if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
    const [[cc]] = await pool.query(
      `SELECT id, college_id FROM counselor_classes
       WHERE counselor_id=? AND class_name=? AND (college_id=? OR college_id IS NULL)`,
      [req.user.id, class_name, req.user.college_id]
    );
    if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });

    const scopedCollegeId = cc.college_id ?? req.user.college_id;
    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name
       FROM applications a
       JOIN users u ON a.user_id=u.id
       JOIN metrics m ON a.metric_id=m.id
       WHERE a.semester_id=? AND a.status='approved' AND u.class_name=?
         AND u.college_id ${scopedCollegeId == null ? 'IS NULL' : '= ?'}
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      scopedCollegeId == null ? [semesterId, class_name] : [semesterId, class_name, scopedCollegeId]
    );

    const filename = encodeURIComponent(`${class_name}_材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    await appendClassBundle(archive, { semesterId, className: class_name, scopedCollegeId, prefix: '', attachRows });
    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

async function sendRankingWorkbook(req, res, buildBufferFn, suffix) {
  try {
    const { semesterId } = req.params;
    const scope = await resolveRankingClassScope(req);
    if (!scope.ok) return res.status(scope.status).json({ success: false, message: scope.message });

    const scopedCollegeId = req.user.role === 'school_admin' ? null : req.user.college_id;
    const buf = await buildBufferFn(semesterId, scope.className, scopedCollegeId);
    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
    const fname = scope.className ? `${scope.className}${semName}${suffix}` : `${semName}${suffix}`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
    res.send(buf);
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/ranking/:semesterId?class_name=xxx
async function exportRanking(req, res) {
  return sendRankingWorkbook(req, res, buildRankingBuffer, '综合测评成绩排名.xlsx');
}

// GET /api/export/academic/:semesterId?class_name=xxx
async function exportAcademic(req, res) {
  return sendRankingWorkbook(req, res, buildAcademicBuffer, '学习成绩排名.xlsx');
}

module.exports = {
  exportMaterials,
  exportReport,
  exportCollegePackage,
  exportCounselorPackage,
  exportCounselorClassPackage,
  exportCollegeClassPackage,
  exportRanking,
  exportAcademic,
  sanitizeZipEntryName,
  resolveScopedCollegeId,
  buildRankingBuffer,
  buildAcademicBuffer,
};
