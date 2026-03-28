const express = require('express');
const router = express.Router();
const { exportMaterials, exportReport, exportCollegePackage, exportCounselorPackage, exportCounselorClassPackage, exportCollegeClassPackage } = require('../controllers/exportController');
const { exportRanking, exportAcademic } = require('../controllers/exportRankingController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/materials/:semesterId', requireRole('school_admin', 'college_admin', 'counselor'), exportMaterials);
router.get('/ranking/:semesterId', requireRole('school_admin', 'college_admin', 'counselor'), exportRanking);
router.get('/academic/:semesterId', requireRole('school_admin', 'college_admin', 'counselor'), exportAcademic);
router.get('/report/:userId/:semesterId', exportReport);
router.get('/college-package/:semesterId', requireRole('college_admin', 'school_admin'), exportCollegePackage);
router.get('/counselor-package/:semesterId', requireRole('counselor'), exportCounselorPackage);
router.get('/counselor-class-package/:semesterId', requireRole('counselor'), exportCounselorClassPackage);
router.get('/college-class-package/:semesterId', requireRole('college_admin'), exportCollegeClassPackage);

module.exports = router;
