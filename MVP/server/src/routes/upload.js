const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const ctrl = require('../controllers/uploadController');

router.post('/', requireAuth, upload.single('file'), ctrl.uploadFile);

module.exports = router;
