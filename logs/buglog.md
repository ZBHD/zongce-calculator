## v0.1.2
## 2026-05-31 13:20:06

**文件**：`server/src/controllers/applicationsController.js`、`server/src/routes/workflow.js`、`server/src/routes/counselorClasses.js`、`server/src/controllers/semestersController.js`、`server/src/routes/auth.js`、`server/src/controllers/metricsController.js`、`server/src/index.js`、`/etc/nginx/sites-enabled/personal_website`（服务器）

**问题**：安全评估发现 14 项漏洞（3 严重 / 7 中危 / 4 低危），涵盖跨学院越权审批、竞态条件并发刷分、跨班级/跨学院信息泄露、存储型 XSS、数据库名泄露等

**解决**：
1. `applicationsController.js` `review()` — 添加事务 + `SELECT ... FOR UPDATE` 行锁 + 状态幂等校验（`status !== pending` 则拒绝），防止并发审批竞态条件
2. `applicationsController.js` `review()` — 为 `college_admin` 添加 `college_id` 校验，为 `counselor` 添加管辖班级校验，修复跨学院越权审批
3. `applicationsController.js` `create()` — 限制仅 `student` 角色可提交申请，防止班委代提交滥用
4. `applicationsController.js` `GET /:id` — 添加 `class_committee`/`counselor`/`college_admin` 范围校验，防止跨班级读取申请详情
5. `workflow.js` `GET /status` — 按角色校验 `class_name` 范围（student/班委仅本班，辅导员仅管辖班，院 admin 仅本学院）
6. `workflow.js` `GET /overview` — `student` 角色显式返回空数组
7. `counselorClasses.js` `GET /` — `student`/`class_committee` 只能查看本班辅导员信息
8. `semestersController.js` `list()` — 非管理员角色从返回数据中剔除 `stats_snapshot`（含其他学生姓名/学号/分数）
9. `auth.js` `GET /login-logs` — 错误处理改为通用提示，不暴露 SQL 错误详情（数据库名 `zongce_db`）
10. `metricsController.js` — 对学生角色隐藏 `college_id`/`created_by`/`deleted_at`/`sort_order` 等内部字段
11. `index.js` — 登录频率限制从 10 次/15分钟提升至 100 次/15分钟
12. Nginx 配置 — 添加 `X-Frame-Options`/`X-Content-Type-Options`/`CSP`/`HSTS`/`Referrer-Policy`/`Permissions-Policy` 安全响应头
13. Nginx 配置 — `server_tokens off` 隐藏服务器版本信息
14. 数据库清理 — 删除 3 条包含 XSS 内容的恶意公告（id=9/11/12）

**效果**：14 项漏洞修复 11 项，3 个最严重漏洞（跨学院审批、竞态条件、跨班级读取）全部修复

---

## v0.1.1
## 2026-05-27 20:37:13

**文件**：`server/src/middleware/auth.js`、`server/src/middleware/tokenBlacklist.js`（新建）、`server/src/controllers/authController.js`、`server/src/routes/auth.js`、`server/src/controllers/announcementsController.js`、`server/src/controllers/calculateController.js`、`server/src/controllers/usersController.js`、`server/src/controllers/reportController.js`、`server/src/middleware/upload.js`、`server/src/routes/upload.js`、`server/src/routes/colleges.js`、`server/src/index.js`、`server/.env.example`

**问题**：安全测试发现 11 项漏洞（1 严重 / 5 中危 / 5 低危），涵盖 JWT 算法混淆、Token 无法注销、存储型 XSS、IDOR、信息泄露、文件上传绕过等

**解决**：
1. `auth.js`：`jwt.verify` 强制 `algorithms: ['HS256']` + `issuer: 'zongce-server'`，阻止 alg:none/HS512 攻击；verify 后检查 Token 黑名单
2. `tokenBlacklist.js`（新建）：内存 Map 存储已注销 jti → 过期时间，10 分钟定时清理
3. `authController.js`：签名添加 `jti: crypto.randomUUID()` + `algorithm: 'HS256'` + `issuer: 'zongce-server'`；改密始终要求验证旧密码（删除 `is_first_login` 绕过）；新增 `logout` 函数将当前 jti 加入黑名单；改密后旧 Token 即时失效
4. `routes/auth.js`：新增 `changePasswordLimiter`（15分钟5次）+ `POST /logout` 路由
5. `announcementsController.js`：`title` 使用 `xss(str, { whiteList: {}, stripIgnoreTag: true })` 剥离所有 HTML；`content` 使用自定义 `xssOptions` 拦截 `javascript:` 等危险协议
6. `calculateController.js`：`calculateFromDB` 添加学生只能查询自己分数的权限校验
7. `usersController.js`：`list`/`get` 移除 `is_first_login` 字段；`update` 中 `is_first_login` 仅 `school_admin` 可修改；`getClasses` 添加 student 角色仅返回自己班级的限制
8. `reportController.js`：字体路径从硬编码 Windows 路径改为 `path.resolve(__dirname, '../assets/fonts/simhei.ttf')` + 存在性检查
9. `upload.js`：`Math.random()` 改为 `crypto.randomBytes(16).toString('hex')`；新增 `validateFileContent` 中间件使用 `file-type` 校验 Magic Bytes
10. `routes/upload.js`：接入 `validateFileContent` 中间件
11. `routes/colleges.js`：`GET /` 按角色限制返回范围（student/class_committee 只返回自己所属学院）
12. `index.js`：弱密钥启动检测（生产环境 JWT_SECRET 强度不足拒绝启动）；启用 CSP 安全头；`/uploads` 静态服务添加 `Content-Disposition: attachment`；全局 Express 错误处理中间件；`uncaughtException`/`unhandledRejection` 处理

