const ExcelJS = require('exceljs');
const pool = require('../config/db');

// GET /api/export/ranking/:semesterId
async function exportRanking(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;

    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id = ?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
    const classLabel = class_name || '全部班级';

    let sql = `SELECT u.id AS user_id, u.student_id, u.name AS student_name, u.class_name,
        mc1.name AS cat1_name, SUM(COALESCE(a.score_approved, a.score_claimed)) AS cat_score
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.semester_id = ? AND a.status = 'approved'`;
    const params = [semesterId];
    if (class_name) { sql += ' AND u.class_name = ?'; params.push(class_name); }
    sql += ' GROUP BY u.id, mc1.name';
    const [scoreRows] = await pool.query(sql, params);

    const studentMap = {};
    for (const row of scoreRows) {
      if (!studentMap[row.user_id]) {
        studentMap[row.user_id] = { student_id: row.student_id, name: row.student_name, class_name: row.class_name || '', academic: 0, moral: 0, physical: 0 };
      }
      const s = parseFloat(row.cat_score) || 0;
      if (row.cat1_name === '学习成绩') studentMap[row.user_id].academic = Math.min(s, 60);
      else if (row.cat1_name === '思想道德素质') studentMap[row.user_id].moral = Math.min(s, 25);
      else if (row.cat1_name === '体美劳素质') studentMap[row.user_id].physical = Math.min(s, 15);
    }

    // 先按总分降序计算名次，再按学号升序排列
    const sorted = Object.values(studentMap).map(s => ({
      ...s,
      total: Math.round((s.academic + s.moral + s.physical) * 100) / 100,
    })).sort((a, b) => b.total - a.total);
    sorted.forEach((s, i) => { s.rank = i + 1; });
    const students = sorted.slice().sort((a, b) => a.student_id.localeCompare(b.student_id));

    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet('综合成绩');

    // 第1行：标题，合并 A1:M1
    ws.mergeCells('A1:M1');
    const t = ws.getCell('A1');
    t.value = `${semName}\n${classLabel}综合测评排名`;
    t.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    t.font = { bold: true, size: 13 };
    ws.getRow(1).height = 40;

    // 第2行：大类表头，学习成绩合并D2:E2，思想道德合并F2:G2，体美劳合并H2:I2
    ws.getCell('A2').value = '序号';
    ws.getCell('B2').value = '学号';
    ws.getCell('C2').value = '姓名';
    ws.mergeCells('D2:E2'); ws.getCell('D2').value = '学习成绩(60)';
    ws.mergeCells('F2:G2'); ws.getCell('F2').value = '思想道德素质(25)';
    ws.mergeCells('H2:I2'); ws.getCell('H2').value = '体美劳素质(15)';
    ws.getCell('J2').value = '总分';
    ws.getCell('K2').value = '排名';
    ws.getRow(2).font = { bold: true };
    ws.getRow(2).eachCell(cell => { cell.alignment = { horizontal: 'center', vertical: 'middle' }; });

    // 第3行：子列表头
    ws.getCell('D3').value = '总分'; ws.getCell('E3').value = '排名';
    ws.getCell('F3').value = '总分'; ws.getCell('G3').value = '排名';
    ws.getCell('H3').value = '总分'; ws.getCell('I3').value = '排名';
    ws.getRow(3).font = { bold: true };
    ws.getRow(3).eachCell(cell => { cell.alignment = { horizontal: 'center' }; });

    // 第4行起数据（按学号升序，排名按总分降序名次）
    students.forEach((s, i) => {
      const row = ws.addRow([i + 1, s.student_id, s.name, s.academic, s.rank, s.moral, s.rank, s.physical, s.rank, s.total, s.rank]);
      row.eachCell(cell => { cell.alignment = { horizontal: 'center' }; });
    });

    // N4 说明
    ws.getCell(`N4`).value = '排名：按总分降序排列，分数相同时学号靠前者排名优先';

    [6,14,10,14,8,16,8,14,8,10,8].forEach((w,i) => { ws.getColumn(i+1).width = w; });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const rankingFilename = encodeURIComponent(`${class_name || '全部班级'}综合测评排名.xlsx`);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${rankingFilename}`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/export/academic/:semesterId
async function exportAcademic(req, res) {
  try {
    const { semesterId } = req.params;
    const { class_name } = req.query;

    const [semRows] = await pool.query('SELECT name FROM semesters WHERE id = ?', [semesterId]);
    const semName = semRows.length ? semRows[0].name : `学期${semesterId}`;
    const classLabel = class_name || '全部班级';

    let sql = `SELECT u.student_id, u.name AS student_name, u.class_name,
        SUM(COALESCE(a.score_approved, a.score_claimed)) AS academic_total
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       JOIN metric_categories mc2 ON m.category_id = mc2.id
       JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
       WHERE a.semester_id = ? AND a.status = 'approved' AND mc1.name = '学习成绩'`;
    const params = [semesterId];
    if (class_name) { sql += ' AND u.class_name = ?'; params.push(class_name); }
    sql += ' GROUP BY u.id ORDER BY u.student_id ASC';

    const [rows] = await pool.query(sql, params);

    // 计算按总计降序的排名
    const ranked = rows.slice().sort((a, b) => (parseFloat(b.academic_total) || 0) - (parseFloat(a.academic_total) || 0));
    const rankMap = {};
    ranked.forEach((s, i) => { rankMap[s.student_id] = i + 1; });

    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet('学业成绩');

    ws.mergeCells('A1:E1');
    const titleCell = ws.getCell('A1');
    titleCell.value = `${semName}\n${classLabel}学习成绩排名`;
    titleCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    titleCell.font = { bold: true, size: 13 };
    ws.getRow(1).height = 36;

    ws.getRow(2).values = ['序号', '学号', '姓名', '总计', '排名'];
    ws.getRow(2).font = { bold: true };
    ws.getRow(2).eachCell(cell => { cell.alignment = { horizontal: 'center' }; });

    rows.forEach((s, i) => {
      const row = ws.addRow([i + 1, s.student_id, s.student_name, parseFloat(s.academic_total) || 0, rankMap[s.student_id]]);
      row.eachCell(cell => { cell.alignment = { horizontal: 'center' }; });
    });

    [6, 14, 10, 10, 8].forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const academicFilename = encodeURIComponent(`${class_name || '全部班级'}学习成绩排名.xlsx`);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${academicFilename}`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { exportRanking, exportAcademic };
