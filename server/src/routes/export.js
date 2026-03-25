const express = require('express');
const router = express.Router();
const { exportMaterials, exportReport } = require('../controllers/exportController');
const { exportRanking, exportAcademic } = require('../controllers/exportRankingController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/materials/:semesterId', requireRole('admin'), exportMaterials);
router.get('/ranking/:semesterId', requireRole('admin'), exportRanking);
router.get('/academic/:semesterId', requireRole('admin'), exportAcademic);
router.get('/report/:userId/:semesterId', exportReport);

module.exports = router;
