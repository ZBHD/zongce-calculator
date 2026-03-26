# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Always Follow

- **涉及到前端修改、设计、重置类型任务时，必须先调用 `frontend-design` 插件**，再进行任何代码改动。触发条件包括但不限于：修改 `.vue` 文件的模板或样式部分、调整页面布局、重新设计 UI 组件、新增页面或面板、修改配色/字体/间距等视觉属性、添加或调整动效。纯后端逻辑、API、数据库、配置文件的改动不需要。**此规则不可跳过，无论改动大小。**
- **所有新页面和页面内主要区块必须加入入场动效**，使用以下标准模式：
  ```css
  @keyframes pageFadeUp {
    from { opacity: 0; transform: translateY(14px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  /* 页头区块 */
  .page-head  { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
  /* 主内容区块，延迟略长制造错落感 */
  .main-block { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
  /* 多个并列子元素用 nth-child 错落 */
  .card:nth-child(1) { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.05s both; }
  .card:nth-child(2) { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.12s both; }
  .card:nth-child(3) { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.19s both; }
  ```
  关键参数：`animation-fill-mode: both`（防止延迟期间闪烁）、缓动函数 `cubic-bezier(0.22,1,0.36,1)`（自然减速）、translateY 12-16px（幅度克制）。hover 微交互用 `transition: transform 0.15s ease`。
  **详细规范参照：`D:\personal_website\zongce-calculator_stable_version\documents\Animation_effect_htu.md`，有需要时更新该文件。**
- **与用户沟通时永远使用简体中文** — 无论讨论代码、需求还是其他任何话题，回复一律使用简体中文。
- **每次修复 bug 并编辑文件后，必须主动将修复记录追加到 `D:\personal_website\zongce-calculator_stable_version\logs\buglog.md`**，但须等用户确认 bug 已修复后再写入，格式如下：
  ```
  ## v{大版本}.{小版本}.{补丁}
  ## {北京时间 YYYY-MM-DD HH:MM:SS}

  **文件**：{修改的文件路径}
  **问题**：{bug 描述}
  **解决**：{解决方法}

  ---
  ```
  北京时间命令：`date -u '+%Y-%m-%d %H:%M:%S' | awk '{split($2,t,":"); h=(t[1]+8)%24; printf "%s %02d:%s:%s\n", $1, h, t[2], t[3]}'`
- **版本号规则**：格式为 `v{大版本}.{小版本}.{补丁}`
  - **补丁**：每次 bug 修复或小改动 +1，**同一周内只累加不归零**（如 v0.0.9 之后是 v0.0.10）
  - **小版本**：每周一 +1，补丁重置为 0；从 0 起，到 9 后下一个周一进位（小版本归 0，大版本 +1）
  - **大版本**：小版本由 9 升到 0 时 +1
  - 判断是否周一：`date -u '+%u'` 返回 1 即为周一
  - 项目起始版本：`v0.0.1`（2026-03-24 所在周为第 0 周）
  - **每次更新版本号时，同步修改 `client/src/views/Login.vue` 中的版本号显示**（`year-badge` div，格式：`2026 · vX.X.X`）
- **新增功能时**，理解功能内容后自动更新 `D:\personal_website\zongce-calculator_stable_version\README.md` 的功能介绍部分，在对应功能描述后标注版本号，格式如：`查看申请记录 *(v0.1.0)`*
- **用户说「commit 一下」时**，按以下规则处理：
  - **判断类型**：区分本次改动是 bug 修复还是新功能开发
  - **bug 修复**：递增补丁版本号，写入 `logs/buglog.md`，更新 `README.md` 对应功能描述后的版本标注，同步修改 `Login.vue` 版本号，然后 commit
  - **新功能开发**：递增适当版本号，更新 `README.md` 功能简介、版本记录、更新日志（新增条目并标注版本号），同步修改 `Login.vue` 版本号，然后 commit
  - **混合改动**（同时含 bug 修复和新功能）：分别处理，更新 `README.md` 功能简介、版本记录、更新日志（新增条目并标注版本号），同步修改 `Login.vue` 版本号，版本号只递增一次，在该版本中同时记录开发与bug修复
