-- 为 users 表新增归档字段
ALTER TABLE zongce_db.users
  ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0
  AFTER is_first_login;

CREATE INDEX idx_users_archived ON zongce_db.users(is_archived);
