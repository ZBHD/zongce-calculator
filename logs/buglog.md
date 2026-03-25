## v0.0.1
## 2026-03-24 23:21:22

**文件**：`client/src/views/Submission.vue`
**问题**：学生二次提交填报时，前端会先撤回所有 pending 申请再重新提交，导致之前已提交的其他指标记录被覆盖删除
**解决**：提交前仅撤回本次同样选中的同一 metric_id 的 pending 申请，不影响其他已提交项

---

## v0.0.2
## 2026-03-24 23:21:22

**文件**：`client/src/views/Submission.vue`
**问题**：1. 课程平均分（formula 类型）已提交 pending 状态时，二次打开页面仍强制要求重新输入；2. 提交后 avgInput 被清空，下次进入无法看到已填值
**解决**：formula 类型若已有 pending 申请则跳过验证与提交；reset formState 时对已提交指标保留 avgInput 值

---

## v0.0.3
## 2026-03-24 23:21:22

**文件**：`client/src/views/Submission.vue`、数据库 `metrics` 表
**问题**：「满足思想素养6项基础条件」指标名称冗长，且显示上传附件按钮
**解决**：数据库将 id=100 的指标名改为「思想素养基础分」；前端上传区改为 `v-if="formState[m.id]?.checked && m.requires_proof"`，requires_proof=0 的指标不显示上传按钮

---

## v0.0.4
## 2026-03-25 00:12:18

**文件**：`client/src/views/Submission.vue`、`client/src/components/MyApps.vue`、`client/src/components/SimulatePanel.vue`、`client/src/views/Home.vue`、`server/src/controllers/applicationsController.js`
**问题**：
1. 学生干部模块所有子类混在一起，无法区分来源，且无独立单选逻辑
2. 综测填报 checkbox 和 radio 在日/夜模式下不可见
3. 我的申请状态标签无背景色，视觉区分不明显
4. 批量审核通过后 score_approved 为 NULL，导致学生端首页和冲刺模拟页综测得分始终为0
5. 冲刺模拟总分用加权公式计算，与实际规则不符（应直接相加）
6. 冲刺模拟页滚动时左侧得分面板和标题随页面一起滚动
**解决**：
1. 新增 CADRE_GROUPS 定义5个子分组（班级干部、学校学生会、学生社团、志愿服务组织、其他学生组织），每组独立单选，整体上限10分
2. checkbox/radio 统一加 border + background 样式，选中态用 accent 色填充
3. 状态标签改为带背景色 badge，日/夜模式分别配色
4. batchReview 函数同时查询 score_claimed，通过时将 score_approved 设为 score_claimed；并对数据库中历史 NULL 记录执行 UPDATE 补填
5. 将 `a * 0.6 + m * 0.25 + p * 0.15` 改为 `a + m + p`
6. 重构 SimulatePanel 布局，头部和左侧得分面板固定，右侧项目列表独立 `overflow-y: auto` 滚动

---

## v0.0.5
## 2026-03-25 02:48:30

**文件**：`client/src/views/Home.vue`、`client/src/views/Login.vue`、`server/src/controllers/authController.js`、`server/src/routes/auth.js`
**问题**：管理员首页统计卡片下方大片空白，日历格子日期难以辨认，登录动态数据价值低
**解决**：
1. 新增 login_logs 表记录登录IP/UA，后端 authController 登录成功后异步写入，新增 GET /auth/login-logs 接口
2. 管理员首页新增底部两列：左侧三张统计数字卡片（待审核/申诉中/已审批，含彩色竖条+大数字+百分比，点击跳转对应审核Tab），右侧审核日历热力图
3. 日历格子从 aspect-ratio:1 改为 min-height:36px，日期字号从11px升至13px，空占位格透明，有数据格背景色更鲜明
4. 删除上方三条横向状态轨道，改为底部左侧三张卡片（数字+百分比）
5. 管理员侧边栏新增工作时长计时器和随机励志语
6. 修复工作时长文字不可见问题（CSS变量叠加导致几乎透明，改用硬编码rgba颜色）
7. 品牌名/Logo/用户头像/登录页全面视觉升级，标题字体统一Noto Serif SC 24px

---

## v0.0.6
## 2026-03-25 04:18:00

**文件**：`client/src/views/Home.vue`、`client/src/App.vue`、`client/src/views/SemesterManage.vue`、`client/src/views/UserManage.vue`、`client/src/views/MetricsManage.vue`、`client/src/views/Audit.vue`、`client/src/views/Submission.vue`、`client/src/components/MyApps.vue`、`client/src/components/SimulatePanel.vue`、`documents/Animation_effect_htu.md`
**问题**：
1. 管理员首页日历日期数字辨认困难，hover 时显示信息体验差
2. 整站缺乏页面切换和元素入场动效，视觉体验生硬
3. MySQL 因被外网攻击（IP: 64.89.163.93 触发正常关机 + relay log 文件名损坏）导致无法启动，数据库 zongce_db 被删除并留下勒索信息
**解决**：
1. 日历格子 hover 时 scale(1.28) 放大并显示当日条数（含单位「条」），默认只显示日期和热力颜色，空格完全透明
2. 所有页面/组件统一添加 `pageFadeUp` 入场动效（0.38~0.42s，cubic-bezier(0.22,1,0.36,1)，多元素 nth-child 错落延迟），App.vue 添加路由级过渡，Home.vue 子面板切换添加 `<Transition>`，新增 `documents/Animation_effect_htu.md` 动效规范文档
3. 清除损坏的 master-/relay-log- 文件，修复 MySQL 启动；加固安全（bind-address=127.0.0.1，修改 root 密码）；重建 zongce_db，从 test_namelist.xlsx 批量导入 41 名用户（40学生+1管理员）

---