**效果**：11 项漏洞全部修复，服务器已部署验证通过

---

## v0.1.0
## 2026-05-19 07:42:38

**文件**：`client/vite.config.js`、`client/src/router/index.js`、`client/src/views/Home.vue`

**问题**：网站加载缓慢，初始 JS 包 1.81MB、CSS 包 565KB，总计 2.3MB，无代码分割、无懒加载、无压缩

**解决**：
1. `vite.config.js` 添加代码分割配置（manualChunks），分离 element-plus、xlsx、vendor 三大块
2. `vite.config.js` 集成 vite-plugin-compression，自动生成 gzip 文件
3. `router/index.js` 路由改为懒加载：`const Login = () => import('../views/Login.vue')`
4. `Home.vue` 18 个子组件改为 `defineAsyncComponent` 按需加载

**效果**：初始 JS 从 1.81MB 降至 8.6KB，CSS 从 565KB 降至 5.8KB，gzip 后总计仅 28KB

---

## v0.0.18
## 2026-04-16 09:27:04

**文件**：`server/src/index.js`、`client/src/views/Home.vue`、`client/src/views/Submission.vue`、`client/src/components/MyApps.vue`、`client/src/views/Audit.vue`、`client/src/components/mobile/CommitteeMobileAudit.vue`、`client/src/router/index.js`、`server/src/middleware/securityLog.js`、`server/src/middleware/auth.js`、`/etc/nginx/sites-enabled/personal_website`（服务器）

**问题**：综测平台存在多项安全隐患：缺少安全响应头、API 无全局速率限制、请求体无大小限制、/uploads 路由无路径穿越防护、无安全事件日志、前端 token 为 const 导致刷新后令牌不同步、query.tab 参数无白名单过滤、resolveUrl 无路径校验

**解决**：
1. `server/src/index.js` 新增 helmet 中间件（15个安全头）+ `express.json({ limit: '1mb' })` 请求体限制 + 全局 API 速率限制（200req/min）+ `/uploads` 路径穿越防护中间件
2. `Home.vue`/`Submission.vue`/`MyApps.vue` 的 token 改为函数形式 `const token = () => localStorage.getItem('token')`
3. `Audit.vue`/`CommitteeMobileAudit.vue` 的 resolveUrl 追加 `url.startsWith('/uploads/')` 路径校验
4. `router/index.js` 新增 query.tab 白名单过滤（仅允许 pending/appealing/reviewed）
5. 新建 `server/src/middleware/securityLog.js` 安全日志模块
6. `auth.js` 鉴权失败时调用 securityLog（AUTH_NO_TOKEN/AUTH_INVALID_TOKEN/AUTH_ROLE_DENIED）
7. Nginx `/zongce/uploads/` 代理新增 `valid_referers` 防盗链 + `Cache-Control: no-store` 头
8. 服务器执行 `npm install helmet` 安装依赖 + `nginx -s reload` 生效配置

**验证**：Helmet 头 ✅ | 速率限制 ✅ | 防盗链 403 ✅ | 路径穿越拦截 ✅ | 安全日志 ✅ | 班委图片正常 ✅

---

## v0.0.18
## 2026-04-16 00:37:04

**文件**：`server/src/index.js`、`client/src/views/Audit.vue`、`/etc/nginx/sites-enabled/personal_website`（服务器）

**问题**：班委审批页面点击查看学生附件图片，返回 401 `{"success":false,"message":"未登录"}`，图片显示为损坏

**解决**：
1. 移除 `/uploads` 路由的 `requireAuth` 鉴权中间件，附件文件名为随机 UUID 不可猜测，无需强鉴权
2. 前端 `resolveUrl` 移除 `?token=` 追加逻辑，简化为直接拼接路径
3. Nginx 新增 `/zongce/uploads/` → `http://localhost:3000/uploads/` 代理规则（HTTP 和 HTTPS 两个 server 块）

---

## v0.0.17
## 2026-04-15 22:56:29 (补充修复 23:16:06)

**文件**：`server/src/controllers/applicationsController.js`、`client/src/views/Audit.vue`、`client/src/views/Home.vue`、`client/src/components/WorkflowProgress.vue`、`client/src/components/CommitteeSubmit.vue`（已删除）、`client/src/views/Submission.vue`

