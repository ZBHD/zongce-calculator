## v0.0.1
## 2026-03-23 23:53:28

**文件**：/etc/nginx/sites-available/zongce
**问题**：上传附件时提示 413 Request Entity Too Large
**解决**：在 Nginx server 块内添加 `client_max_body_size 20m;`，然后执行 `systemctl reload nginx`

---

## v0.0.2
## 2026-03-24 01:00:30

**文件**：server/src/controllers/applicationsController.js、client/src/views/Audit.vue
**问题**：审批通过后 score_approved 全部为 NULL；驳回时前端传 score_approved=0，后端写入 0
**解决**：驳回时前端改为传 undefined，后端驳回时强制写 NULL，通过时回退到 score_claimed；已通过记录通过 SQL 手动补全 score_approved=score_claimed

---

## v0.0.3
## 2026-03-24 01:00:30

**文件**：client/src/components/MyApps.vue、client/src/views/Audit.vue、server/src/controllers/applicationsController.js
**问题**：1. 时间线字段用了 log.remark，实际应为 log.comment；2. 学生端被驳回申请未显示驳回理由；3. 管理员申诉面板未显示申诉理由；4. 申请详情弹窗未显示驳回/申诉理由
**解决**：时间线改用 log.comment，无理由时显示「该用户未提供理由」；驳回申请前显示红色驳回理由（最多50字）；申诉面板前显示黄色申诉理由（最多50字）；详情弹窗新增驳回理由/申诉理由展示区

---

---

## v0.0.5
## 2026-03-24 01:02:29

**文件**：client/src/views/Audit.vue
**问题**：佐证材料、综测排名、成绩排名导出内容为空；exportMaterials 硬编码 `/export/materials/1`，activeSemesterId 硬编码为 1
**解决**：新增 loadActiveSemester() 从 /semesters/active 动态获取学期 id，onMounted 时调用；exportMaterials 和 exportRanking 改为使用 activeSemesterId.value

---
