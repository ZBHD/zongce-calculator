'use strict';

/**
 * 附件预览图。
 *
 * 背景：学生上传的佐证材料常常是手机原图（实测 6.4MB 一张），而服务器出口带宽
 * 实测只有 0.4MB/s 左右 —— 审核端一次预览要等 12-15 秒，看着就像「加载失败」。
 *
 * 方案：上传时保留原图不动（导出 ZIP、归档一律用原图），额外生成一份长边 1600、
 * 质量 82 的 JPEG 预览图，前端预览统一请求预览图。6.4MB → 约 300KB，快约 20 倍。
 *
 * 预览图命名为 `<原文件名>.prev.jpg`，与原图同目录，复用 /uploads 的权限链路。
 * sharp 是可选依赖：装不上或解码失败时返回 null，上传主流程不受影响，前端会自动
 * 回退到原图。
 */

const path = require('path');
const fs = require('fs/promises');

const PREVIEW_SUFFIX = '.prev.jpg';

// 长边上限与质量可通过环境变量调整，便于按实际带宽收敛。
const MAX_EDGE = Math.max(320, Number(process.env.PREVIEW_MAX_EDGE) || 1600);
const JPEG_QUALITY = Math.min(95, Math.max(40, Number(process.env.PREVIEW_JPEG_QUALITY) || 82));

// 只对光栅图生成预览；PDF/Word 等原样返回。
const PREVIEWABLE_MIME = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'image/bmp', 'image/tiff', 'image/avif', 'image/heic', 'image/heif',
]);

function previewNameFor(filename) {
  return `${filename}${PREVIEW_SUFFIX}`;
}

/** 从预览名还原原文件名；不是预览名则返回 null。 */
function originalNameForPreview(name) {
  if (typeof name !== 'string' || !name.endsWith(PREVIEW_SUFFIX)) return null;
  const original = name.slice(0, -PREVIEW_SUFFIX.length);
  return original.length ? original : null;
}

function isPreviewableMime(mimeType) {
  return PREVIEWABLE_MIME.has(String(mimeType || '').toLowerCase());
}

/**
 * 生成预览图。返回 { filename, sizeBytes } 或 null（不适用／失败）。
 * 任何失败都只记一条警告，绝不影响原图上传结果。
 */
async function createImagePreview({ uploadsDir, filename, mimeType }) {
  if (!filename || !isPreviewableMime(mimeType)) return null;

  let sharp;
  try {
    sharp = require('sharp');
  } catch {
    console.warn('[preview] sharp 未安装，跳过预览图生成');
    return null;
  }

  const source = path.join(uploadsDir, path.basename(filename));
  const target = path.join(uploadsDir, previewNameFor(path.basename(filename)));
  try {
    await sharp(source, { failOn: 'none', limitInputPixels: 100_000_000 })
      .rotate() // 按 EXIF 摆正，避免手机竖拍图在审核端躺着显示
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true, progressive: true })
      .toFile(target);
    const stat = await fs.stat(target);
    return { filename: previewNameFor(path.basename(filename)), sizeBytes: stat.size };
  } catch (error) {
    await fs.rm(target, { force: true }).catch(() => {});
    console.warn(`[preview] 生成失败 ${path.basename(filename)}: ${error.message}`);
    return null;
  }
}

module.exports = {
  createImagePreview,
  previewNameFor,
  originalNameForPreview,
  isPreviewableMime,
  PREVIEW_SUFFIX,
  PREVIEW_MAX_EDGE: MAX_EDGE,
};
