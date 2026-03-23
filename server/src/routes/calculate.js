const express = require('express');
const router = express.Router();
const { calculate, calculateFromDB } = require('../controllers/calculateController');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);
router.post('/', calculate);
router.get('/from-db/:userId/:semesterId', calculateFromDB);

module.exports = router;
