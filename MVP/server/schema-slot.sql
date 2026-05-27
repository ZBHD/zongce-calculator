-- 每个 slot 库的表结构（完整可运行）

-- 学生表
CREATE TABLE IF NOT EXISTS students (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(20) NOT NULL UNIQUE COMMENT '学号',
  name VARCHAR(50) NOT NULL,
  password VARCHAR(255) NOT NULL,
  is_first_login TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 学期
CREATE TABLE IF NOT EXISTS semesters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  start_date DATE,
  end_date DATE,
  submit_deadline DATE NULL,
  is_active TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 指标分类（两级）
CREATE TABLE IF NOT EXISTS metric_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  parent_id INT NULL,
  name VARCHAR(100) NOT NULL,
  level TINYINT NOT NULL DEFAULT 1,
  sort_order INT DEFAULT 0,
  FOREIGN KEY (parent_id) REFERENCES metric_categories(id) ON DELETE CASCADE
);

-- 指标项
CREATE TABLE IF NOT EXISTS metrics (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category_id INT NOT NULL,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  score_type ENUM('fixed','tiered','formula') NOT NULL DEFAULT 'fixed',
  score_value DECIMAL(5,2),
  score_config JSON,
  max_score DECIMAL(5,2),
  is_deduction TINYINT(1) DEFAULT 0,
  is_one_time TINYINT(1) DEFAULT 0,
  requires_proof TINYINT(1) DEFAULT 1,
  sort_order INT DEFAULT 0,
  is_active TINYINT(1) DEFAULT 1,
  FOREIGN KEY (category_id) REFERENCES metric_categories(id)
);

-- 申报记录
CREATE TABLE IF NOT EXISTS applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  semester_id INT NOT NULL,
  metric_id INT NOT NULL,
  score_claimed DECIMAL(5,2) NOT NULL,
  score_approved DECIMAL(5,2),
  status ENUM('pending','approved','rejected','appealing') NOT NULL DEFAULT 'pending',
  remark VARCHAR(500),
  review_remark VARCHAR(500),
  reviewed_at TIMESTAMP NULL,
  attachment_urls JSON,
  extra_data JSON,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES students(id),
  FOREIGN KEY (semester_id) REFERENCES semesters(id),
  FOREIGN KEY (metric_id) REFERENCES metrics(id)
);

-- 草稿
CREATE TABLE IF NOT EXISTS draft_submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  semester_id INT NOT NULL,
  draft_data LONGTEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_semester (user_id, semester_id),
  FOREIGN KEY (user_id) REFERENCES students(id)
);

-- 申诉
CREATE TABLE IF NOT EXISTS appeals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  user_id INT NOT NULL,
  reason TEXT NOT NULL,
  attachment_urls JSON,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  handler_remark VARCHAR(500),
  handled_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (user_id) REFERENCES students(id)
);

-- 操作日志
CREATE TABLE IF NOT EXISTS application_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  comment TEXT,
  operator_type ENUM('student','committee') DEFAULT 'student',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES applications(id)
);

-- 综测汇总
CREATE TABLE IF NOT EXISTS score_summaries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  semester_id INT NOT NULL,
  academic_score DECIMAL(5,2) DEFAULT 0,
  moral_score DECIMAL(5,2) DEFAULT 0,
  physical_score DECIMAL(5,2) DEFAULT 0,
  total_score DECIMAL(5,2) DEFAULT 0,
  rank_in_class INT,
  is_finalized TINYINT(1) DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_semester (user_id, semester_id),
  FOREIGN KEY (user_id) REFERENCES students(id),
  FOREIGN KEY (semester_id) REFERENCES semesters(id)
);

-- 公告
CREATE TABLE IF NOT EXISTS announcements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  content TEXT NOT NULL,
  priority ENUM('normal','urgent') DEFAULT 'normal',
  expires_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 默认指标模板数据
INSERT INTO metric_categories (id, parent_id, name, level, sort_order) VALUES
  (1, NULL, '学习成绩', 1, 1),
  (2, 1, '专业成绩', 2, 1),
  (3, 1, '专业技能', 2, 2),
  (4, NULL, '思想道德素质', 1, 2),
  (5, NULL, '体美劳素质', 1, 3);

INSERT INTO metrics (category_id, name, score_type, score_value, max_score, is_one_time, requires_proof, sort_order) VALUES
  (2, '课程平均分', 'formula', NULL, 50, 0, 0, 1),
  (3, 'CET-4', 'fixed', 4, 4, 1, 1, 1),
  (3, 'CET-6', 'fixed', 6, 6, 1, 1, 2),
  (3, '计算机等级考试', 'tiered', NULL, 6, 1, 1, 3),
  (3, '竞赛获奖', 'tiered', NULL, 10, 0, 1, 4),
  (4, '思想素养基础分', 'fixed', 8, 8, 0, 0, 1),
  (4, '政治学习', 'tiered', NULL, 10, 0, 1, 2),
  (4, '学生干部', 'tiered', NULL, 10, 0, 1, 3),
  (5, '志愿服务', 'tiered', NULL, 5, 0, 1, 1),
  (5, '社团活动', 'tiered', NULL, 4, 0, 1, 2),
  (5, '文体竞赛', 'tiered', NULL, 10, 0, 1, 3);
