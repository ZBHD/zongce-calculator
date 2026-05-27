const ExcelJS = require('exceljs');

// GET /api/export/ranking?semester_id=1
async function ranking(req, res) {
  try {
    const { semester_id } = req.query;
    if (!semester_id) return res.status(400).json({ success: false, message: '缺少学期ID' });

    const [rows] = await req.db.query(
      `SELECT s.student_id, s.name,
              ss.academic_score, ss.moral_score, ss.physical_score, ss.total_score
       FROM score_summaries ss
       JOIN students s ON ss.user_id = s.id
       WHERE ss.semester_id = ?
       ORDER BY ss.total_score DESC`,
      [semester_id]
    );

    const [[semester]] = await req.db.query('SELECT name FROM semesters WHERE id = ?', [semester_id]);
    const semName = semester?.name || '未知学期';

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('综测排名');
    sheet.columns = [
      { header: '排名', key: 'rank', width: 8 },
      { header: '学号', key: 'student_id', width: 15 },
      { header: '姓名', key: 'name', width: 12 },
      { header: '学习成绩', key: 'academic', width: 12 },
      { header: '思想道德', key: 'moral', width: 12 },
      { header: '体美劳', key: 'physical', width: 12 },
      { header: '总分', key: 'total', width: 12 },
    ];

    rows.forEach((row, i) => {
      sheet.addRow({
        rank: i + 1,
        student_id: row.student_id,
        name: row.name,
        academic: Number(row.academic_score),
        moral: Number(row.moral_score),
        physical: Number(row.physical_score),
        total: Number(row.total_score),
      });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=ranking_${semName}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/academic?semester_id=1
async function academic(req, res) {
  try {
    const { semester_id } = req.query;
    if (!semester_id) return res.status(400).json({ success: false, message: '缺少学期ID' });

    // 获取课程平均分指标
    const [[avgMetric]] = await req.db.query(
      "SELECT id FROM metrics WHERE score_type = 'formula' LIMIT 1"
    );
    if (!avgMetric) return res.status(400).json({ success: false, message: '未配置课程平均分指标' });

    const [rows] = await req.db.query(
      `SELECT s.student_id, s.name, a.score_approved AS avg_score
       FROM applications a
       JOIN students s ON a.user_id = s.id
       WHERE a.metric_id = ? AND a.semester_id = ? AND a.status = 'approved'
       ORDER BY a.score_approved DESC`,
      [avgMetric.id, semester_id]
    );

    const [[semester]] = await req.db.query('SELECT name FROM semesters WHERE id = ?', [semester_id]);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('学习成绩排名');
    sheet.columns = [
      { header: '排名', key: 'rank', width: 8 },
      { header: '学号', key: 'student_id', width: 15 },
      { header: '姓名', key: 'name', width: 12 },
      { header: '课程平均分', key: 'avg', width: 12 },
    ];

    rows.forEach((row, i) => {
      sheet.addRow({ rank: i + 1, student_id: row.student_id, name: row.name, avg: Number(row.avg_score) });
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=academic_${semester?.name || ''}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { ranking, academic };