- **部署方式**：通过以下流程部署：
  1. 本地修改完成后，`git add` + `git commit` + `git push` 推送到 GitHub
  2. SSH 登录服务器后执行 `bash /www/wwwroot/zongce/deploy.sh`（脚本自动 pull、强制重写 .env、build、复制前端、重启后端）
  3. **禁止用 scp 直接传文件**，统一走 git 流程
  4. **前端部署目录**：`/www/wwwroot/personal_website/project/zongce/`（由 deploy.sh 自动复制）
  5. **Nginx 配置**：`/etc/nginx/sites-enabled/personal_website`，`/project/zongce/` location 已配置 SPA 刷新支持
  6. **deploy.sh 设计原则**：脚本存于服务器 `/www/wwwroot/zongce/deploy.sh`，不提交到 git（含明文密码）。每次部署在 git pull 之后立即强制重写 `.env`，彻底避免 git stash 还原占位符导致数据库连接失败（ER_ACCESS_DENIED_ERROR）
  7. **验证部署成功**：`pm2 logs zongce-server --lines 5 --nostream` 确认 out.log 有「服务器运行在」，error.log 中若有 ER_ACCESS_DENIED_ERROR 需看时间戳，若是历史记录则不影响当前运行

## Development Commands

### 前端（client/）
```bash
cd client
npm install       # 安装依赖
npm run dev       # 本地开发服务（默认 http://localhost:5173）
npm run build     # 打包生产版本到 client/dist/
npm run preview   # 预览构建产物
```

### 后端（server/）
```bash
cd server
npm install       # 安装依赖
npm run dev       # 开发模式（nodemon 热重载）
npm start         # 生产启动（node src/index.js）
```

### 数据库初始化
```bash
cd server
node run-init.js       # 初始化表结构
node seed-metrics.js   # 写入指标种子数据
node seed-user.js      # 写入初始用户
```

### 环境变量
- `client/.env`：`VITE_API_URL=http://localhost:3000/api`（参考 `.env.example`）
- `server/.env`：`PORT`、`DB_HOST`、`DB_PORT`、`DB_USER`、`DB_PASSWORD`、`DB_NAME`、`JWT_SECRET`（参考 `.env.example`）

## Project Overview

**综测计算器 (Zongce Calculator)** is a web/mini-program application for automating the student comprehensive quality evaluation (综合测评, 综测) process at Chinese universities. The project targets the School of Information Engineering at Handan University (邯郸学院信息工程学院) as the initial pilot, with plans to expand to other universities.

The core problem: current solutions (Excel templates, single-machine mini-programs, rigid school ERP modules) all have critical gaps. No existing product simultaneously supports no-code custom rule configuration, full-process online management, and lightweight deployment.

## Code Architecture

### 技术栈
- **前端**：Vue 3.5 + Vite 8 + vue-router 4 + Element Plus 2.13 + Axios
- **后端**：Node.js + Express 4.18（CommonJS）+ MySQL2（连接池）
- **数据库**：MariaDB 10.4，库名 `zongce_db`
- **鉴权**：JWT（`jsonwebtoken`），Token 存 `localStorage`，请求头 `Authorization: Bearer <token>`
- **文件上传**：multer，存于 `server/uploads/`，通过 `/uploads` 静态路由访问

### 目录结构
```
zongce-calculator_stable_version/
├── client/src/
│   ├── main.js              # 入口：Vue + ElementPlus + Router
│   ├── router/index.js      # 路由表与导航守卫
│   ├── views/
│   │   ├── Login.vue        # 登录（含版本号 year-badge）
│   │   ├── Home.vue         # 首页（综测得分）
│   │   ├── Submission.vue   # 学生填报申报
│   │   ├── Audit.vue        # 审核页（admin/committee）
│   │   ├── UserManage.vue   # 用户管理
│   │   ├── MetricsManage.vue# 指标管理
│   │   └── SemesterManage.vue
│   └── components/
│       ├── MyApps.vue       # 我的申报记录
│       └── SimulatePanel.vue# 成绩模拟
└── server/src/
    ├── index.js             # Express 入口，注册所有路由
    ├── config/db.js         # MySQL 连接池
    ├── middleware/
    │   ├── auth.js          # requireAuth / requireRole 中间件
    │   └── upload.js        # multer 配置
    └── routes/              # 各模块路由（见下方 API 汇总）
```

### 角色体系
三级角色：`student` / `class_committee` / `admin`。JWT payload 含 `{ id, student_id, role }`。路由守卫中 admin 权限判断同时接受 `admin` 和 `class_committee`。

### API 路由汇总（`/api` 前缀）
| 模块 | 路由文件 | 说明 |
|------|----------|------|
| 认证 | `routes/auth.js` | 登录/登出/获取当前用户/改密码 |
| 用户 | `routes/users.js` | CRUD + 批量导入 |
| 指标 | `routes/metrics.js` | 指标树 CRUD（fixed/tiered 两种计分类型）|
| 申报 | `routes/applications.js` | 学生提交/查询/审核/批量审核/Excel 排名导出 |
| 申诉 | `routes/appeals.js` | 申诉发起与处理 |
| 学期 | `routes/semesters.js` | 创建/激活/归档 |
| 草稿 | `routes/drafts.js` | 草稿保存/读取 |
| 上传 | `routes/upload.js` | 附件上传 |
| 计算 | `routes/calculate.js` | 综测分数计算 |
| 公告 | `routes/announcements.js` | 公告 CRUD |
| 报告 | `routes/report.js` | PDF/Excel 报告生成 |