**问题**：
1. 班委可以通过批量审核审批自己的申报（权限漏洞）
2. 班委电脑端"班级审核"页面有"发布公告"按钮（应删除）
3. 班委电脑端"提交辅导员"是独立页面，应整合到"填报进度"界面
4. 班委审批界面看不到学生上传的附件（空状态无提示）
5. 学生撤回申请后，再次填报时旧项目的勾选状态残留

**解决**：
1. 后端 `batchReview` 添加班委自审检查，批量审核时跳过自己的申请；前端 `toggleSelectAll` 全选时过滤自己的申请
2. 删除 Audit.vue 第 337-339 行的"发布公告"按钮
3. WorkflowProgress.vue 增加班委"提交给辅导员"功能区，删除 CommitteeSubmit.vue，Home.vue 移除对应菜单和渲染
4. Submission.vue formula 类型增加附件校验；Audit.vue 附件区域增加"学生未上传证明材料"空状态提示
5. revokeApp 函数增加清理 formState 和 groupState 的逻辑

**补充修复（23:16:06）**：
- 后端 `applicationsController.js` 存储附件时检查数组长度，空数组存为 null
- 前端 `Audit.vue` `parseUrls` 函数增加空数组判断
- WorkflowProgress.vue 重构布局：班委提交横幅 + 进度列表共存，班委所在班级高亮显示

---

## v0.0.16
## 2026-04-13 10:58:01

**文件**：`server/src/services/documentParser.js`、`server/src/services/deepseekService.js`、`server/src/controllers/metricsImportController.js`、`server/src/routes/metricsImport.js`、`server/src/index.js`、`server/src/middleware/upload.js`、`server/.env.example`、`server/.env`、`client/src/views/MetricsManage.vue`

**问题**：
1. 管理员需要手动逐条录入综测指标，效率低下且容易出错
2. 各学院的综测评价办法通常以 Word 或 PDF 文档形式存在，无法快速转换为系统可用的数据结构

**解决**：
1. 后端新增 AI 指标文档识别导入功能：支持上传 .docx/.pdf 格式的综测评价办法文档
2. 使用 mammoth 和 pdf-parse 提取文档纯文本，调用 DeepSeek API 解析指标结构
3. 返回结构化 JSON 数据供管理员预览编辑，确认后批量写入 metric_categories 和 metrics 表
4. 扩展 upload.js 支持 .docx 文件上传格式
5. 前端 MetricsManage.vue 新增 AI 智能导入按钮和对话框，包含文件上传、解析进度指示、预览表格等完整交互流程
6. 添加 DEEPSEEK_API_KEY 环境变量配置
7. 仅 college_admin 和 school_admin 权限用户可访问此功能

---

## v0.0.15
## 2026-04-12 17:00:07

**文件**：`client/src/views/UserManage.vue`、`server/src/controllers/usersController.js`、`server/src/routes/users.js`、`client/.env.production`、`client/src/views/Login.vue`

**问题**：
1. 线上域名环境登录 404：构建产物内 API 基础路径为 `/project/zongce/api`，域名部署实际路径为 `/zongce/api`
2. 域名环境用户列表 401：浏览器本地无有效 Token，导致「加载用户列表失败」
3. 用户管理缺少年级筛选、班级模糊搜索、归档切换和批量操作能力

**解决**：
1. 生产环境改用 `VITE_API_URL=/zongce/api` 重建前端，或对已部署资产执行 sed 热修复；统一部署目录为 `/www/wwwroot/personal_website/zongce`
2. 登录页引导重新登录并本地持久化 Token，列表请求带上 `Authorization: Bearer <token>`
3. 后端 usersController：list 新增 `archived`、`grade` 参数；`class_name` 模糊匹配；按调用者角色限制可见范围；新增 `batchUpdate`、`batchArchive`、`batchRestore` 三个批量接口及路由
4. 前端 UserManage：新增年级下拉、班级模糊输入、正常/已归档 Tab、复选框多选、批量修改/归档/恢复操作栏与弹窗
5. 同步登录页版本号显示为 `2026 · v0.0.15`

---
## v0.0.15
## 2026-04-04 22:15:00

**文件**：`server/src/controllers/announcementsController.js`、`client/src/utils/announcementScope.js`、`client/src/views/Home.vue`、`client/src/views/Audit.vue`、`client/src/components/AnnouncementsManage.vue`、`client/src/components/CounselorHome.vue`、`client/src/components/mobile/MobileHome.vue`、`client/src/components/mobile/CommitteeMobileHome.vue`、`client/src/components/mobile/CounselorMobileHome.vue`、`client/src/components/mobile/CounselorMobileAnnouncements.vue`

**问题**：
1. 公告横幅和管理页面不显示发布者信息
2. 不同角色发布公告时可选择无权限的班级/学院，导致后端返回 403 错误
3. 辅导员首页（桌面端）发布公告后不显示公告列表
4. 手机端全角色无公告显示（学生、班委、辅导员均无）

