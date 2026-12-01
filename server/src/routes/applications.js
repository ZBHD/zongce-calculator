const express = require('express');
const router = express.Router();
const c = require('../controllers/applicationsController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { scoreMutationLimiter } = require('../middleware/scoreMutationLimit');

router.use(requireAuth);
router.get('/', c.list);
router.get('/:id/logs', c.getLogs);
router.get('/:id', c.get);
router.post('/', c.create);
// 审核是「班级/学院层面」的事：班委初审、辅导员确认、院学工办把关。
// 校级管理员只做宏观管理与全校统计，不参与具体申报的审批 —— 否则一个校级账号
// 泄露就能直接给任意学生改分。此前白名单里含 school_admin，属于权限过宽。
// 申报审批是**班级层面**的职责：班委初审本班同学的申报。辅导员与院学工办做的是
// 流程层面的「确认/汇总」（见 routes/workflow.js），校级只做宏观统计与导出 ——
// 它们都不逐条审批申报。此前白名单把校级、院级、辅导员都放了进来，等于给了三个
// 额外的改分入口（扫描器用 HDU001 直接审批学生申报，正是钻的这个空子）。
router.post('/batch-review', scoreMutationLimiter, requireRole('class_committee'), c.batchReview);
router.put('/:id/review', scoreMutationLimiter, requireRole('class_committee'), c.review);
router.delete('/:id', c.remove);

module.exports = router;