### 前端注意事项
- **没有独立的 `api/` 层**，axios 调用分散在各 view 组件内
- API 基础 URL 通过 `import.meta.env.VITE_API_URL` 读取，**不能在模板中直接使用 `import.meta.env`**，需在 `<script>` 中赋值后传入
- `client/src/views/Login.vue` 的 `year-badge` div 存放版本号，格式 `2026 · vX.X.X`

### 数据库关键表
| 表 | 说明 |
|----|------|
| `users` | 用户，含 bcrypt 密码、`is_first_login` 标志 |
| `semesters` | 学期，`is_active` 唯一激活，`is_archived` 归档 |
| `metric_categories` | 指标一/二级分类 |
| `metrics` | 指标项，`score_type`: fixed/tiered，含 `max_score`、`is_deduction`、`is_one_time` |
| `applications` | 申报记录，含状态流转与 `appeal_count` |
| `application_logs` | 申报操作时间轴 |

## Agent Role Flow (角色流程)

角色流程优化，极简 4 岗闭环链路，砍掉冗余轮次与重复沟通，全程仅 3 个核心执行阶段，适配个人/小团队。

### 文档生成规范

所有文档均生成至 `D:\personal_website\zongce-calculator_stable_version\logs` 目录，文件名格式：`{文档类型}_{日}_{月}_{年}_{时}_{分}_log{N}.md`（如 `CHANGELOG_23_3_26_11_29_log1.md`），`log{N}` 按生成顺序递增。**时间均使用北京时间（UTC+8）**。若 `logs` 目录不存在则先创建。

### 整体流程总览

用户触发启动 → 产品设计定需求与规范 → 前后端并行开发落地 → 项目收尾审计闭环，全程单轮完成对应职责，无多余对话轮次。

### 分角色流程详情


| 角色                      | 职责                                                                                          | 产出                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **产品设计经理** (流程起点，用户驱动)  | 由用户指令触发，单轮完成「创新提案 + 产品设计」全流程：先输出至少 3 个创新点，经用户审核确认后，直接完成模板表结构设计、RESTful API 定义、前端 TS 类型声明    | `logs/INNOVATION_PROPOSAL_..._log{N}.md`、`server/API.md`、`client/src/api/types.ts` |
| **后端开发工程师** (并行开发)      | 产品设计审核通过后启动，单轮完成「后端开发 + 测试」全流程：基于 API 文档完成数据库模型、接口逻辑、核心业务开发，同步编写后端单元测试与 API 测试              | 完整可运行后端代码、Postman 集合，测试通过率 100%                                                    |
| **前端开发工程师** (并行开发)      | 与后端同步启动，单轮完成「前端开发 + 测试」全流程：基于 TS 类型与 API 规范，完成 API 客户端封装、页面开发，落地获批的创新功能，同步编写前端组件测试          | 完整可运行前端代码，无报错，测试通过率 100%                                                           |
| **审计工程师** (全程跟进 + 最终闭环) | 每阶段结束后更新 `logs/CHANGELOG_..._log{N}.md`；前后端完成后单轮完成全量审计，输出 `logs/AUDIT_REPORT_..._log{N}.md` | 审计报告、变更日志，所有交付物齐全，完成项目闭环                                                           |


## Scoring Rules (Business Logic)

The scoring system is defined in `信息工程学院学生综合测评计分办法（2024版试行）.docx`. Total: **100 points**.

### Three Categories


| Category                    | Points | Description                         |
| --------------------------- | ------ | ----------------------------------- |
| 学习成绩 (Academic)             | 60     | Course grades + professional skills |
| 思想道德素质 (Moral/Political)    | 25     | Base 8pts + practice 17pts          |
| 体美劳素质 (Physical/Arts/Labor) | 15     | Practice 15pts (no base score)      |


### Academic Score (60pts) Key Rules

