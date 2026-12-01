const express = require('express');
const router = express.Router();
const { exportMaterials, exportReport, exportCollegePackage, exportCounselorPackage, exportCounselorClassPackage, exportCollegeClassPackage, exportRanking, exportAcademic } = require('../controllers/exportController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { exportLimiter } = require('../middleware/exportLimit');

router.use(requireAuth);

// 佐证材料类导出都是打包 ZIP（一个班动辄几十 MB），是唯一会长时间占用出口带宽的
// 操作，必须限流 —— 否则几个人同时导出就会把带宽吃满，其他人的页面加载、附件预览
// 和普通提交都会跟着卡，而且从 CPU／内存／DB 指标上完全看不出原因。
// 排名与学习成绩导出是几十 KB 的 xlsx，正常使用不该被限，故不加。
router.get('/materials/:semesterId', exportLimiter, requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), exportMaterials);
router.get('/ranking/:semesterId', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), exportRanking);
router.get('/academic/:semesterId', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), exportAcademic);
router.get('/report/:userId/:semesterId', exportLimiter, exportReport);
router.get('/college-package/:semesterId', exportLimiter, requireRole('college_admin', 'school_admin'), exportCollegePackage);
router.get('/counselor-package/:semesterId', exportLimiter, requireRole('counselor'), exportCounselorPackage);
router.get('/counselor-class-package/:semesterId', exportLimiter, requireRole('counselor'), exportCounselorClassPackage);
router.get('/college-class-package/:semesterId', exportLimiter, requireRole('college_admin'), exportCollegeClassPackage);

module.exports = router;
