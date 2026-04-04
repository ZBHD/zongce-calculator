-- 清理数据
SET FOREIGN_KEY_CHECKS=0;
DELETE FROM announcements;
DELETE FROM application_logs;
DELETE FROM appeals;
DELETE FROM applications;
DELETE FROM users;
SET FOREIGN_KEY_CHECKS=1;
-- 重新插入用户
INSERT INTO users (student_id, name, password, role, class_name, is_first_login) VALUES
('20250406401001', '张紫轩', '$2b$10$i0mfyuiWwRHWncTc4Q.JO.M1NIkXvBBmPMQ9MY3U0D2ZSofka6ykO', 'student', '25网络工程1班', 0),
('20250406401002', '张鑫', '$2b$10$3HxVYWA2b/B/5lCrmWoUpOs3SlyV/uMApxY9dU5ZXdd1ynsmQQ5Oi', 'student', '25网络工程1班', 0),
('20250406401003', '胡亚伦', '$2b$10$ZZZiMamrIB9bTo8RXa/.uOMpyk6SEA3hZLwYH0VENhPrSgW3v8Rd2', 'student', '25网络工程1班', 0),
('20250406401004', '崔靖琪', '$2b$10$PndTBEhWSd22NWf6mYy0BODvh6FammD05PTLeN.RbXPX91xxiRb0.', 'student', '25网络工程1班', 0),
('20250406401005', '辛雄斌', '$2b$10$bMmM7BvFbv8NfdRvfUElyuXjBPEcKTeMHbbXW2o/AvvRY9ZXN7kbe', 'student', '25网络工程1班', 0),
('20250406401006', '卢政旭', '$2b$10$yaadnhGN4kvaJlX3r8AqEO2kFi3.0N1g4PxH38GC0wrXkxnbg84e.', 'student', '25网络工程1班', 0),
('20250406401007', '杨潇晗', '$2b$10$eTed4FEVFTmdFnNyfoIrUesyRq50ZE1aXKw92FBrjYVeEhkMBG2uq', 'student', '25网络工程1班', 0),
('20250406401008', '张兴达', '$2b$10$2sYyAdJM1IoJkIfKvLAI5eKYm6c1OC7/dEGNKkSeo4Y3yyBU2zTWW', 'student', '25网络工程1班', 0),
('20250406401009', '豆文杰', '$2b$10$gLxPajH96A5AAkUrnchpx.hOnt8OGGRLr9b0oZFT9.maQ8rEVNTqq', 'student', '25网络工程1班', 0),
('20250406401010', '王钰凯', '$2b$10$CPOzTdpPqUa/TDY6UiuMj.D3W3HaRrcb.4TDQT4yvwZPAjr1T/.Ha', 'student', '25网络工程1班', 0),
('20250406401011', '李天雨', '$2b$10$EmIPU1lFoX8nxAF95NfiEO8GjiKcC.YZVQ2S5BrvcuwSzphW5GFWi', 'student', '25网络工程1班', 0),
('20250406401012', '张秋桃', '$2b$10$AbB4nEykIr2bTP4Z07/Udersi/Fc0LyPUZj/DZhtMdlQ8aNzPF7XC', 'student', '25网络工程1班', 0),
('20250406401013', '时志航', '$2b$10$aju2m7IiPg1vyXJHX69dyOkaZwHnoPlITC3mIoUhJNLSDgiGnL7tm', 'student', '25网络工程1班', 0),
('20250406401014', '韩国斌', '$2b$10$TK5KsEu/WhFjj9.2medvLO2ij2EobrAtSJYZBYPrcii1ikOlmzY8a', 'student', '25网络工程1班', 0),
('20250406401015', '张皓宸', '$2b$10$xeahCuj1SdwecmjQb5uzceUSpJmw9.GrIzIb9e96ElPTad1SZp9cS', 'student', '25网络工程1班', 0),
('20250406401016', '何启凡', '$2b$10$t7DJ26J/aQRZHx.pzNuh3OQYOSMK04PWPK/9ni456LpMdA2HCNWRO', 'student', '25网络工程1班', 0),
('20250406401017', '段海峰', '$2b$10$hYAIT0cIEvq43BS9IGI9AOagcYI7ODnxlBnhZrZuwUN.uOI/3Kipu', 'student', '25网络工程1班', 0),
('20250406401018', '刘紫乐', '$2b$10$mgHpv8h0W798/hLw86K5.OO3QW51hyrnh4ibTDmCloLgpJ5uCfH2q', 'student', '25网络工程1班', 0),
('20250406401019', '穆雪琦', '$2b$10$bZjKuCf5iPlBa3RANRWHQeMuXpXM4qprbiviUly0D2FX5xAXsz4Xq', 'student', '25网络工程1班', 0),
('20250406401020', '刘子琪', '$2b$10$1J6N9ODu3qRv4ehZUTFyduRDLXbAiayfrkpr1mrCr1YyNN/Ro692a', 'student', '25网络工程1班', 0),
('20250406401021', '郜宇天', '$2b$10$ADbQ45lx8g5CA7PZ13Ab7O.7dwQ.Kbof9F.fGFGBqZ030V.U8osj.', 'student', '25网络工程1班', 0),
('20250406401022', '崔子念', '$2b$10$awFJHcTdJfTCAA0ITvZ9V.Eo7gkfn/hvtysbzBfmVq9iF1Nr2AeuG', 'student', '25网络工程1班', 0),
('20250406401023', '罗瑞', '$2b$10$ZF1O.F1OZmmgve1iWCQKhe.uuR4g6D7HtwQUXH/5W8ui0yDIQIfkW', 'student', '25网络工程1班', 0),
('20250406401024', '张靖彤', '$2b$10$bqHbNdnaOdjs.quysDC.TeKykmB9ZoVwaaPgV8UnU5Nrr/F9huznW', 'student', '25网络工程1班', 0),
('20250406401025', '钟志有', '$2b$10$HTOp3BK.HDyjgKFk9v.AiesMres9J02obJNmKuhacr3c5hqQar1v.', 'student', '25网络工程1班', 0),
('20250406401026', '刘涛', '$2b$10$.Gowuw17pYb8cazuSxLsWeF3ozXYC6B4sAgvcYEzDnRA4Z/.vs.eu', 'student', '25网络工程1班', 0),
('20250406401027', '左天润', '$2b$10$OPkE3QspRy7QZ/0vjbH7JOzYs8Gme/A.B8t0HIM4YxRnliB0lKzbi', 'student', '25网络工程1班', 0),
('20250406401028', '王康宁', '$2b$10$sto5VIwBFsTkZbiH0EbfOe0cayq2X0/2Kdmhn5urvruZwCKZJiegG', 'student', '25网络工程1班', 0),
('20250406401029', '成晟', '$2b$10$UcCMv0j4zjEaaSK.Zlmq/OBnPjIMZAjYSgGdUQITpuTgNEHwcmv1.', 'student', '25网络工程1班', 0),
('20250406401030', '赵世有', '$2b$10$Rw1DU6UahogXqEGuaQNuAeoRMP6ZG.ZNpZTDqkaYaMdiUhB5bYVne', 'student', '25网络工程1班', 0),
('20250406401031', '冯禹涵', '$2b$10$GwgMf1NHEym44p2B74ZQde56ywF/kr6mHzWa2BMpCiDeE1.xGupry', 'student', '25网络工程1班', 0),
('20250406401032', '张子轩', '$2b$10$oxf3JmY/4wSBl1mCNrA2IeOu1aY9wSP.1M0RN3brKmS3C/wwJQ0MW', 'student', '25网络工程1班', 0),
('20250406401034', '苏帅朋', '$2b$10$NwAX.vRWaJBSF4mV1w21Xe1Qh.0FEpDxgLkQmy2J4BYOgOEkHBnT6', 'student', '25网络工程1班', 0),
('20250406401035', '王奥森', '$2b$10$Jch.hIFiSA2qF0rmb69o/.pEdH1cP9KFtnGz3y5dAlAqVJDPaCt36', 'student', '25网络工程1班', 0),
('20250406401036', '高熙闰', '$2b$10$1m4i195SyoNC0zfcQk2h2uMPrfkdm6SNPsPNRKOpvIsTBi67KNDNW', 'student', '25网络工程1班', 0),
('20250406401037', '张晨曦', '$2b$10$UTFk23utUJgUFUmkOdWdz.QHzo24OYCwCglXItG3Uor1YT297Tbcy', 'student', '25网络工程1班', 0),
('20250406401038', '杨向涵', '$2b$10$mqMcL1VVJuABwiEAww8vIe6Ch3SkQgC27ZBbpYCRQVvF8RAgVNJfC', 'student', '25网络工程1班', 0),
('20250406401039', '刘存松', '$2b$10$bA6uGy2FPRjoEujntEsOSOeNjLHsZmWFWohksyhSQvFQLc7sZUl.i', 'student', '25网络工程1班', 0),
('20250910402002', '卢文涛', '$2b$10$rgIts/qwJPl5fNoDUlG9s.Mlz8u4RbLnEMzeNAhb8RsLiw41.agje', 'student', '25网络工程1班', 0),
('20250605402043', '房书兰', '$2b$10$Li5tUwgBZ5ceGKPgGyUdv./FF.4O7G8lbzvjdKuduNlxoAstRN.fm', 'student', '25历史学2班', 0),
('admin001', '斯丹康', '$2b$10$GOh57rayInu7SkUYtz5UT.xOBCI9DpO8Qd3zpBp/VT9C1zIm6aaEu', 'admin', '信息工程学院', 0);