- **专业成绩 (50pts)**: Average of all required courses × 50% (excludes public electives)
- **专业技能 (10pts)** — additive bonuses with caps:
  - Failed course: −2pts each
  - Skipped teaching practice: −2pts each
  - CET-4: +4pts, CET-6: +6pts (once only)
  - Putonghua: 一甲3.5 / 一乙3 / 二甲2.5 / 二乙2 (once only)
  - Computer: Level 1=1pt, Level 2=3pts, Level 3=4pts, Level 4=6pts (once only)
  - Vocational certificate: +3pts each, cap 6pts
  - **Team competition** (top 7 members count), cap 8pts:
    - National: 8/7/6/5pts (participated only: 4pts)
    - Provincial: 6/5/4/3pts (participated: 2pts)
    - City: 5/4.5/3.5/2.5pts (participated: 1.5pts)
    - School: 4/3.5/3/2pts (participated: 1pt)
    - College: 3/2.5/2/1pts (participated: 0.5pts)
  - **Individual competition**, cap 10pts:
    - National: 10/9/8/7pts (participated: 4pts)
    - Provincial: 8/7/6/5pts (participated: 3pts)
    - City: 6/5/4/3pts (participated: 2pts)
    - School: 5/4/3/2pts (participated: 1pt)
    - College: 4/3/2/1.5pts (participated: 1pt)
  - Innovation project (team, top 7): National 8pts, Provincial 6pts, School 5pts, cap 8pts
  - Social practice (team, top 7): National 8pts, Provincial 6pts, City/School 5pts, College 3pts, cap 8pts
  - Social practice (individual): National 10pts, Provincial 8pts, City/School 6pts, College 4pts, cap 10pts
  - Published paper, cap 10pts:
    - A类: 1st=10 / 2nd=8 / 3rd=6 / other=4pts
    - B类: 1st=8 / 2nd=6 / 3rd=4 / other=2pts
    - C类: 1st=6 / 2nd=5 / 3rd=4 / other=2pts
    - D类: 1st=5 / 2nd=4 / 3rd=3 / other=1pt
    - E类: 1st=4 / 2nd=3 / 3rd=2 / other=0.5pts
  - Faculty research project: +2pts each, cap 6pts
  - Startup incubation project: +2pts each, cap 4pts
  - Patent (invention): +10pts; utility/software/design: +2pts each, cap 10pts

### Moral/Political Score (25pts)

- **Base (8pts)**: Full 8pts if student meets all 6 basic conduct criteria
- **Practice (17pts)**:
  - Political activities (lectures, meetings, party/league days): +0.5pts each, cap 10pts
  - Marxism training: +0.5pts each, cap 5pts
  - Civilized dorm: school-level 3pts, college-level 2pts, rolling flag 1pt per member, cap 6pts
  - Student cadre roles (班长/团支书=3pts, 学委=2pts, other班委=1pt, etc.), cap 10pts
  - Student union (first officer=5pts, 2nd/3rd=4pts, dept head=3pts, etc.), cap varies
  - Political competition (team top 7 / individual): similar tiered structure, cap 8pts/10pts
  - Volunteer service: +0.5pts each, cap 5pts
  - Honor/commendation titles: +1–6pts depending on level, cap 10pts

### Physical/Arts/Labor Score (15pts)

- **No base score** — all 15pts are practice points
- **Practice (15pts)**:
  - Youth volunteer service: +1pt each, cap 5pts
  - Join a club/society: +2pts each, cap 4pts
  - Sports competitions (team/individual), similar tier structure, cap 8pts/10pts (individual national participated: 4pts)
  - Arts/culture competitions: similar tier structure, cap 8pts/10pts
  - Attend school/college cultural events (as audience): +0.3pts each, cap 6pts
  - Collective labor (10+ people): +0.5pts each, cap 5pts
  - Science outreach activity: +1pt each, cap 4pts

## Product Architecture (Planned)

Based on the market research and creative brief, the application must support:

1. **Dynamic rule engine** — no-code configuration of scoring rules per institution/college, so any university can adapt the rules without developer involvement
2. **Student-facing calculator** — students fill in their own achievements; system computes 综测 score automatically
3. **Full-process management** — online submission → material review → approval → statistics (replacing Excel workflows)
4. **Simulation & planning** — students can simulate scores before the evaluation period
5. **Admin dashboard** — class committees and academic affairs staff manage submissions, review evidence, export rankings

### Target Platforms

- WeChat Mini Program (primary, per market research recommendation)
- Web (secondary)

### Business Model

- Student-facing: freemium (basic free, premium/membership paid)
- Institution-facing: customization/SaaS paid tier

## Key Constraints & Rules to Encode

- Many bonus items are **one-time only** (e.g., certificates — score added only when first obtained)
- Many bonus items have **cumulative caps** — always enforce upper limits
- Team competition bonuses only apply to **top 7 ranked members**; remaining members get no points
- Class officer bonuses: if student holds multiple roles, **only the highest-scoring role counts**
- Academic score base = course average × 50%, then add/subtract skill bonuses, final capped/floored per rules
- Evaluation period: **within two weeks of semester start** each semester

