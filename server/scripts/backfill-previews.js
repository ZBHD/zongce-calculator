'use strict';

/**
 * 为已上传的历史图片补生成预览图。
 *
 * 预览图是上传时生成的；迁移前入库的附件（如实测的 6.4MB 手机原图）没有预览图，
 * 审核端预览仍会回退到原图、继续慢。此脚本按需回填，幂等，可反复执行。
 *
 *   node scripts/backfill-previews.js                 # 预览（默认，不改动任何文件）
 *   node scripts/backfill-previews.js --apply         # 实际生成
 *   node scripts/backfill-previews.js --apply --limit 50
 *
 * 生产用法见部署脚本中的 migration 段：容器/服务器上按需手动执行一次。
 */

const path = require('path');
const pool = require('../src/config/db');
const { createImagePreview, isPreviewableMime } = require('../src/services/imagePreview');

const UPLOADS_DIR = path.resolve(__dirname, '../uploads');
const IMAGE_MIME_PREFIX = 'image/';

function parseArgs(argv) {
  const options = { apply: false, limit: 0, concurrency: 2 };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--limit') options.limit = Number(argv[++i]) || 0;
    else if (arg === '--concurrency') options.concurrency = Math.max(1, Number(argv[++i]) || 2);
  }
  return options;
}

async function main() {
  const { apply, limit, concurrency } = parseArgs(process.argv.slice(2));
  const [rows] = await pool.query(
    `SELECT id, filename, mime_type, size_bytes
     FROM file_uploads
     WHERE preview_filename IS NULL
       AND mime_type LIKE ?
       AND filename IS NOT NULL
     ORDER BY id ASC
     ${limit > 0 ? `LIMIT ${limit}` : ''}`,
    [`${IMAGE_MIME_PREFIX}%`]
  );

  const targets = rows.filter(row => isPreviewableMime(row.mime_type));
  console.log(`待处理图片 ${targets.length} 条（共 ${rows.length} 条无预览记录）`);
  if (!apply) {
    console.log('当前为预览模式，未生成任何文件。加 --apply 实际执行。');
    targets.slice(0, 10).forEach(r => console.log(`  - ${r.filename} (${Math.round((r.size_bytes || 0) / 1024)}KB)`));
    if (targets.length > 10) console.log(`  ... 其余 ${targets.length - 10} 条省略`);
    await pool.end();
    return;
  }

  let done = 0, skipped = 0, failed = 0, savedBytes = 0;
  const queue = [...targets];
  const workers = Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const row = queue.shift();
      const preview = await createImagePreview({
        uploadsDir: UPLOADS_DIR,
        filename: row.filename,
        mimeType: row.mime_type,
      });
      if (!preview) { failed += 1; console.log(`  ✗ ${row.filename}`); continue; }
      await pool.query('UPDATE file_uploads SET preview_filename=? WHERE id=?', [preview.filename, row.id]);
      done += 1;
      savedBytes += Math.max(0, (row.size_bytes || 0) - preview.sizeBytes);
      console.log(`  ✓ ${row.filename} ${Math.round((row.size_bytes || 0) / 1024)}KB → ${Math.round(preview.sizeBytes / 1024)}KB`);
    }
  });
  await Promise.all(workers);

  console.log(`完成：生成 ${done}，跳过 ${skipped}，失败 ${failed}，预览合计 ${Math.round(savedBytes / 1024 / 1024)}MB 小于原图`);
  await pool.end();
}

main().catch(async error => {
  console.error('回填失败:', error.message);
  await pool.end().catch(() => {});
  process.exit(1);
});
