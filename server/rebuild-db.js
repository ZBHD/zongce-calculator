const pool = require('./src/config/db');
const bcrypt = require('bcryptjs');

async function run() {
  // 按依赖顺序删除旧表
  const drops = [
    'DROP TABLE IF EXISTS score_summaries',
    'DROP TABLE IF EXISTS appeals',
    'DROP TABLE IF EXISTS applications',
    'DROP TABLE IF EXISTS semesters',
    'DROP TABLE IF EXISTS metrics',
    'DROP TABLE IF EXISTS metric_categories',
    'DROP TABLE IF EXISTS users',
  ];
  for (const sql of drops) await pool.query(sql);
  console.log('旧表已清除');

  await pool.query(`CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    student_id VARCHAR(20) NOT NULL UNIQUE COMMENT '学号',
    name VARCHAR(50) NOT NULL,
    role ENUM('student','class_committee','admin') NOT NULL DEFAULT 'student',
    password VARCHAR(255) NOT NULL,
    class_name VARCHAR(50),
    is_first_login TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE metric_categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    parent_id INT DEFAULT NULL,
    name VARCHAR(100) NOT NULL,
    level TINYINT NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    FOREIGN KEY (parent_id) REFERENCES metric_categories(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE metrics (
    id INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    name VARCHAR(200) NOT NULL,
    description TEXT,
    score_type ENUM('fixed','tiered','formula') NOT NULL DEFAULT 'fixed',
    score_value DECIMAL(5,2) DEFAULT NULL,
    score_config JSON DEFAULT NULL,
    max_score DECIMAL(5,2) DEFAULT NULL,
    is_deduction TINYINT(1) DEFAULT 0,
    is_one_time TINYINT(1) DEFAULT 0,
    requires_proof TINYINT(1) DEFAULT 1,
    sort_order INT DEFAULT 0,
    is_active TINYINT(1) DEFAULT 1,
    FOREIGN KEY (category_id) REFERENCES metric_categories(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE semesters (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    start_date DATE,
    end_date DATE,
    submit_deadline DATE,
    is_active TINYINT(1) DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE applications (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    semester_id INT NOT NULL,
    metric_id INT NOT NULL,
    score_claimed DECIMAL(5,2) NOT NULL,
    score_approved DECIMAL(5,2) DEFAULT NULL,
    status ENUM('pending','approved','rejected','appealing') NOT NULL DEFAULT 'pending',
    remark VARCHAR(500),
    reviewer_id INT DEFAULT NULL,
    review_remark VARCHAR(500),
    reviewed_at TIMESTAMP NULL,
    attachment_urls JSON DEFAULT NULL,
    extra_data JSON DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (semester_id) REFERENCES semesters(id),
    FOREIGN KEY (metric_id) REFERENCES metrics(id),
    FOREIGN KEY (reviewer_id) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE appeals (
    id INT AUTO_INCREMENT PRIMARY KEY,
    application_id INT NOT NULL,
    user_id INT NOT NULL,
    reason TEXT NOT NULL,
    attachment_urls JSON DEFAULT NULL,
    status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
    handler_id INT DEFAULT NULL,
    handler_remark VARCHAR(500),
    handled_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (application_id) REFERENCES applications(id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (handler_id) REFERENCES users(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  await pool.query(`CREATE TABLE score_summaries (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

  console.log('所有表创建成功');

  // 插入分类
  await pool.query(`INSERT INTO metric_categories (id,parent_id,name,level,sort_order) VALUES
    (1,NULL,'学习成绩',1,1),(2,NULL,'思想道德素质',1,2),(3,NULL,'体美劳素质',1,3),
    (4,1,'专业成绩',2,1),(5,1,'专业技能',2,2),
    (6,2,'思想素养基础',2,1),(7,2,'思想素养实践',2,2),
    (8,3,'体美劳基础',2,1),(9,3,'体美劳实践',2,2)`);

  await pool.query(`INSERT INTO metrics (category_id,name,score_type,score_value,score_config,max_score,is_deduction,is_one_time,requires_proof,sort_order) VALUES
    (5,'课程不及格','fixed',-2,NULL,NULL,1,0,0,1),
    (5,'缺席教学实践','fixed',-2,NULL,NULL,1,0,0,2),
    (5,'英语四级','fixed',4,NULL,NULL,0,1,1,3),
    (5,'英语六级','fixed',6,NULL,NULL,0,1,1,4),
    (5,'普通话等级证书','tiered',NULL,'{"1a":3.5,"1b":3,"2a":2.5,"2b":2}',NULL,0,1,1,5),
    (5,'国家计算机等级证书','tiered',NULL,'{"1":1,"2":3,"3":4,"4":6}',NULL,0,1,1,6),
    (5,'职业资格证书','fixed',3,NULL,6,0,0,1,7),
    (5,'学科竞赛（团体）','tiered',NULL,'{"national":[8,7,6,5,4],"provincial":[6,5,4,3,2],"city":[5,4.5,3.5,2.5,1.5],"school":[4,3.5,3,2,1],"college":[3,2.5,2,1,0.5]}',8,0,0,1,8),
    (5,'学科竞赛（个人）','tiered',NULL,'{"national":[10,9,8,7,5],"provincial":[8,7,6,5,3],"city":[6,5,4,3,2],"school":[5,4,3,2,1],"college":[4,3,2,1.5,1]}',10,0,0,1,9),
    (5,'论文发表','tiered',NULL,'{"A":[10,8,6,4],"B":[8,6,4,2],"C":[6,5,4,2],"D":[5,4,3,1],"E":[4,3,2,0.5]}',10,0,0,1,10),
    (5,'发明专利','fixed',10,NULL,10,0,0,1,11),
    (5,'实用新型/软著/外观专利','fixed',2,NULL,10,0,0,1,12),
    (5,'教师科研/教研项目','fixed',2,NULL,6,0,0,1,13),
    (5,'创新创业孵化项目','fixed',2,NULL,4,0,0,1,14),
    (6,'满足思想素养基础6项条件','fixed',8,NULL,8,0,0,0,1),
    (7,'政治类集体活动','fixed',0.5,NULL,10,0,0,0,1),
    (7,'青年马克思主义者培训','fixed',0.5,NULL,5,0,0,0,2),
    (7,'校级文明宿舍','fixed',3,NULL,6,0,0,1,3),
    (7,'院级文明宿舍','fixed',2,NULL,6,0,0,1,4),
    (7,'宿舍流动红旗','fixed',1,NULL,6,0,0,1,5),
    (7,'班级学生干部','tiered',NULL,'{"monitor":3,"league":3,"academic":2,"other_class":1}',10,0,0,1,6),
    (7,'学院学生会干部','tiered',NULL,'{"su1":5,"su2":4,"su3":4,"su_dept1":3,"su_dept23":2,"su_member":1}',10,0,0,1,7),
    (7,'公益志愿活动','fixed',0.5,NULL,5,0,0,1,8),
    (8,'满足体美劳基础条件','fixed',5,NULL,5,0,0,0,1),
    (9,'体育竞赛（团体）','tiered',NULL,'{"national":[8,7,6,5,4],"provincial":[6,5,4,3,2],"city":[5,4.5,3.5,2.5,1.5],"school":[4,3.5,3,2,1],"college":[3,2.5,2,1,0.5]}',8,0,0,1,2),
    (9,'体育竞赛（个人）','tiered',NULL,'{"national":[10,9,8,7,4],"provincial":[8,7,6,5,3],"city":[6,5,4,3,2],"school":[5,4,3,2,1],"college":[4,3,2,1.5,1]}',10,0,0,1,3),
    (9,'文艺竞赛（团体）','tiered',NULL,'{"national":[8,7,6,5,4],"provincial":[6,5,4,3,2],"city":[5,4.5,3.5,2.5,1.5],"school":[4,3.5,3,2,1],"college":[3,2.5,2,1,0.5]}',8,0,0,1,4),
    (9,'文艺竞赛（个人）','tiered',NULL,'{"national":[10,9,8,7,4],"provincial":[8,7,6,5,3],"city":[6,5,4,3,2],"school":[5,4,3,2,1],"college":[4,3,2,1.5,1]}',10,0,0,1,5),
    (9,'志愿劳动服务','fixed',0.5,NULL,5,0,0,1,6)`);

  await pool.query(`INSERT INTO semesters (name,start_date,end_date,submit_deadline,is_active) VALUES
    ('2024-2025-2','2025-02-24','2025-07-11','2025-03-07',1)`);

  // 测试用户
  const hash = await bcrypt.hash('123456', 10);
  await pool.query(
    `INSERT INTO users (student_id,name,role,class_name,password,is_first_login) VALUES (?,?,?,?,?,1)`,
    ['2025001','测试学生','student','网络2501', hash]
  );
  console.log('数据初始化完成：测试用户 学号2025001 初始密码123456');
  process.exit(0);
}

run().catch(e => { console.error('失败:', e.message); process.exit(1); });
