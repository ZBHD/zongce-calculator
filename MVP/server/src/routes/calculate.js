const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/calculateController');

router.post('/', requireAuth, ctrl.calculate);
router.get('/from-db/:userId/:semesterId', requireAuth, ctrl.fromDb);

module.exports = router;