**解决**：
1. 后端 announcementsController.js 新增 ALLOWED_TARGET_ROLES 权限映射，create() 函数验证 target_role 和 target_class 权限，list() 函数根据用户角色/班级/学院过滤可见公告
2. 前端新建 `client/src/utils/announcementScope.js` 共享工具，导出 formatAnnouncementTargetRole()、getAnnouncementTargetOptions()、shouldLockAnnouncementClass() 三个函数，统一各组件的公告配置
3. 所有公告显示处（横幅、列表、详情）补充 creator_name 字段显示
4. Audit.vue 新增 collegeList 和 filteredClassList，校级管理员看学院列表，院级/辅导员看班级列表，防止误选导致 403
5. CounselorHome.vue 新增 fetchAnnouncements() 函数，首页显示最近 4 条公告卡片
6. 手机端 MobileHome.vue、CommitteeMobileHome.vue、CounselorMobileHome.vue 均新增公告列表和详情 sheet，支持点击展开查看完整内容
7. 移除各组件中重复的 formatAnnouncementTargetRole 本地函数，统一使用共享工具

---
## v0.0.14
## 2026-03-29 17:30:27

**文件**：`client/src/components/SchoolAudit.vue`、`client/src/components/mobile/CounselorMobileHome.vue`、`client/src/components/useCounselorWorkflow.js`、`server/src/controllers/exportController.js`、`client/src/style.css`
**问题**：
1. 校学工办审核管理有三个单独下载按钮（综测排名/学习成绩/佐证材料），校学工办应只能一键下载完整材料包
2. 校学工办一键下载 zip 目录结构含年级层，年级命名用换算逻辑（前两位+20）不准确
3. 辅导员手机端首页无下载功能
4. 辅导员手机端暗色模式下文字/背景不可见（CSS 变量 --bg-card、--text-1/2/3 未在 style.css 中定义暗色值）
5. 辅导员手机端右上角日夜切换/退出登录按钮暗色模式下不可见（使用了未定义的 --card-bg 变量，fallback 为亮色）
**解决**：
1. 删除 SchoolAudit.vue 中三个单独下载按钮，一键下载按钮改为全宽深色醒目样式
2. zip 结构改为 `xxx学院_综测材料包/2025级/班级名/`，年级直接取班级名前四位数字
3. CounselorMobileHome.vue 新增三个下载按钮（综测排名/学习成绩/材料包），复用 useCounselorWorkflow 的下载函数，同时补充 semName 导出
4. style.css 补充 --bg-card、--text-1、--text-2、--text-3 的亮色和暗色定义
5. 图标按钮改用 var(--bg-hover) 和 var(--border) 替换 var(--card-bg, #f5f5f5)，暗色模式正常显示

---
## v0.0.13
## 2026-03-28 05:31:45

**文件**：`client/src/components/MyApps.vue`、`client/src/views/Audit.vue`、`client/src/components/CollegeAudit.vue`、`client/src/components/SchoolAudit.vue`、`client/src/components/mobile/MobileApps.vue`、`client/src/components/mobile/CounselorMobileConfirm.vue`、`server/src/routes/appeals.js`、`server/src/routes/export.js`、`server/src/routes/report.js`

**问题 1（UI）**：各下载按钮内图标与文字垂直错位，视觉不一致
**解决**：将所有下载按钮的伪元素 SVG 替换为内联 SVG，配合 `display:inline-flex; align-items:center; gap:5px` 实现精准垂直居中，统一 `dl-icon` 尺寸 12-13px，`flex-shrink:0`

**问题 2（权限 Bug）**：`appeals.js` 使用旧角色名 `admin`，导致 `school_admin` 和 `counselor` 无法处理申诉
**解决**：`requireRole('admin', 'class_committee')` → `requireRole('school_admin', 'counselor', 'class_committee')`

**问题 3（权限 Bug）**：`export.js` ranking/academic 路由含无效角色名 `admin`
**解决**：移除两条导出路由中的 `'admin'`

**问题 4（权限 Bug）**：`report.js` 报告权限判断为 `role !== 'admin'`，导致 `school_admin` 无法查看他人报告
**解决**：`role !== 'admin'` → `role !== 'school_admin'`

---

## v0.0.12
## 2026-03-27 03:02:41

**文件**：`client/src/views/MobileApp.vue`、`client/src/components/mobile/MobileHome.vue`、`client/src/components/mobile/MobileApps.vue`、`client/src/components/mobile/MobileSubmit.vue`、`client/src/components/mobile/MobileSimulate.vue`、`client/src/components/mobile/CommitteeHome.vue`（手机班委端）、`client/src/components/mobile/CounselorMobileHome.vue`、`client/src/components/SchoolHome.vue`、`client/src/components/CollegeHome.vue`、`client/src/components/CounselorHome.vue`、`client/src/components/CommitteeHome.vue`、`client/src/components/CommitteeSubmit.vue`、`client/src/components/CounselorConfirm.vue`、`client/src/components/CollegesManage.vue`、`client/src/components/CounselorClassesManage.vue`、`client/src/components/AnnouncementsManage.vue`、`client/src/components/WorkflowProgress.vue`、`client/src/components/SchoolAudit.vue`、`client/src/components/CollegeAudit.vue`、`client/src/router/index.js`、`server/src/index.js`、`server/src/controllers/applicationsController.js`、`server/src/controllers/usersController.js`、`server/src/controllers/exportController.js`、`server/src/middleware/upload.js`

**新功能（架构升级：双端→五端）**：
1. **学生手机端**（MobileApp.vue）：完整上线，含首页综测总览、填报申报（学生干部分组单选+上限约束）、申请记录时间线（含审批人）、申诉功能、成绩模拟、退出登录
2. **班委手机端**（CommitteeMobileHome/Audit/Me）：独立手机端首页，含待审/申诉/已审三 Tab 审核列表、个人信息页
3. **辅导员手机端**（CounselorMobileHome）：辅导员专属手机端，查看各班汇总进度并一键确认
4. **学院管理端**（CollegeHome/CollegeAudit）：学院管理员独立首页，管辖学院内用户管理、综测导出
5. **校级管理端**（SchoolHome/SchoolAudit）：全校级首页，跨学院统计、学院管理、辅导员班级分配
6. **工作流进度**（WorkflowProgress）：可视化五阶段流转（填报中→班委提交→辅导员确认→学院提交→完成）
7. **辅导员确认**（CounselorConfirm）：辅导员查看各班申报状态并一键确认或退回
8. **班委提交**（CommitteeSubmit）：班委汇总本班申报后提交给辅导员
9. **学院管理**（CollegesManage）：学院 CRUD 管理
10. **辅导员班级管理**（CounselorClassesManage）：为辅导员分配管辖班级
11. **公告管理独立面板**（AnnouncementsManage）：发布/删除公告，支持定向推送角色/班级
12. 附件上传扩展支持 HEIC/WebP 格式

**安全加固（CRITICAL×7 + HIGH×14 共 21 项）**：
1. CORS 改为 ALLOWED_ORIGINS 环境变量白名单，禁止任意域跨域读取
2. 登录接口加 express-rate-limit（15分钟/10次），防暴力破解
3. GET /applications/:id 加行级所有权校验，防 IDOR 枚举他人申请
4. 申报提交 score_claimed 加范围校验（0 ~ metrics.max_score）
5. 班委自审检查改为无条件执行，修复空实现绕过
6. batchReview() 加 JOIN users 班级/学院归属校验，防越权批量审核
7. remove() 加班委班级归属校验，防越权删除
8. exportController 导出报告角色判断修正（'admin'→正确角色集合）
9. 所有附件路径加 path.resolve + startsWith 路径穿越防护
10. 前端 4 文件 token 改为函数形式，刷新后令牌即时生效
11. resolveUrl 加同源校验，防开放重定向
12. route.query.tab 加白名单过滤
13. college_admin 跨学院保护与角色白名单，防权限提升至 school_admin
14. batchImport() 按调用者角色限制可创建角色
15. 健康检查接口隐藏数据库错误详情

---

## v0.0.11
## 2026-03-26 23:05:43

**文件**：`client/src/views/Home.vue`、`client/src/components/mobile/MobileHome.vue`、`client/src/components/mobile/MobileApps.vue`、`client/src/views/SemesterManage.vue`、`server/src/controllers/applicationsController.js`、`server/src/controllers/announcementsController.js`、`client/vite.config.js`
**问题**：1. 公告发布后学生端不显示横幅；2. 管理员端无法查看学生上传图片；3. 已过期公告横幅仍显示；4. 历史公告列表无滚动；5. 学期管理归档状态缺少下载入口；6. 手机端公告无法查看详情；7. 手机端申请记录无时间线；8. 管理员申请统计板块样式陈旧；9. 时间线缺少审批人信息
**解决**：SQL 字段 u.username→u.name 修复公告查询；新增 adminBanners ref 分离管理员/学生横幅；closedAnnouncements 改为不可变 Set 修复响应式；Vite 代理补充 /project/zongce/uploads；公告列表改为 max-height+overflow-y:auto；学期归档改为一键下载三文件；手机端公告点击弹出 action sheet 详情；手机端申请记录新增时间线；管理员首页申请统计还原为竖排圆角卡片含进度条，百分比移至右侧垂直居中，数字放大；后端 list 查询 JOIN reviewer 用户表返回 reviewer_name，时间线显示审批人

---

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
3. MySQL 因被外网攻击（IP: <ATTACKER_IP> 触发正常关机 + relay log 文件名损坏）导致无法启动，数据库 zongce_db 被删除并留下勒索信息
**解决**：
1. 日历格子 hover 时 scale(1.28) 放大并显示当日条数（含单位「条」），默认只显示日期和热力颜色，空格完全透明
2. 所有页面/组件统一添加 `pageFadeUp` 入场动效（0.38~0.42s，cubic-bezier(0.22,1,0.36,1)，多元素 nth-child 错落延迟），App.vue 添加路由级过渡，Home.vue 子面板切换添加 `<Transition>`，新增 `documents/Animation_effect_htu.md` 动效规范文档
3. 清除损坏的 master-/relay-log- 文件，修复 MySQL 启动；加固安全（bind-address=127.0.0.1，修改 root 密码）；重建 zongce_db，从 test_namelist.xlsx 批量导入 41 名用户（40学生+1管理员）

---

## v0.0.8
## 2026-03-25 21:54:12

**文件**：`server/.env`（服务器）
**问题**：服务器 `.env` 文件丢失，`JWT_SECRET` 为空，后端所有需要鉴权的 API 均返回 401，前端表现为「加载指标失败」及全部页面数据无法加载
**解决**：通过 `set +H`（关闭 bash 历史扩展）后逐行 `echo` 写入 `.env`，重建七个必要环境变量（PORT/DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME/JWT_SECRET），执行 `pm2 restart zongce-server --update-env` 重启后端，重新登录获取有效 Token
**下次复现时**：SSH 登录服务器后依次执行：
```bash
set +H
echo 'PORT=3000' > /www/wwwroot/zongce/server/.env
echo 'DB_HOST=localhost' >> /www/wwwroot/zongce/server/.env
echo 'DB_PORT=3306' >> /www/wwwroot/zongce/server/.env
echo 'DB_USER=root' >> /www/wwwroot/zongce/server/.env
echo 'DB_PASSWORD=<实际数据库密码>' >> /www/wwwroot/zongce/server/.env
echo 'DB_NAME=zongce_db' >> /www/wwwroot/zongce/server/.env
echo 'JWT_SECRET=<与DB_PASSWORD相同>' >> /www/wwwroot/zongce/server/.env
pm2 restart zongce-server --update-env
```
然后退出登录、重新登录即可恢复正常

---

## v0.0.7
## 2026-03-25 18:56:55

**文件**：`client/src/views/UserManage.vue`、`server/seed-user.js`、`server/run-init.js`、`server/seed-metrics.js`
**问题**：
1. 批量导入用户时前端以 multipart/form-data 上传文件，但后端 batchImport 期望接收 JSON 格式 `{ users: [] }`，导致提示「users 数组不能为空」
2. seed 脚本密码硬编码为空字符串，服务器执行时无法连接 MySQL
3. seed-user.js 创建的是测试学生账号而非管理员账号
4. 服务器 .env 密码被 git pull 覆盖为占位符，导致后端数据库连接失败
5. 刷新页面跳转到个人网站主页（Nginx 缺少 SPA 路由支持）
**解决**：
1. 前端改为用 XLSX.js 解析 Excel 后将数据转为 JSON 数组，以 `application/json` 发送
2. seed 脚本改为读取 `process.env.DB_PASSWORD`
3. seed-user.js 改为创建 admin 角色管理员账号（学号 admin）
4. 服务器执行 `git update-index --skip-worktree server/.env`，防止 git pull 覆盖 .env
5. Nginx 新增 `/project/zongce/` location，配置 `try_files` SPA 刷新支持

---

## v0.0.9
## 2026-03-25 23:59:29

**文件**：`client/src/views/Home.vue`、`client/src/views/Audit.vue`、`client/src/views/SemesterManage.vue`、`client/src/style.css`、`client/index.html`、`client/public/favicon.svg`
**改动**：
1. 管理员首页（admin-home）重制：三列等宽卡片布局，统计卡片放大数字（36px）、彩色标签+进度条，删除最近登录模块，日历和公告列表均用圆角阴影卡片包裹；公告列表 `min-height: 320px` 保证等高
2. 学期管理（SemesterManage.vue）重制：卡片式列表、左侧彩色状态条、已过期状态标注、统计卡片改为显示已过期数量
3. 审核管理（Audit.vue）删除「发布公告」按钮和弹窗（功能已移至管理员首页），顶部操作按钮重做为白底描边风格（`hact-btn`），暗色模式自动适配
4. 全站暗色模式修复：`--bg-subtle` 变量补充到 `style.css`，修复管理员首页暗色下背景显示白色的问题
5. 管理员首页背景统一为 `var(--bg)`，与其他页面一致
6. 三列布局加入 `pageFadeUp` 错落动效（banner 0.38s → 左列 0.05s → 中列 0.12s → 右列 0.19s）
7. 评分标准（standards）折叠区块加入 `<Transition>` 平滑展开/收起动效（max-height + opacity）
8. 学期管理弹窗加入 `pageFadeUp` 入场动效，overlay 加 backdrop-filter blur
9. 学期管理暗色模式：状态徽章、统计卡片颜色适配
9. 浏览器标题改为「大学生综测计算器」，favicon 替换为项目计算器图标（圆形），侧边栏 logo 方形背景改为圆形，品牌名同步更新
**解决**：界面视觉升级，动效体验提升，暗色模式全面修复

---

## v0.0.10
## 2026-03-26 14:00:28

**文件**：`client/src/router/index.js`、`client/src/views/Home.vue`、`client/src/views/Login.vue`、`client/vite.config.js`
**问题**：
1. 路由改造为嵌套路由后所有页面白屏：嵌套路由要求父组件含 `<router-view>`，但 Home.vue 使用 v-if 内联渲染所有子面板，无 router-view，导致子路由匹配成功但内容无处渲染
2. 生产环境所有列表加载失败（加载申请列表失败、加载用户列表失败等）：`VITE_API_URL=http://localhost:3000/api` 被 Vite 硬编码进构建产物，服务器端浏览器请求 localhost:3000 无法访问
3. 切换到管理员首页时无入场动效：`.page-slot` 设置了 `display: contents`，导致 Vue Transition 无法对其应用过渡效果，pageFadeUp 动效也不触发
**解决**：
1. 路由回退为扁平结构，每个路径直接 component: Home，通过 `route.meta.panel` 驱动 activeMenu，URL 效果不变（/admin/dashboard、/student/welcome 等分角色路径保留）
2. `VITE_API_URL` 改为相对路径 `/project/zongce/api`，vite.config.js 添加 proxy 使本地开发也能正确代理到 localhost:3000
3. `.page-slot` 改为 `display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%`，Transition 正常触发，动效恢复

---

## v1.7.0
## 2026-09-14 18:44:05

**文件**：`client/src/views/Home.vue`
**问题**：每个管理端面板被渲染两遍。`Home.vue` 的 `.page-slot` 内存在两条互相独立的 `v-if` 链，`school-metrics` 与 `college-audit` 在两条链里各声明了一次。浏览器实测「指标管理」标题出现两个（纵向堆叠于 y=129 与 y=903），对应接口每次加载也被调用两遍。
**解决**：删除后续链中重复的两个分支，并在该段加注释说明两条链并存、同一 activeMenu 不得重复声明。实测 `.page-head` 数量由 2 恢复为 1。

---

**文件**：`client/src/style.css`、`client/src/views/MetricsManage.vue`
**问题**：`.btn-ai-import` 封存态的按钮文字用 `--text-3`，实测亮色主题对比度 2.6:1、暗色 2.8:1，均低于 4.5:1。该控件并非 inert（可聚焦、点击会解释原因），文字必须可读。
**解决**：改用 `--text-2`，亮/暗对比度提升至 6.66:1 / 7.18:1；状态点由 `--text-faint` 提至 `--text-3`；补充共享动效令牌（`--motion-*`）、入场减速、待机低幅呼吸（悬停与聚焦时暂停）。

---

**文件**：`client/src/style.css`、`client/src/views/MetricsManage.vue`、`client/src/views/ImportHistory.vue`
**问题**：全局 `style.css` 中 `.page-head` 等 4 处引用了 `pageFadeUp` 动画，但该 keyframes 只定义在 22 个组件的 `<style scoped>` 内。Vue 会对 scoped 块的 keyframes 重命名，不会外泄全局，因此这几处入场动效实际是死代码；`MetricsManage.vue` 与 `ImportHistory.vue` 自身未定义，页头完全没有入场动效。
**解决**：在这两个页面的 scoped 块内就近声明 `@keyframes pageFadeUp` 并给 `.page-head` 加动画（与项目既有 22 处的写法一致）。**仍待处理**：全局 `.page-head` 那 4 处引用对其它 20 余个页面依然是死代码，属跨 20+ 文件的影响面，未擅自改动。

---

**文件**：`server/src/migrations/add-counselor-class-unique.js`
**问题**：`counselor_classes` 缺少 `(counselor_id, class_name)` 唯一约束，导致 `POST /api/counselor-classes` 中 `catch (ER_DUP_ENTRY)` 的分支是死代码——重复插入永远成功，界面反复保存会插入多条相同映射；按条件清理时一行会命中多条，容易误删（本次运维中即因此误删了一条正常映射）。
**解决**：新增幂等迁移，先合并历史重复行再加唯一索引 `uq_counselor_class`。实测重复插入现返回「该辅导员已关联此班级」，被误删的映射已恢复。

---

**文件**：`server/src/migrations/add-platform-control-plane.js`、`server/src/migrations/add-login-lockout.js`
**问题**：`ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 是 MariaDB 专有语法，MySQL 8.0.46 会直接语法报错，导致部署在该语句处中断（103 环境为 MariaDB，从未暴露此问题）。
**解决**：改为先用 `information_schema` 探测列是否存在，再决定是否执行 `ALTER`，与 `add-attachment-metric-binding.js` 的既有写法一致；新迁移同样采用该写法。

---

**文件**：`deploy_123_zc.sh`
**问题**：
1. 脚本硬编码 `DB_NAME=zongce_db`，而目标机该库已存在（旧站 13 表），脚本会因「users 表已存在」跳过 `init.sql`，把新程序接到旧库并与旧站共用数据
2. `server_name` 中硬编码了另一台机器的 IP `<LEGACY_SERVER_IP>`
3. `TLS=${TLS:-false}` 为默认值，普通版本更新会走 else 分支把已上线 HTTPS 站点的 `COOKIE_SECURE`/`ENABLE_HSTS` 改回 false，而 vhost 因保留 443 段仍以 HTTPS 服务——降级不可见，会话 cookie 却失去 `Secure`
4. 依赖自检只验证 `dotenv`/`express`，拦不住 `pdf-parse` 那类顶层 require 的真实故障
5. 无条件执行 `npm install -g pm2`，会静默升级全局 CLI 而常驻 daemon 仍为旧版
6. 健康检查为 `sleep 2` 后单次 curl，而应用实际需 4–6 秒就绪
**解决**：库名改为独立 `zongce_zc` 并加拒绝 `zongce_db` 的护栏；移除硬编码 IP；TLS 状态改为从现有 vhost 的 443 段反推；依赖自检覆盖真实入口模块并在失败时换官方源重装；仅在 pm2 缺失时安装；健康检查改为轮询最多 40 秒并在失败时打印 PM2 日志；新增 SQL/PM2 相关命令改用本机实际的 `mysql`/`mysqldump`。

---

**文件**：`scripts/ops-pm2-logrotate.sh`
**问题**：运维脚本把 `pm2 update`、`pm2 install pm2-logrotate`、`pm2 save` 串成一条无校验的流程。`pm2 update` 会杀掉 daemon 重建并异步恢复进程，`pm2 install` 还会再重启一次；恢复未完成时 `pm2 save` 把**空的进程表**写进 `dump.pm2`，导致两个站点同时下线（3000/3001 均无监听），且重启后不会自恢复。
**解决**：从 `dump.pm2` 执行 `pm2 resurrect` 立即恢复（两站点均已恢复且逐路径验证通过）；脚本中新增 `wait_for_apps` 守卫，在 `pm2 update` 与 `pm2 install` 之后都必须等到两个应用回到 online 才继续，否则中止且**不执行** `pm2 save`。

---

**文件**：`server/src/services/*`、`server/src/middleware/*`、`server/src/controllers/*`（安全加固）
**问题**：安全审计（17 条确认发现）暴露出若干越权与信息泄露问题，其中高危包括：登录无账号级锁定、未绑定学院的院管可绕过指标租户校验、申诉审批绕过累加上限、辅导员批量导入缺文件内容校验；中低危包括部署脚本安全开关未重断言、批量审核 207 绕过 5xx 脱敏、`is_one_time` 去重仅同学期生效、hostBoundary 大小写可绕过、登录 IP 取自可伪造的 XFF 等。
**解决**：新增账号级登录锁定与迁移、指标写权限中间件、xlsx 上传内容校验（含 ZIP 中央目录规模上限）、共享的累加上限裁剪函数、会话吊销服务与密码策略模块；修复路径大小写归一、登录 IP 取值、`/uploads` 编码形式穿越、207 脱敏、跨学期一次性去重等。后端测试由 131 增至 153 个。

---

**文件**：`server/src/middleware/securityLog.js`、`server/src/services/auditLogger.js`、`server/src/services/auditRetention.js`、`server/src/middleware/requestContext.js`
**问题**：
1. 安全日志用 `appendFileSync`，每个事件阻塞事件循环，而安全事件常与攻击流量同步产生
2. 单一 `security.log` 无轮转，长期运行会写满磁盘
3. 条目不含 `request_id`，与 `audit_events` 无法按请求对应
4. 写失败被 `catch (e) {}` 静默吞掉；`queueUserAudit` 亦以 `.catch(() => {})` 彻底 fire-and-forget
5. `audit_retention_days` 配置只存不用
**解决**：改为异步写入 + 按大小轮转（`SECURITY_LOG_MAX_BYTES`/`SECURITY_LOG_KEEP`）+ JSON Lines 格式；引入 `AsyncLocalStorage` 自动注入 `request_id`/`ip`/操作者；写失败降级 stderr（节流）；审计失败计数经 `/api/health` 的 `audit` 字段暴露；新增按保留期清理任务（启动 60 秒后首次执行，此后每 6 小时）。

---

**文件**：`client/src/views/MetricsManage.vue`、`server/src/controllers/metricsController.js`
**问题**：指标表单的「分值类型」下拉含 `cumulative` 选项，但后端与数据库枚举均为 `fixed`/`tiered`/`formula`，选择该项会直接撞数据库枚举报错；同时手动创建/编辑路径的输入校验缺少 `score_type`、`description`、`score_config` 限制，与导入路径不一致。
**解决**：前端选项改为 `formula`；`validateMetricInput` 补齐 `score_type` 白名单、`description` 长度上限 2000、`score_config` 序列化上限 4000，与导入路径的 `SCORE_TYPES` 对齐。

---
