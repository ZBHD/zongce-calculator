const path = require('path');
const fs = require('fs');
const archiver = require('archiver');
const pool = require('../config/db');

const UPLOADS_DIR = path.join(__dirname, '../../uploads');

// GET /api/export/materials/:semesterId
// 将该学期所有已审批通过申请的附件打包为 ZIP 下载
// ZIP 内目录结构：学号-姓名/项目名称/文件名
async function exportMaterials(req, res) {
  try {
    const { semesterId } = req.params;

    const [rows] = await pool.query(
      `SELECT a.attachment_urls, m.name AS metric_name, u.student_id, u.name AS student_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       WHERE a.semester_id = ? AND a.status = 'approved' AND a.attachment_urls IS NOT NULL AND a.attachment_urls != 'null' AND a.attachment_urls != '[]'`,
      [semesterId]
    );

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="materials_semester${semesterId}.zip"`);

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
        const filePath = path.join(UPLOADS_DIR, filename);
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

    // 权限：本人或 admin
    if (String(requesterId) !== String(userId) && requesterRole !== 'admin') {
      return res.status(403).json({ success: false, message: '权限不足' });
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
    const rankIndex = classRows.findIndex(r => String(r.id) === String(userId));
    const classRank = rankIndex >= 0 ? rankIndex + 1 : '-';
    const classTotal = classRows.length;

    // 生成 PDF
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const filename = encodeURIComponent(`${user.name}_${semName}_综测报告.pdf`);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}`);
    doc.pipe(res);

    // 注册中文字体（若无则用默认字体）
    // doc.registerFont('NotoSans', 'path/to/NotoSansSC.ttf');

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

module.exports = { exportMaterials, exportReport };
