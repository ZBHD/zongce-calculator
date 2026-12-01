const pool = require('../config/db');

// counselor_classes 缺少 (counselor_id, class_name) 唯一约束。
//
// 后果不只是「可能重复」：POST /api/counselor-classes 里 catch ER_DUP_ENTRY 的
// 分支实际上是死代码——没有唯一键，重复插入永远成功，于是界面反复点「保存」就能
// 给同一辅导员插出多条相同映射；而批量删除/按条件清理时一行会命中多条，
// 容易误删（本次就是这么误删了一条正常数据）。
//
// 处理顺序很重要：先合并历史重复行，再加唯一索引，否则索引创建会直接失败。
async function addCounselorClassUnique() {
  const [indexes] = await pool.query(
    `SELECT INDEX_NAME FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'counselor_classes'
       AND INDEX_NAME = 'uq_counselor_class'`,
  );
  if (indexes && indexes.length) return { changed: false };

  // 每个 (counselor_id, class_name) 只保留 id 最小的一行
  const [dedupe] = await pool.query(
    `DELETE cc FROM counselor_classes cc
     JOIN (
       SELECT counselor_id, class_name, MIN(id) AS keep_id
       FROM counselor_classes
       GROUP BY counselor_id, class_name
       HAVING COUNT(*) > 1
     ) dup
       ON cc.counselor_id = dup.counselor_id
      AND cc.class_name = dup.class_name
      AND cc.id <> dup.keep_id`,
  );

  await pool.query(
    'ALTER TABLE counselor_classes ADD UNIQUE KEY uq_counselor_class (counselor_id, class_name)',
  );
  return { changed: true, duplicatesRemoved: dedupe?.affectedRows || 0 };
}

if (require.main === module) {
  addCounselorClassUnique()
    .then((result) => { console.log('辅导员-班级唯一约束迁移完成:', result); process.exit(0); })
    .catch((error) => { console.error(error); process.exit(1); });
}
module.exports = addCounselorClassUnique;
