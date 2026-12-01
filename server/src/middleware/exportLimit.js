'use strict';

/**
 * 导出接口的专属限流。
 *
 * 导出是这套系统里**唯一会长时间占用出口带宽**的操作：一个班的佐证材料包动辄几十 MB，
 * 而服务器出口实测只有 0.43 MB/s —— 一个人导出就要传几分钟。若几个人同时导出，
 * 带宽被占满，其他人的页面加载、附件预览、甚至普通提交都会跟着卡住。
 *
 * 这是 120 人规模下最需要单独设防的地方：它不会让服务器崩，但会让整站变慢，
 * 而原因不容易定位（CPU、内存、DB 指标全都正常）。
 *
 * 按登录用户计数而不是 IP —— 班委共用校园网出口，按 IP 会互相牵连。
 * 未认证请求回退到规范化后的 IP（导出本来就需要登录）。
 */

const rateLimit = require('express-rate-limit');
const { MINUTE, ipKeyGenerator } = require('express-rate-limit');

const EXPORT_LIMIT_PER_MINUTE = Number(process.env.EXPORT_RATE_LIMIT_PER_MINUTE) || 3;

const exportLimiter = rateLimit({
  windowMs: MINUTE,
  max: EXPORT_LIMIT_PER_MINUTE,
  message: {
    success: false,
    message: '导出请求过于频繁，请稍后再试（导出文件较大，会占用较多带宽）',
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip)),
});

module.exports = { exportLimiter, EXPORT_LIMIT_PER_MINUTE };
