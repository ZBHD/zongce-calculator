const express = require('express');
const router = express.Router();
const c = require('../controllers/appealsController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { scoreMutationLimiter } = require('../middleware/scoreMutationLimit');

router.use(requireAuth);
router.get('/', c.list);
router.post('/', c.create);
// 申诉是对驳回的复核，同样属于班级/学院层面，校级不参与
// 申诉复核同样由班委处理（与审批同一条职责链）
router.put('/:id/handle', scoreMutationLimiter, requireRole('class_committee'), c.handle);

module.exports = router;
