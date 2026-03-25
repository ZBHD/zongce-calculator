const express = require('express');
const router = express.Router();
const { getDraft, saveDraft, deleteDraft } = require('../controllers/draftsController');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);
router.get('/:userId/:semesterId', getDraft);
router.put('/:userId/:semesterId', saveDraft);
router.delete('/:userId/:semesterId', deleteDraft);

module.exports = router;
