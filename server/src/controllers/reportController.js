const pool = require('../config/db');
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const { studentRoleIn } = require('../constants/roles');
const { fetchClassCappedRankings } = require('../services/exportPackageService');

const FONT_PATH = path.resolve(__dirname, '../assets/fonts/simhei.ttf');
const FONT_EXISTS = fs.existsSync(FONT_PATH);

const CATEGORY_CAPS = {
  '学习成绩': 60,
  '思想道德素质': 25,
  '体美劳素质': 15
};

exports.generateReport = async (req, res) => {
  const { userId, semesterId } = req.params;

  try {
    // 1. 查询学生信息（业务上「学生」包含班委）
    const [[user]] = await pool.query(
      `SELECT u.id, u.name, u.student_id, u.class_name, u.college_id FROM users u WHERE u.id = ? AND ${studentRoleIn('u')}`,
      [userId]
    );
    if (!user) return res.status(404).json({ message: '学生不存在' });

    // Every manager is constrained to its current tenant and assignment.
    if (String(req.user.id) !== String(userId)) {
      if (req.user.role === 'class_committee') {
        if (req.user.class_name !== user.class_name
          || (req.user.college_id != null && req.user.college_id !== user.college_id)) {
          return res.status(403).json({ message: '只能查看本班学生的报告' });
        }
      } else if (req.user.role === 'counselor') {
        const [[mapping]] = await pool.query(
          `SELECT id FROM counselor_classes
           WHERE counselor_id=? AND class_name=? AND (college_id=? OR college_id IS NULL)`,
          [req.user.id, user.class_name, user.college_id]
        );
        if (!mapping) return res.status(403).json({ message: '只能查看管辖班级学生的报告' });
      } else if (req.user.role === 'college_admin') {
        if (req.user.college_id == null || req.user.college_id !== user.college_id) {
          return res.status(403).json({ message: '只能查看本学院学生的报告' });
        }
      } else if (req.user.role !== 'school_admin') {
        return res.status(403).json({ message: '权限不足' });
      }
    }

    // 2. 查询学期信息
    const [[semester]] = await pool.query(
      'SELECT id, name FROM semesters WHERE id = ?',
      [semesterId]
    );
    if (!semester) return res.status(404).json({ message: '学期不存在' });

    // 3. 查询该学生已通过申请（含一级分类信息）
    const [applications] = await pool.query(
      `SELECT a.id, COALESCE(a.score_approved, a.score_claimed) AS score_approved, m.name AS metric_name,
              mc2.name AS category_name, mc1.name AS cat1_name
       FROM applications a
       JOIN metrics m ON m.id = a.metric_id
       JOIN metric_categories mc2 ON mc2.id = m.category_id
       JOIN metric_categories mc1 ON mc1.id = mc2.parent_id
       WHERE a.user_id = ? AND a.semester_id = ? AND a.status = 'approved'
       ORDER BY mc1.id, mc2.id, a.id`,
      [userId, semesterId]
    );

    // 4. 按一级分类汇总得分（含上限）
    const categoryTotals = {};
    for (const app of applications) {
      const key = app.cat1_name;
      if (!categoryTotals[key]) categoryTotals[key] = 0;
      categoryTotals[key] += parseFloat(app.score_approved) || 0;
    }
    const scores = {};
    for (const [cat, cap] of Object.entries(CATEGORY_CAPS)) {
      scores[cat] = Math.min(categoryTotals[cat] || 0, cap);
    }
    const totalScore = Math.round(Object.values(scores).reduce((s, v) => s + v, 0) * 100) / 100;

    // 5. 查询班级排名（按同班级学生/班委分类封顶后总分排序）
    const classRows = await fetchClassCappedRankings(semesterId, user.class_name, user.college_id);
    const studentRow = classRows.find(r => String(r.user_id) === String(userId));
    const classTotal = classRows.length;
    const myRank = studentRow ? studentRow._rank : '-';

    // 6. 生成 PDF
    const doc = new PDFDocument({ size: 'A4', margin: 50 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(user.name + '综测报告.pdf')}`
    );
    doc.pipe(res);

    if (FONT_EXISTS) {
      doc.registerFont('msyh', FONT_PATH);
      doc.font('msyh');
    }

    // 标题
    const title = `${semester.name} ${user.name} 综合测评报告`;
    doc.fontSize(18).text(title, { align: 'center' });
    doc.moveDown(0.5);

    // 基本信息
    doc.fontSize(11)
      .text(`姓名：${user.name}    学号：${user.student_id}    班级：${user.class_name}`);
    doc.moveDown(1);

    // 得分表
    doc.fontSize(13).text('得分汇总', { underline: true });
    doc.moveDown(0.3);
    doc.fontSize(11)
      .text(`学习成绩：${scores['学习成绩'].toFixed(2)} / 60`)
      .text(`思想道德素质：${scores['思想道德素质'].toFixed(2)} / 25`)
      .text(`体美劳素质：${scores['体美劳素质'].toFixed(2)} / 15`)
      .text(`总分：${totalScore.toFixed(2)} / 100`);
    doc.moveDown(1);

    // 班级排名
    doc.fontSize(13).text('班级排名', { underline: true });
    doc.moveDown(0.3);
    doc.fontSize(11).text(`第 ${myRank} 名（共 ${classTotal} 人）`);
    doc.moveDown(1);

    // 参与项目清单
    doc.fontSize(13).text('参与项目清单', { underline: true });
    doc.moveDown(0.3);
    if (applications.length === 0) {
      doc.fontSize(11).text('暂无已通过项目');
    } else {
      doc.fontSize(11);
      applications.forEach((app, idx) => {
        doc.text(`${idx + 1}. [${app.category_name}] ${app.metric_name}  得分：${parseFloat(app.score_approved).toFixed(2)}`);
      });
    }
    doc.moveDown(1);

    // 生成日期
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    doc.fontSize(10).fillColor('#888888').text(`生成日期：${dateStr}`, { align: 'right' });

    doc.end();
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.status(500).json({ message: 'PDF生成失败' });
    }
  }
};
