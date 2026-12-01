CREATE DATABASE IF NOT EXISTS zongce_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE zongce_db;

-- 用户表
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id VARCHAR(20) NOT NULL UNIQUE COMMENT '学号',
  name VARCHAR(50) NOT NULL COMMENT '姓名',
    role ENUM('student','class_committee','counselor','college_admin','school_admin','super_admin') NOT NULL DEFAULT 'student' COMMENT '角色',
  password VARCHAR(255) NOT NULL COMMENT '密码(bcrypt)',
  class_name VARCHAR(50) COMMENT '班级',
  college_id INT DEFAULT NULL COMMENT '所属学院ID',
  is_first_login TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否首次登录',
  is_archived TINYINT(1) DEFAULT 0 COMMENT '是否已归档',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS platform_session_revocations (
  user_id INT NOT NULL PRIMARY KEY,
  revoked_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_by INT DEFAULT NULL,
  KEY idx_platform_session_revocations_time (revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 上传文件元数据（将文件与上传者绑定，避免凭随机 URL 跨用户复用）
CREATE TABLE IF NOT EXISTS file_uploads (
  id INT AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL UNIQUE,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) DEFAULT NULL,
  size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  user_id INT NOT NULL,
  metric_id INT DEFAULT NULL COMMENT '绑定的申报指标；申诉附件可为空',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_file_uploads_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 综测指标分类表（支持多级：一级分类->二级分类->具体指标）
CREATE TABLE IF NOT EXISTS metric_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  parent_id INT DEFAULT NULL COMMENT '父分类ID，NULL为一级',
  name VARCHAR(100) NOT NULL COMMENT '分类名称',
  level TINYINT NOT NULL DEFAULT 1 COMMENT '层级：1=一级,2=二级',
  sort_order INT NOT NULL DEFAULT 0,
  created_by INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  FOREIGN KEY (parent_id) REFERENCES metric_categories(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 综测指标表
CREATE TABLE IF NOT EXISTS metrics (
  id INT AUTO_INCREMENT PRIMARY KEY,
  college_id INT DEFAULT NULL COMMENT '所属学院ID，NULL表示通用指标',
  category_id INT NOT NULL COMMENT '所属二级分类',
  name VARCHAR(200) NOT NULL COMMENT '指标名称',
  description TEXT COMMENT '说明',
  score_type ENUM('fixed','tiered','formula') NOT NULL DEFAULT 'fixed' COMMENT '加分类型',
  score_value DECIMAL(5,2) DEFAULT NULL COMMENT '固定分值',
  score_config JSON DEFAULT NULL COMMENT '分级/公式配置',
  max_score DECIMAL(5,2) DEFAULT NULL COMMENT '上限分值',
  is_deduction TINYINT(1) DEFAULT 0 COMMENT '是否为扣分项',
  is_one_time TINYINT(1) DEFAULT 0 COMMENT '是否只加一次',
  requires_proof TINYINT(1) DEFAULT 1 COMMENT '是否需要证明材料',
  sort_order INT DEFAULT 0,
  is_active TINYINT(1) DEFAULT 1,
  created_by INT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL,
  FOREIGN KEY (category_id) REFERENCES metric_categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 学期表
CREATE TABLE IF NOT EXISTS semesters (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL COMMENT '如：2024-2025-1',
  start_date DATE,
  end_date DATE,
  submit_deadline DATE COMMENT '申请截止日期',
  is_active TINYINT(1) DEFAULT 0,
  is_archived TINYINT(1) DEFAULT 0 COMMENT '是否已归档',
  stats_snapshot JSON COMMENT '归档统计快照'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 学生申请记录表
CREATE TABLE IF NOT EXISTS applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  semester_id INT NOT NULL,
  metric_id INT NOT NULL,
  score_claimed DECIMAL(5,2) NOT NULL COMMENT '学生申报分值',
  score_approved DECIMAL(5,2) DEFAULT NULL COMMENT '审核通过分值',
  status ENUM('pending','approved','rejected','appealing') NOT NULL DEFAULT 'pending',
  workflow_stage VARCHAR(30) DEFAULT 'class_review' COMMENT '工作流阶段：class_review/counselor_review/college_review',
  remark VARCHAR(500) COMMENT '学生备注',
  reviewer_id INT DEFAULT NULL COMMENT '审核人ID',
  review_remark VARCHAR(500) COMMENT '审核意见',
  reviewed_at TIMESTAMP NULL,
  attachment_urls JSON DEFAULT NULL COMMENT '附件URL数组',
  extra_data JSON DEFAULT NULL COMMENT '附加数据，如竞赛级别、名次等',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (semester_id) REFERENCES semesters(id),
  FOREIGN KEY (metric_id) REFERENCES metrics(id),
  FOREIGN KEY (reviewer_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 学生填报草稿（每个学生/学期一份，提交后由客户端删除）
CREATE TABLE IF NOT EXISTS draft_submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  semester_id INT NOT NULL,
  draft_data JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_draft_user_semester (user_id, semester_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 申诉表
CREATE TABLE IF NOT EXISTS appeals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL COMMENT '关联申请记录',
  user_id INT NOT NULL COMMENT '申诉人',
  reason TEXT NOT NULL COMMENT '申诉理由',
  attachment_urls JSON DEFAULT NULL COMMENT '补充材料URL数组',
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  handler_id INT DEFAULT NULL COMMENT '处理人',
  handler_remark VARCHAR(500),
  handled_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES applications(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (handler_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 综测汇总表（每学期每学生的最终得分）
CREATE TABLE IF NOT EXISTS score_summaries (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  semester_id INT NOT NULL,
  academic_score DECIMAL(5,2) DEFAULT 0,
  moral_score DECIMAL(5,2) DEFAULT 0,
  physical_score DECIMAL(5,2) DEFAULT 0,
  total_score DECIMAL(5,2) DEFAULT 0,
  rank_in_class INT DEFAULT NULL,
  is_finalized TINYINT(1) DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_user_semester (user_id, semester_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (semester_id) REFERENCES semesters(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 预置指标分类数据
INSERT INTO metric_categories (id, parent_id, name, level, sort_order) VALUES
(1, NULL, '学习成绩', 1, 1),
(2, NULL, '思想道德素质', 1, 2),
(3, NULL, '体美劳素质', 1, 3),
(4, 1, '专业成绩', 2, 1),
(5, 1, '专业技能', 2, 2),
(6, 2, '思想素养基础', 2, 1),
(7, 2, '思想素养实践', 2, 2),
(8, 3, '体美劳基础', 2, 1),
(9, 3, '体美劳实践', 2, 2);

-- 预置常用指标
INSERT INTO metrics (category_id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order) VALUES
-- 专业技能：扣分项
(5, '课程不及格', 'fixed', -2.00, NULL, NULL, 1, 0, 0, 1),
(5, '缺席教学实践', 'fixed', -2.00, NULL, NULL, 1, 0, 0, 2),
-- 专业技能：证书
(5, '英语四级', 'fixed', 4.00, NULL, NULL, 0, 1, 1, 3),
(5, '英语六级', 'fixed', 6.00, NULL, NULL, 0, 1, 1, 4),
(5, '普通话等级证书', 'tiered', NULL, '{"1a":3.5,"1b":3,"2a":2.5,"2b":2}', NULL, 0, 1, 1, 5),
(5, '国家计算机等级证书', 'tiered', NULL, '{"1":1,"2":3,"3":4,"4":6}', NULL, 0, 1, 1, 6),
(5, '职业资格证书', 'fixed', 3.00, NULL, 6.00, 0, 0, 1, 7),
-- 竞赛
(5, '学科竞赛（团体）', 'tiered', NULL, '{"national":[8,7,6,5,4],"provincial":[6,5,4,3,2],"city":[5,4.5,3.5,2.5,1.5],"school":[4,3.5,3,2,1],"college":[3,2.5,2,1,0.5]}', 8.00, 0, 0, 1, 8),
(5, '学科竞赛（个人）', 'tiered', NULL, '{"national":[10,9,8,7,5],"provincial":[8,7,6,5,3],"city":[6,5,4,3,2],"school":[5,4,3,2,1],"college":[4,3,2,1.5,1]}', 10.00, 0, 0, 1, 9),
(5, '论文发表', 'tiered', NULL, '{"A":[10,8,6,4],"B":[8,6,4,2],"C":[6,5,4,2],"D":[5,4,3,1],"E":[4,3,2,0.5]}', 10.00, 0, 0, 1, 10),
(5, '发明专利', 'fixed', 10.00, NULL, 10.00, 0, 0, 1, 11),
(5, '实用新型/软著/外观专利', 'fixed', 2.00, NULL, 10.00, 0, 0, 1, 12),
(5, '教师科研/教研项目', 'fixed', 2.00, NULL, 6.00, 0, 0, 1, 13),
(5, '创新创业孵化项目', 'fixed', 2.00, NULL, 4.00, 0, 0, 1, 14),
-- 思想道德基础
(6, '满足思想素养基础6项条件', 'fixed', 8.00, NULL, 8.00, 0, 0, 0, 1),
-- 思想道德实践
(7, '政治类集体活动', 'fixed', 0.50, NULL, 10.00, 0, 0, 0, 1),
(7, '青年马克思主义者培训', 'fixed', 0.50, NULL, 5.00, 0, 0, 0, 2),
(7, '校级文明宿舍', 'fixed', 3.00, NULL, 6.00, 0, 0, 1, 3),
(7, '院级文明宿舍', 'fixed', 2.00, NULL, 6.00, 0, 0, 1, 4),
(7, '宿舍流动红旗', 'fixed', 1.00, NULL, 6.00, 0, 0, 1, 5),
(7, '班级学生干部', 'tiered', NULL, '{"monitor":3,"league":3,"academic":2,"other_class":1}', 10.00, 0, 0, 1, 6),
(7, '学院学生会干部', 'tiered', NULL, '{"su1":5,"su2":4,"su3":4,"su_dept1":3,"su_dept23":2,"su_member":1}', 10.00, 0, 0, 1, 7),
(7, '公益志愿活动', 'fixed', 0.50, NULL, 5.00, 0, 0, 1, 8),
-- 体美劳实践
(9, '青年志愿服务活动', 'fixed', 1.00, NULL, 5.00, 0, 0, 1, 1),
(9, '参加社团', 'fixed', 2.00, NULL, 4.00, 0, 0, 1, 2),
(9, '体育竞赛（团体）', 'tiered', NULL, '{"national":[8,7,6,5,4],"provincial":[6,5,4,3,2],"city":[5,4.5,3.5,2.5,1.5],"school":[4,3.5,3,2,1],"college":[3,2.5,2,1,0.5]}', 8.00, 0, 0, 1, 2),
(9, '体育竞赛（个人）', 'tiered', NULL, '{"national":[10,9,8,7,4],"provincial":[8,7,6,5,3],"city":[6,5,4,3,2],"school":[5,4,3,2,1],"college":[4,3,2,1.5,1]}', 10.00, 0, 0, 1, 3),
(9, '文艺竞赛（团体）', 'tiered', NULL, '{"national":[8,7,6,5,4],"provincial":[6,5,4,3,2],"city":[5,4.5,3.5,2.5,1.5],"school":[4,3.5,3,2,1],"college":[3,2.5,2,1,0.5]}', 8.00, 0, 0, 1, 4),
(9, '文艺竞赛（个人）', 'tiered', NULL, '{"national":[10,9,8,7,4],"provincial":[8,7,6,5,3],"city":[6,5,4,3,2],"school":[5,4,3,2,1],"college":[4,3,2,1.5,1]}', 10.00, 0, 0, 1, 5),
(9, '志愿劳动服务', 'fixed', 0.50, NULL, 5.00, 0, 0, 1, 6);

-- 预置学期
INSERT INTO semesters (name, start_date, end_date, submit_deadline, is_active) VALUES
('2024-2025-2', '2025-02-24', '2025-07-11', '2025-03-07', 1);

-- 申请时间线日志表
CREATE TABLE IF NOT EXISTS application_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  status VARCHAR(20) NOT NULL,
  comment TEXT,
  operator_id INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
  FOREIGN KEY (operator_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 公告表
CREATE TABLE IF NOT EXISTS announcements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  content TEXT NOT NULL,
  priority ENUM('normal','urgent') DEFAULT 'normal',
  created_by INT,
  college_id INT DEFAULT NULL COMMENT '所属学院ID（仅college_admin发布时使用）',
    starts_at DATETIME NULL COMMENT '生效开始时间',
    expires_at DATETIME NULL COMMENT '过期时间',
    status ENUM('published','withdrawn') NOT NULL DEFAULT 'published' COMMENT '公告状态',
  target_role VARCHAR(200) DEFAULT 'all' COMMENT '目标角色（支持多值，逗号分隔）',
  target_class VARCHAR(100) DEFAULT NULL COMMENT '目标班级（支持多值，逗号分隔）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 学院表
CREATE TABLE IF NOT EXISTS colleges (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL COMMENT '学院全称',
  short_name VARCHAR(50) DEFAULT NULL COMMENT '学院简称',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 辅导员-班级关联表
CREATE TABLE IF NOT EXISTS counselor_classes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  counselor_id INT NOT NULL COMMENT '辅导员用户ID',
  class_name VARCHAR(50) NOT NULL COMMENT '班级名称',
  college_id INT DEFAULT NULL COMMENT '所属学院ID',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (counselor_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_counselor (counselor_id),
  KEY idx_class (class_name),
  KEY idx_college (college_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 班级工作流状态表（记录每个班级每个学期的综测申报流程状态）
CREATE TABLE IF NOT EXISTS workflow_states (
  id INT AUTO_INCREMENT PRIMARY KEY,
  semester_id INT NOT NULL COMMENT '学期ID',
  college_id INT DEFAULT NULL COMMENT '班级所属学院ID',
  class_name VARCHAR(50) NOT NULL COMMENT '班级名称',
  stage ENUM('student_filling','class_submitted','counselor_confirmed','college_submitted','finalized') NOT NULL DEFAULT 'student_filling' COMMENT '当前阶段',
  returned_to ENUM('class','counselor','college') DEFAULT NULL COMMENT '退回到哪个阶段',
  return_reason TEXT DEFAULT NULL COMMENT '退回原因',
  returned_by INT DEFAULT NULL COMMENT '退回人ID',
  returned_at TIMESTAMP NULL COMMENT '退回时间',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (semester_id) REFERENCES semesters(id) ON DELETE CASCADE,
  FOREIGN KEY (returned_by) REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE KEY uk_semester_college_class (semester_id, college_id, class_name),
  KEY idx_workflow_class_scope (college_id, class_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 指标导入历史表（记录AI解析导入的历史）
CREATE TABLE IF NOT EXISTS import_histories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL COMMENT '操作用户ID',
  college_id INT DEFAULT NULL COMMENT '所属学院ID',
  categories_count INT DEFAULT 0 COMMENT '导入的分类数量',
  metrics_count INT DEFAULT 0 COMMENT '导入的指标数量',
  success_metrics INT DEFAULT 0 COMMENT '成功导入的指标数量',
  failed_metrics INT DEFAULT 0 COMMENT '失败的指标数量',
  status ENUM('pending','completed','partial','failed') DEFAULT 'pending' COMMENT '导入状态',
  error_message TEXT DEFAULT NULL COMMENT '错误信息',
  metadata JSON DEFAULT NULL COMMENT '元数据（文件名、文件大小等）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 登录日志表
CREATE TABLE IF NOT EXISTS login_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  ip VARCHAR(100) DEFAULT NULL,
  user_agent VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  KEY idx_login_logs_user_created (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 指标审计日志表
  CREATE TABLE IF NOT EXISTS audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  table_name VARCHAR(50) NOT NULL,
  record_id INT NOT NULL,
  operation ENUM('INSERT','UPDATE','DELETE','BATCH_UPDATE','BATCH_DELETE','BATCH_ENABLE','BATCH_DISABLE') NOT NULL,
  old_data JSON DEFAULT NULL,
  new_data JSON DEFAULT NULL,
  operator_id INT DEFAULT NULL,
  record_ids JSON DEFAULT NULL,
  changes JSON DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_table_record (table_name, record_id),
  KEY idx_audit_operator_created (operator_id, created_at),
  KEY idx_audit_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti VARCHAR(64) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_revoked_tokens_expiry (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  CREATE TABLE IF NOT EXISTS audit_events (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    event_type VARCHAR(80) NOT NULL,
    actor_id INT NULL,
    tenant_id INT NULL,
    request_id VARCHAR(64) NOT NULL,
    ip VARCHAR(100) NULL,
    user_agent VARCHAR(255) NULL,
    outcome ENUM('success','denied','failure') NOT NULL DEFAULT 'success',
    target_type VARCHAR(50) NULL,
    target_id VARCHAR(100) NULL,
    metadata JSON NULL,
    actor_role VARCHAR(32) NULL,
    failure_reason VARCHAR(1000) NULL,
    before_state JSON NULL,
    after_state JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    KEY idx_audit_events_actor_created (actor_id, created_at),
    KEY idx_audit_events_tenant_created (tenant_id, created_at),
    KEY idx_audit_events_type_created (event_type, created_at),
    KEY idx_audit_events_request (request_id),
    KEY idx_audit_events_target (target_type, target_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
