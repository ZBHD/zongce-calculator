-- ============================================================
-- 五端权限扩展迁移脚本
-- 执行前请备份数据库！
-- ============================================================

SET FOREIGN_KEY_CHECKS = 0;

-- ------------------------------------------------------------
-- 1. 新建 colleges（学院表）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `colleges` (
  `id`         int(11) NOT NULL AUTO_INCREMENT,
  `name`       varchar(100) NOT NULL COMMENT '学院全名，如信息工程学院',
  `short_name` varchar(20)  DEFAULT NULL COMMENT '简称，如信工',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 插入初始学院（信息工程学院）
INSERT IGNORE INTO `colleges` (`id`, `name`, `short_name`) VALUES (1, '信息工程学院', '信工');

-- ------------------------------------------------------------
-- 2. 修改 users 表
--    a) role enum 扩展为 5 个值
--    b) 新增 college_id 字段
-- ------------------------------------------------------------
ALTER TABLE `users`
  MODIFY COLUMN `role` enum(
    'student',
    'class_committee',
    'counselor',
    'college_admin',
    'school_admin'
  ) NOT NULL DEFAULT 'student';

ALTER TABLE `users`
  ADD COLUMN `college_id` int(11) DEFAULT NULL COMMENT 'FK → colleges.id'
  AFTER `class_name`;

-- 将现有 admin 账号迁移为 school_admin
UPDATE `users` SET `role` = 'school_admin' WHERE `role` = 'admin';

-- 为现有 student / class_committee 设置默认学院（信息工程学院 id=1）
UPDATE `users` SET `college_id` = 1 WHERE `college_id` IS NULL;

-- ------------------------------------------------------------
-- 3. 新建 counselor_classes（辅导员-班级关联表）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `counselor_classes` (
  `id`           int(11) NOT NULL AUTO_INCREMENT,
  `counselor_id` int(11) NOT NULL COMMENT 'FK → users.id (role=counselor)',
  `class_name`   varchar(50) NOT NULL COMMENT '与 users.class_name 完全一致',
  `college_id`   int(11) NOT NULL COMMENT 'FK → colleges.id（冗余）',
  `created_at`   timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_counselor_class` (`counselor_id`, `class_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ------------------------------------------------------------
-- 4. 新建 workflow_states（工作流状态表）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `workflow_states` (
  `id`            int(11) NOT NULL AUTO_INCREMENT,
  `semester_id`   int(11) NOT NULL COMMENT 'FK → semesters.id',
  `class_name`    varchar(50) NOT NULL,
  `stage`         enum(
                    'student_filling',
                    'class_submitted',
                    'counselor_confirmed',
                    'college_submitted',
                    'finalized'
                  ) NOT NULL DEFAULT 'student_filling',
  `returned_to`   enum('class','counselor','college') DEFAULT NULL COMMENT '退回目标层级',
  `return_reason` text DEFAULT NULL,
  `returned_by`   int(11) DEFAULT NULL COMMENT 'FK → users.id',
  `returned_at`   timestamp NULL DEFAULT NULL,
  `updated_at`    timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_semester_class` (`semester_id`, `class_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- ------------------------------------------------------------
-- 5. 修改 metrics 表：新增 college_id
--    NULL = 全校通用标准；非 NULL = 该学院覆盖标准
-- ------------------------------------------------------------
ALTER TABLE `metrics`
  ADD COLUMN `college_id` int(11) DEFAULT NULL COMMENT 'NULL=全校通用，非NULL=院级覆盖'
  AFTER `id`;

-- ------------------------------------------------------------
-- 6. 修改 announcements 表：新增 college_id、target_class
-- ------------------------------------------------------------
ALTER TABLE `announcements`
  ADD COLUMN `college_id`    int(11)      DEFAULT NULL COMMENT '定向学院，NULL=全校'
  AFTER `created_by`,
  ADD COLUMN `target_class`  varchar(50)  DEFAULT NULL COMMENT '定向班级，NULL=不限'
  AFTER `college_id`;

-- ------------------------------------------------------------
-- 7. 修改 applications 表：新增 workflow_stage
-- ------------------------------------------------------------
ALTER TABLE `applications`
  ADD COLUMN `workflow_stage` varchar(30) DEFAULT 'class_review'
    COMMENT '申报所在工作流层级'
  AFTER `status`;

SET FOREIGN_KEY_CHECKS = 1;

-- 迁移完成
SELECT 'migrate_five_roles.sql 执行完成' AS result;
