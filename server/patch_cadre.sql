-- 补种学生干部分类（category_id=23）缺失的5条指标
-- 课代表/通信员
INSERT IGNORE INTO metrics (category_id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
VALUES (23, '课代表/通信员', 'fixed', 0.50, NULL, 10.00, 0, 0, 0, 9);
-- 学院社团干事
INSERT IGNORE INTO metrics (category_id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
VALUES (23, '学院社团干事', 'fixed', 1.00, NULL, 10.00, 0, 0, 0, 13);
-- 学校干部（部长及以上）
INSERT IGNORE INTO metrics (category_id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
VALUES (23, '学校干部（部长及以上）', 'fixed', 5.00, NULL, 10.00, 0, 0, 0, 14);
-- 学校干部（委员）
INSERT IGNORE INTO metrics (category_id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
VALUES (23, '学校干部（委员）', 'fixed', 3.00, NULL, 10.00, 0, 0, 0, 15);
-- 学生社团负责人
INSERT IGNORE INTO metrics (category_id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order)
VALUES (23, '学生社团负责人', 'fixed', 3.00, NULL, 10.00, 0, 0, 0, 16);
