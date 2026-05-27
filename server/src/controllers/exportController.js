const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const pool = require('../config/db');

const UPLOADS_DIR = path.join(__dirname, '../../uploads');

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

// GET /api/export/materials/:semesterId
// 将该学期所有已审批通过申请的附件打包为 ZIP 下载
// ZIP 内目录结构：学号-姓名/项目名称/文件名
async function exportMaterials(req, res) {
  try {
    const { semesterId } = req.params;
    const role = req.user.role;

    let query = `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       WHERE a.semester_id = ? AND a.status = 'approved' AND a.attachment_urls IS NOT NULL AND a.attachment_urls != 'null' AND a.attachment_urls != '[]'`;
    const params = [semesterId];

    if (role === 'class_committee') {
      query += ' AND u.class_name = ?';
      params.push(req.user.class_name);
    } else if (role === 'counselor') {
      const [ccRows] = await pool.query('SELECT class_name FROM counselor_classes WHERE counselor_id=?', [req.user.id]);
      const classNames = ccRows.map(r => r.class_name);
      if (classNames.length === 0) return res.status(403).json({ success: false, message: '无管辖班级' });
      query += ` AND u.class_name IN (${classNames.map(() => '?').join(',')})`;
      params.push(...classNames);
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

    for (const row of rows) {
      let urls;
      try {
        urls = Array.isArray(row.attachment_urls)
          ? row.attachment_urls
          : JSON.parse(row.attachment_urls);
      } catch { continue; }
      if (!Array.isArray(urls) || urls.length === 0) continue;

      // 目录名：学号-姓名/项目名称
      const folderName = `${row.student_id}-${row.student_name}/${row.metric_name}`;

      for (const url of urls) {
        // url 格式：/uploads/filename.ext
        const filename = path.basename(url);
        const filePath = path.resolve(UPLOADS_DIR, filename);
        // 防路径穿越：确保文件在 UPLOADS_DIR 内
        if (!filePath.startsWith(path.resolve(UPLOADS_DIR) + path.sep) && filePath !== path.resolve(UPLOADS_DIR)) continue;
        if (!fs.existsSync(filePath)) continue;
        archive.file(filePath, { name: `${folderName}/${filename}` });
      }
    }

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

    // 权限：本人或管理员角色，且管理员只能访问其管辖范围内的学生
    if (String(requesterId) !== String(userId)) {
      if (!['school_admin', 'college_admin', 'counselor', 'class_committee'].includes(requesterRole)) {
        return res.status(403).json({ success: false, message: '权限不足' });
      }
      // 查目标学生班级
      const [[targetUser]] = await pool.query('SELECT class_name, college_id FROM users WHERE id=?', [userId]);
      if (!targetUser) return res.status(404).json({ success: false, message: '用户不存在' });
      if (requesterRole === 'class_committee') {
        if (targetUser.class_name !== req.user.class_name) {
          return res.status(403).json({ success: false, message: '只能查看本班学生的报告' });
        }
      } else if (requesterRole === 'counselor') {
        const [[cc]] = await pool.query(
          'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
          [req.user.id, targetUser.class_name]
        );
        if (!cc) return res.status(403).json({ success: false, message: '只能查看管辖班级学生的报告' });
      } else if (requesterRole === 'college_admin') {
        const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
        if (targetUser.college_id !== caller.college_id) {
          return res.status(403).json({ success: false, message: '只能查看本学院学生的报告' });
        }
      }
    }

    // 查学生基本信息
    const [userRows] = await pool.query(
      'SELECT student_id, name, class_name FROM users WHERE id = ?', [userId]
    );
    if (!userRows.length) return res.status(404).json({ success: false, message: '用户不存在' });
    const user = userRows[0];

    // 查学期名
    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id = ?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;

    // 查已通过申请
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

    // 汇总各维度分数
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

    // 查班级排名
    const [classRows] = await pool.query(
      `SELECT u.id,
              SUM(CASE WHEN mc1.name='学习成绩' THEN LEAST(COALESCE(a.score_approved,a.score_claimed),60) ELSE 0 END) +
              SUM(CASE WHEN mc1.name='思想道德素质' THEN LEAST(COALESCE(a.score_approved,a.score_claimed),25) ELSE 0 END) +
              SUM(CASE WHEN mc1.name='体美劳素质' THEN LEAST(COALESCE(a.score_approved,a.score_claimed),15) ELSE 0 END) AS total
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.semester_id = ? AND a.status = 'approved' AND u.class_name = ?
       GROUP BY u.id
       ORDER BY total DESC`,
      [semesterId, user.class_name]
    );
    // 标准竞赛排名：同分同名次
    assignRank(classRows, 'total');
    const studentRow = classRows.find(r => String(r.id) === String(userId));
    const classRank = studentRow ? studentRow._rank : '-';
    const classTotal = classRows.length;

    // 生成 PDF
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const filename = encodeURIComponent(`${user.name}_${semName}_综测报告.pdf`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
    doc.pipe(res);

    // 注册中文字体
    const fontPath = require('path').join(__dirname, '../assets/fonts/simhei.ttf');
    const fs = require('fs');
    if (fs.existsSync(fontPath)) {
      doc.registerFont('SimHei', fontPath);
      doc.font('SimHei');
    }

    doc.fontSize(18).text(`综合测评报告`, { align: 'center' });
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

// 通用：生成某班综测排名xlsx buffer
async function buildRankingBuffer(semesterId, className) {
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
     WHERE a.semester_id=? AND a.status='approved' AND u.class_name=?
     GROUP BY u.id, mc1.name`;
  const [scoreRows] = await pool.query(sql, [semesterId, className]);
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
  const acadSorted = [...sorted].sort((a,b) => b.academic - a.academic);
  assignRank(acadSorted, 'academic');
  acadSorted.forEach(s => { const t = sorted.find(x=>x.user_id===s.user_id); if(t) t.academicRank = s._rank; });
  const moralSorted = [...sorted].sort((a,b) => b.moral - a.moral);
  assignRank(moralSorted, 'moral');
  moralSorted.forEach(s => { const t = sorted.find(x=>x.user_id===s.user_id); if(t) t.moralRank = s._rank; });
  const physSorted = [...sorted].sort((a,b) => b.physical - a.physical);
  assignRank(physSorted, 'physical');
  physSorted.forEach(s => { const t = sorted.find(x=>x.user_id===s.user_id); if(t) t.physicalRank = s._rank; });
  const students = sorted.slice().sort((a, b) => a.student_id.localeCompare(b.student_id));

  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('综合成绩');

  const border = {
    top: {style:'thin'}, left: {style:'thin'},
    bottom: {style:'thin'}, right: {style:'thin'}
  };
  const centerAlign = { horizontal: 'center', vertical: 'middle', wrapText: true };

  // 行1：标题，合并 A1:K1
  ws.mergeCells('A1:K1');
  const t = ws.getCell('A1');
  t.value = `${semName}\n${className}综合测评排名`;
  t.font = { bold: true, size: 13 };
  t.alignment = centerAlign;
  t.border = border;
  ws.getRow(1).height = 40;

  // 行2+3 表头合并
  ws.mergeCells('A2:A3'); ws.mergeCells('B2:B3'); ws.mergeCells('C2:C3');
  ws.mergeCells('D2:E2'); ws.mergeCells('F2:G2'); ws.mergeCells('H2:I2');
  ws.mergeCells('J2:J3'); ws.mergeCells('K2:K3');

  const headers2 = [
    {col:'A', val:'序号'}, {col:'B', val:'学号'}, {col:'C', val:'姓名'},
    {col:'D', val:'学习成绩'}, {col:'F', val:'思想道德素质'}, {col:'H', val:'体美劳素质'},
    {col:'J', val:'总分'}, {col:'K', val:'排名'}
  ];
  headers2.forEach(({col, val}) => {
    const c = ws.getCell(`${col}2`);
    c.value = val; c.font = {bold:true}; c.alignment = centerAlign; c.border = border;
  });
  ws.getRow(2).height = 20;

  const headers3 = [
    {col:'D', val:'总分'}, {col:'E', val:'排名'},
    {col:'F', val:'总分'}, {col:'G', val:'排名'},
    {col:'H', val:'总分'}, {col:'I', val:'排名'}
  ];
  headers3.forEach(({col, val}) => {
    const c = ws.getCell(`${col}3`);
    c.value = val; c.font = {bold:true}; c.alignment = centerAlign; c.border = border;
  });
  // 行3合并单元格的边框补充
  ['A3','B3','C3','J3','K3'].forEach(addr => {
    ws.getCell(addr).border = border;
  });
  ws.getRow(3).height = 18;

  // 数据行
  students.forEach((s, i) => {
    const row = ws.addRow([i+1, s.student_id, s.name, s.academic, s.academicRank, s.moral, s.moralRank, s.physical, s.physicalRank, s.total, s.rank]);
    row.eachCell(cell => { cell.alignment = centerAlign; cell.border = border; });
  });

  // 列宽
  ws.columns = [
    {width:6},{width:16},{width:10},{width:8},{width:6},{width:10},{width:6},{width:8},{width:6},{width:8},{width:6}
  ];
  return workbook.xlsx.writeBuffer();
}

// 通用：生成某班学习成绩排名xlsx buffer
async function buildAcademicBuffer(semesterId, className) {
  const ExcelJS = require('exceljs');
  const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
  const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
  const [rows] = await pool.query(
    `SELECT u.student_id, u.name AS student_name, SUM(COALESCE(a.score_approved, a.score_claimed)) AS academic_total
     FROM applications a JOIN users u ON a.user_id=u.id JOIN metrics m ON a.metric_id=m.id
     JOIN metric_categories mc2 ON m.category_id=mc2.id JOIN metric_categories mc1 ON mc2.parent_id=mc1.id
     WHERE a.semester_id=? AND a.status='approved' AND mc1.name='学习成绩' AND u.class_name=?
     GROUP BY u.id ORDER BY u.student_id`, [semesterId, className]);
  const allSorted = [...rows].sort((a,b)=>(parseFloat(b.academic_total)||0)-(parseFloat(a.academic_total)||0));
  assignRank(allSorted, 'academic_total');
  const rankMap = {}; allSorted.forEach(s=>{ rankMap[s.student_id]=s._rank; });
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('学业成绩');
  const border = { top:{style:'thin'}, left:{style:'thin'}, bottom:{style:'thin'}, right:{style:'thin'} };
  const centerAlign = { horizontal:'center', vertical:'middle', wrapText:true };
  ws.mergeCells('A1:E1');
  const t = ws.getCell('A1');
  t.value = `${semName}\n${className}学习成绩排名`;
  t.font = { bold: true, size: 13 };
  t.alignment = centerAlign;
  t.border = border;
  ws.getRow(1).height = 40;
  ['A2','B2','C2','D2','E2'].forEach((addr, i) => {
    const c = ws.getCell(addr);
    c.value = ['序号','学号','姓名','总计','排名'][i];
    c.font = {bold:true}; c.alignment = centerAlign; c.border = border;
  });
  ws.getRow(2).height = 20;
  rows.forEach((s,i)=>{
    const row = ws.addRow([i+1, s.student_id, s.student_name, parseFloat(s.academic_total)||0, rankMap[s.student_id]]);
    row.eachCell(cell => { cell.alignment = centerAlign; cell.border = border; });
  });
  ws.columns = [{width:6},{width:16},{width:10},{width:10},{width:6}];
  return workbook.xlsx.writeBuffer();
}

// GET /api/export/college-package/:semesterId
// 院学工办：将本学院所有班级材料打包，结构：学院名/年级/班级/（综测排名.xlsx + 学习成绩.xlsx + 佐证材料/）
async function exportCollegePackage(req, res) {
  try {
    const { semesterId } = req.params;
    // 从DB重查学院信息（防旧token）；school_admin 可通过 ?college_id= 指定学院
    const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
    const colId = req.query.college_id ? parseInt(req.query.college_id) : (caller?.college_id ?? req.user.college_id);
    const [[college]] = await pool.query('SELECT name FROM colleges WHERE id=?', [colId]);
    const collegeName = college?.name || `学院${colId}`;

    // 获取本学院所有班级
    const [classRows] = await pool.query(
      `SELECT DISTINCT class_name FROM users WHERE college_id=? AND class_name IS NOT NULL AND class_name!='' AND class_name NOT IN (SELECT name FROM colleges) ORDER BY class_name`,
      [colId]
    );
    const classes = classRows.map(r => r.class_name);

    // 获取本学院所有附件
    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name, u.class_name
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

      // 综测排名xlsx
      try {
        const buf = await buildRankingBuffer(semesterId, className);
        archive.append(buf, { name: `${prefix}/${className}_综测排名.xlsx` });
      } catch {}

      // 学习成绩xlsx
      try {
        const buf = await buildAcademicBuffer(semesterId, className);
        archive.append(buf, { name: `${prefix}/${className}_学习成绩排名.xlsx` });
      } catch {}

      // 佐证材料
      const classAttach = attachRows.filter(r => r.class_name === className);
      for (const row of classAttach) {
        let urls;
        try { urls = Array.isArray(row.attachment_urls) ? row.attachment_urls : JSON.parse(row.attachment_urls); } catch { continue; }
        if (!Array.isArray(urls) || !urls.length) continue;
        for (const url of urls) {
          const fname = path.basename(url);
          const fpath = path.resolve(UPLOADS_DIR, fname);
          if (!fpath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) continue;
          if (!fs.existsSync(fpath)) continue;
          archive.file(fpath, { name: `${prefix}/佐证材料/${row.student_id}-${row.student_name}/${row.metric_name}/${fname}` });
        }
      }
    }

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/counselor-package/:semesterId
// 辅导员：将自己管辖所有班级材料打包，结构：班级/（综测排名.xlsx + 学习成绩.xlsx + 佐证材料/）
async function exportCounselorPackage(req, res) {
  try {
    const { semesterId } = req.params;
    const [ccRows] = await pool.query('SELECT class_name FROM counselor_classes WHERE counselor_id=?', [req.user.id]);
    const classes = ccRows.map(r => r.class_name);
    if (!classes.length) return res.status(400).json({ success: false, message: '暂无管辖班级' });

    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name, u.class_name
       FROM applications a
       JOIN users u ON a.user_id=u.id
       JOIN metrics m ON a.metric_id=m.id
       WHERE a.semester_id=? AND a.status='approved' AND u.class_name IN (${classes.map(()=>'?').join(',')})
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      [semesterId, ...classes]
    );

    const counselorName = req.user.name || `辅导员${req.user.id}`;
    const filename = encodeURIComponent(`${counselorName}_班级材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    for (const className of classes) {
      const gradeMatch = className.match(/(\d{4})/);
      const grade = gradeMatch ? `${gradeMatch[1]}级` : '其他年级';
      const prefix = `${grade}/${className}`;
      try {
        const buf = await buildRankingBuffer(semesterId, className);
        archive.append(buf, { name: `${prefix}/${className}_综测排名.xlsx` });
      } catch {}
      try {
        const buf = await buildAcademicBuffer(semesterId, className);
        archive.append(buf, { name: `${prefix}/${className}_学习成绩排名.xlsx` });
      } catch {}
      const classAttach = attachRows.filter(r => r.class_name === className);
      for (const row of classAttach) {
        let urls;
        try { urls = Array.isArray(row.attachment_urls) ? row.attachment_urls : JSON.parse(row.attachment_urls); } catch { continue; }
        if (!Array.isArray(urls) || !urls.length) continue;
        for (const url of urls) {
          const fname = path.basename(url);
          const fpath = path.resolve(UPLOADS_DIR, fname);
          if (!fpath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) continue;
          if (!fs.existsSync(fpath)) continue;
          archive.file(fpath, { name: `${prefix}/佐证材料/${row.student_id}-${row.student_name}/${row.metric_name}/${fname}` });
        }
      }
    }

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/college-class-package/:semesterId?class_name=
// 院学工办：下载单个班级材料包（验证班级归属本学院）
async function exportCollegeClassPackage(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;
    if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });

    // 验证班级属于该学院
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
       WHERE a.semester_id=? AND a.status='approved' AND u.class_name=?
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      [semesterId, class_name]
    );

    const filename = encodeURIComponent(`${class_name}_材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    try {
      const buf = await buildRankingBuffer(semesterId, class_name);
      archive.append(buf, { name: `${class_name}_综测排名.xlsx` });
    } catch {}
    try {
      const buf = await buildAcademicBuffer(semesterId, class_name);
      archive.append(buf, { name: `${class_name}_学习成绩排名.xlsx` });
    } catch {}
    for (const row of attachRows) {
      let urls;
      try { urls = Array.isArray(row.attachment_urls) ? row.attachment_urls : JSON.parse(row.attachment_urls); } catch { continue; }
      if (!Array.isArray(urls) || !urls.length) continue;
      for (const url of urls) {
        const fname = path.basename(url);
        const fpath = path.resolve(UPLOADS_DIR, fname);
        if (!fpath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) continue;
        if (!fs.existsSync(fpath)) continue;
        archive.file(fpath, { name: `佐证材料/${row.student_id}-${row.student_name}/${row.metric_name}/${fname}` });
      }
    }

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/counselor-class-package/:semesterId?class_name=
// 辅导员：下载单个班级材料包
async function exportCounselorClassPackage(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;
    if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
    // 验证该班在辅导员管辖范围内
    const [[cc]] = await pool.query(
      'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
      [req.user.id, class_name]
    );
    if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });

    const [attachRows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name
       FROM applications a
       JOIN users u ON a.user_id=u.id
       JOIN metrics m ON a.metric_id=m.id
       WHERE a.semester_id=? AND a.status='approved' AND u.class_name=?
         AND a.attachment_urls IS NOT NULL AND a.attachment_urls!='null' AND a.attachment_urls!='[]'`,
      [semesterId, class_name]
    );

    const filename = encodeURIComponent(`${class_name}_材料包.zip`);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);

    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    try {
      const buf = await buildRankingBuffer(semesterId, class_name);
      archive.append(buf, { name: `${class_name}_综测排名.xlsx` });
    } catch {}
    try {
      const buf = await buildAcademicBuffer(semesterId, class_name);
      archive.append(buf, { name: `${class_name}_学习成绩排名.xlsx` });
    } catch {}
    for (const row of attachRows) {
      let urls;
      try { urls = Array.isArray(row.attachment_urls) ? row.attachment_urls : JSON.parse(row.attachment_urls); } catch { continue; }
      if (!Array.isArray(urls) || !urls.length) continue;
      for (const url of urls) {
        const fname = path.basename(url);
        const fpath = path.resolve(UPLOADS_DIR, fname);
        if (!fpath.startsWith(path.resolve(UPLOADS_DIR) + path.sep)) continue;
        if (!fs.existsSync(fpath)) continue;
        archive.file(fpath, { name: `佐证材料/${row.student_id}-${row.student_name}/${row.metric_name}/${fname}` });
      }
    }

    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/ranking/:semesterId?class_name=xxx
async function exportRanking(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;
    const role = req.user.role;

    let className = '';
    if (role === 'class_committee') {
      className = req.user.class_name;
    } else if (role === 'counselor') {
      if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
      // 验证班级在辅导员管辖范围内
      const [[cc]] = await pool.query(
        'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
        [req.user.id, class_name]
      );
      if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });
      className = class_name;
    } else if (role === 'college_admin') {
      if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
      // 验证班级属于本学院
      const [[check]] = await pool.query(
        'SELECT id FROM users WHERE class_name=? AND college_id=(SELECT college_id FROM users WHERE id=?) LIMIT 1',
        [class_name, req.user.id]
      );
      if (!check) return res.status(403).json({ success: false, message: '该班级不属于本学院' });
      className = class_name;
    } else {
      className = class_name || '';
    }

    const buf = await buildRankingBuffer(semesterId, className);
    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
    const fname = className ? `${className}${semName}综合测评成绩排名.xlsx` : `${semName}综合测评成绩排名.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
    res.send(buf);
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/academic/:semesterId?class_name=xxx
async function exportAcademic(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;
    const role = req.user.role;

    let className = '';
    if (role === 'class_committee') {
      className = req.user.class_name;
    } else if (role === 'counselor') {
      if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
      const [[cc]] = await pool.query(
        'SELECT id FROM counselor_classes WHERE counselor_id=? AND class_name=?',
        [req.user.id, class_name]
      );
      if (!cc) return res.status(403).json({ success: false, message: '该班级不在你的管辖范围内' });
      className = class_name;
    } else if (role === 'college_admin') {
      if (!class_name) return res.status(400).json({ success: false, message: '缺少 class_name 参数' });
      const [[check]] = await pool.query(
        'SELECT id FROM users WHERE class_name=? AND college_id=(SELECT college_id FROM users WHERE id=?) LIMIT 1',
        [class_name, req.user.id]
      );
      if (!check) return res.status(403).json({ success: false, message: '该班级不属于本学院' });
      className = class_name;
    } else {
      className = class_name || '';
    }

    const buf = await buildAcademicBuffer(semesterId, className);
    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id=?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
    const fname = className ? `${className}${semName}学习成绩排名.xlsx` : `${semName}学习成绩排名.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`);
    res.send(buf);
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { exportMaterials, exportReport, exportCollegePackage, exportCounselorPackage, exportCounselorClassPackage, exportCollegeClassPackage, exportRanking, exportAcademic };

