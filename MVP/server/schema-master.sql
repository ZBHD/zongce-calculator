-- 主库：班委注册 + 数据库池管理
CREATE DATABASE IF NOT EXISTS zongce_master DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_general_ci;
USE zongce_master;

-- 班委账号
CREATE TABLE IF NOT EXISTS committee_users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  name VARCHAR(50) NOT NULL COMMENT '姓名',
  school VARCHAR(100) NOT NULL COMMENT '学校名称',
  class_name VARCHAR(50) NULL COMMENT '班级名称（首次登录设置）',
  slot_id INT NOT NULL COMMENT '关联的数据库 slot',
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_first_login TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 邮箱验证
CREATE TABLE IF NOT EXISTS verification_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token VARCHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  used_at DATETIME DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES committee_users(id) ON DELETE CASCADE
);

-- 预分配数据库池
CREATE TABLE IF NOT EXISTS db_pool (
  id INT AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(50) NOT NULL UNIQUE COMMENT '预创建的数据库名',
  status ENUM('available','assigned') DEFAULT 'available',
  assigned_to INT NULL COMMENT '关联的 committee_users.id',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  assigned_at DATETIME NULL,
  FOREIGN KEY (assigned_to) REFERENCES committee_users(id)
);

-- 登录日志
CREATE TABLE IF NOT EXISTS login_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  ip VARCHAR(45),
  user_agent VARCHAR(500),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES committee_users(id)
);
