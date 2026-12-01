'use strict';

/**
 * 「会改变分值」的写操作专属限流。
 *
 * 全局 API 限流是 200 次/分钟，对审核来说过宽：恶意审核人可以在一分钟内把整个班
 * 的申报全部刷掉（每条都是权限内操作，管辖校验拦不住，只有审计事后可见）。
 *
 * 这里单独收紧两个接口：审核（含批量）与申诉处理 —— 它们是唯一能写入
 * score_approved 的路径。
 *
 * 按**登录用户**计数而不是按 IP：班委大多在校园网出口共用同一个公网 IP，
 * 按 IP 计数会让正常的多人同时审核互相牵连；未认证请求回退到规范化后的 IP。
 */

const rateLimit = require('express-rate-limit');
const { MINUTE, ipKeyGenerator } = require('express-rate-limit');

const REVIEW_LIMIT_PER_MINUTE = Number(process.env.REVIEW_RATE_LIMIT_PER_MINUTE) || 60;

const scoreMutationLimiter = rateLimit({
  windowMs: MINUTE,
  max: REVIEW_LIMIT_PER_MINUTE,
  message: { success: false, message: '审核操作过于频繁，请稍后重试' },
  standardHeaders: true,
  legacyHeaders: false,
  // 经过 requireAuth 之后 req.user 已填充；用用户 id 而非 IP 做配额键。
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
});

module.exports = { scoreMutationLimiter, REVIEW_LIMIT_PER_MINUTE };
