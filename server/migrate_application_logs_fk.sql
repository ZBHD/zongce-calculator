-- 迁移脚本：更新 application_logs 外键约束
-- 适用于已存在 application_logs 表的环境
-- 执行前请确认数据库为 zongce_db

USE zongce_db;

-- 删除旧外键（名称可能因 MySQL 版本不同而异，若报错请先执行下方查询确认外键名）
-- SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE
--   WHERE TABLE_NAME='application_logs' AND REFERENCED_TABLE_NAME='applications';

ALTER TABLE application_logs
  DROP FOREIGN KEY IF EXISTS application_logs_ibfk_1;

ALTER TABLE application_logs
  DROP FOREIGN KEY IF EXISTS application_logs_ibfk_2;

-- 重建外键：application_id ON DELETE CASCADE
ALTER TABLE application_logs
  ADD CONSTRAINT fk_applogs_application
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- 重建外键：operator_id ON DELETE SET NULL
ALTER TABLE application_logs
  ADD CONSTRAINT fk_applogs_operator
  FOREIGN KEY (operator_id) REFERENCES users(id) ON DELETE SET NULL;
