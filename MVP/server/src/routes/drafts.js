const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/draftsController');

router.get('/', requireAuth, ctrl.get);
router.post('/', requireAuth, ctrl.save);

module.exports = router;
