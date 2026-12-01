-- 按计分办法补齐缺失指标（可重复执行：已存在同名指标则跳过）
USE zongce_zc;

INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 5, '创新创业类项目（团体）', NULL, 'tiered', NULL, '{"national": 8, "provincial": 6, "school": 5}', 8, 0, 0, 0, 1, 20, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='创新创业类项目（团体）' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 5, '社会实践（团体）', NULL, 'tiered', NULL, '{"national": 8, "provincial": 6, "city": 5, "school": 5, "college": 3}', 8, 0, 0, 0, 1, 21, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='社会实践（团体）' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 5, '社会实践（个人）', NULL, 'tiered', NULL, '{"national": 10, "provincial": 8, "city": 6, "school": 6, "college": 4}', 10, 0, 0, 0, 1, 22, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='社会实践（个人）' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '学院社团干部', NULL, 'tiered', NULL, '{"club1": 3, "club2": 2, "club_member": 1}', 10, 0, 0, 1, 1, 30, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='学院社团干部' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '学校学生组织干部', NULL, 'tiered', NULL, '{"school_dept": 2, "school_member": 1}', 10, 0, 0, 1, 1, 31, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='学校学生组织干部' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '学校社团负责人', NULL, 'fixed', 2, NULL, 10, 0, 0, 1, 1, 32, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='学校社团负责人' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '政治理论比赛（团体）', NULL, 'tiered', NULL, '{"national": [8, 7, 6, 5, 3], "provincial": [6, 5, 4, 3, 2], "city": [5, 4.5, 3.5, 2.5, 1.5], "school": [4, 3.5, 3, 2, 1], "college": [3, 2.5, 2, 1, 0.5]}', 8, 0, 0, 0, 1, 33, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='政治理论比赛（团体）' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '政治理论比赛（个人）', NULL, 'tiered', NULL, '{"national": [10, 9, 8, 7, 4], "provincial": [8, 7, 6, 5, 3], "city": [6, 5, 4, 3, 2], "school": [5, 4, 3, 2, 1], "college": [4, 3, 2, 1.5, 1]}', 10, 0, 0, 0, 1, 34, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='政治理论比赛（个人）' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '见义勇为等表彰', NULL, 'tiered', NULL, '{"national": 10, "provincial": 8, "city": 6, "school": 5}', 10, 0, 0, 0, 1, 35, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='见义勇为等表彰' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '未请假不参加政治学习', NULL, 'fixed', -2, NULL, NULL, 1, 0, 0, 0, 36, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='未请假不参加政治学习' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '违反校纪校规处分', NULL, 'tiered', NULL, '{"college_liuxiao": -6, "college_jiguo": -4, "college_yanzhong": -3, "college_jinggao": -2, "college_tongbao": -1, "school_liuxiao": -8, "school_jiguo": -6, "school_yanzhong": -4, "school_jinggao": -3, "school_tongbao": -2}', NULL, 1, 0, 0, 0, 37, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='违反校纪校规处分' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 7, '参加非法组织等', NULL, 'fixed', -4, NULL, NULL, 1, 0, 0, 0, 38, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='参加非法组织等' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 9, '文体类集体活动', NULL, 'fixed', 0.3, NULL, 6, 0, 0, 0, 1, 20, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='文体类集体活动' AND is_active=1);
INSERT INTO metrics (college_id, category_id, name, description, score_type, score_value, score_config, max_score, is_deduction, is_one_time, is_single_choice, requires_proof, sort_order, is_active, created_by)
SELECT NULL, 9, '科普活动', NULL, 'fixed', 1, NULL, 4, 0, 0, 0, 1, 21, 1, 1
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM metrics WHERE name='科普活动' AND is_active=1);

-- 数值修正：文档「参加社会公益性活动（如无偿献血）一次加 1 分，上限 5 分」
UPDATE metrics SET score_value=1.00 WHERE name='公益志愿活动' AND is_active=1 AND score_value=0.5;

-- 班级干部补齐文档 4-(1) 的「其他班委和宿舍长 1 分」「课代表、通信员各 1 分」
UPDATE metrics SET score_config='{"monitor":3,"league":3,"academic":2,"other_class":1,"dorm_leader":1,"course_rep":1,"messenger":1}'
 WHERE name='班级学生干部' AND is_active=1;
