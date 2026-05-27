const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  if (!process.env.SMTP_HOST) {
    console.log('[email] SMTP 未配置，邮件将输出到控制台');
    return null;
  }

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 465,
    secure: true,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  return transporter;
}

async function sendVerificationEmail(to, token) {
  const baseUrl = process.env.APP_BASE_URL || 'http://localhost:5173';
  const verifyUrl = `${baseUrl}/verify?token=${token}`;

  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px;">
      <h2 style="color:#C8392B;">综测智评平台 · 邮箱验证</h2>
      <p>你好，欢迎注册综测智评平台！请点击下方链接完成邮箱验证：</p>
      <a href="${verifyUrl}" style="display:inline-block;padding:12px 28px;background:#C8392B;color:#fff;text-decoration:none;margin:16px 0;">验证邮箱</a>
      <p style="color:#999;font-size:12px;">如果按钮无法点击，请复制以下链接到浏览器打开：<br/>${verifyUrl}</p>
      <p style="color:#999;font-size:12px;">此链接 24 小时内有效。</p>
    </div>
  `;

  const transport = getTransporter();
  if (!transport) {
    console.log(`[email] 验证邮件（开发模式）→ ${to}`);
    console.log(`[email] 验证链接: ${verifyUrl}`);
    return;
  }

  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject: '综测智评平台 - 邮箱验证',
    html,
  });
  console.log(`[email] 验证邮件已发送 → ${to}`);
}

module.exports = { sendVerificationEmail };
