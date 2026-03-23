# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Always Follow

- **与用户沟通时永远使用简体中文** — 无论讨论代码、需求还是其他任何话题，回复一律使用简体中文。

- **每次修复 bug 并编辑文件后，必须主动将修复记录追加到 `D:\zongce-calculator\logs\buglog.md`**，但须等用户确认 bug 已修复后再写入，格式如下：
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
  - **补丁**：每次 bug 修复或小改动 +1，同一周内累计递增
  - **小版本**：每周一 +1，补丁归零；从 0 起，到 9 后下一个周一进位（小版本归 0，大版本 +1）
  - **大版本**：小版本由 9 升到 0 时 +1
  - 判断是否周一：`date -u '+%u'` 返回 1 即为周一
  - 项目起始版本：`v0.0.1`（2026-03-24 所在周为第 0 周）

- **新增功能时**，理解功能内容后自动更新 `D:\zongce-calculator\README.md` 的功能介绍部分，在对应功能描述后标注版本号，格式如：`查看申请记录 *(v0.1.0)*`

- **部署方式**：服务器无法访问 GitHub，必须通过以下流程部署：
  1. 本地修改完成后，`git add` + `git commit` + `git push` 推送到 GitHub
  2. SSH 登录服务器后执行：`cd /var/www/zongce-calculator && git pull && cd client && npm run build`（如仅改后端则不需要 build，改为 `pm2 restart zongce-server`）
  3. **禁止用 scp 直接传文件**，统一走 git 流程

## Project Overview

**综测计算器 (Zongce Calculator)** is a web/mini-program application for automating the student comprehensive quality evaluation (综合测评, 综测) process at Chinese universities. The project targets the School of Information Engineering at Handan University (邯郸学院信息工程学院) as the initial pilot, with plans to expand to other universities.

The core problem: current solutions (Excel templates, single-machine mini-programs, rigid school ERP modules) all have critical gaps. No existing product simultaneously supports no-code custom rule configuration, full-process online management, and lightweight deployment.

## Agent Role Flow (角色流程)

角色流程优化，极简 4 岗闭环链路，砍掉冗余轮次与重复沟通，全程仅 3 个核心执行阶段，适配个人/小团队。

### 文档生成规范

所有文档均生成至 `D:\zongce-calculator\logs\` 目录，文件名格式：`{文档类型}_{日}_{月}_{年}_{时}_{分}_log{N}.md`（如 `CHANGELOG_23_3_26_11_29_log1.md`），`log{N}` 按生成顺序递增。**时间均使用北京时间（UTC+8）**。若 `logs` 目录不存在则先创建。

### 整体流程总览

用户触发启动 → 产品设计定需求与规范 → 前后端并行开发落地 → 项目收尾审计闭环，全程单轮完成对应职责，无多余对话轮次。

### 分角色流程详情

| 角色 | 职责 | 产出 |
|------|------|------|
| **产品设计经理** (流程起点，用户驱动) | 由用户指令触发，单轮完成「创新提案 + 产品设计」全流程：先输出至少 3 个创新点，经用户审核确认后，直接完成模板表结构设计、RESTful API 定义、前端 TS 类型声明 | `logs/INNOVATION_PROPOSAL_..._log{N}.md`、`server/API.md`、`client/src/api/types.ts` |
| **后端开发工程师** (并行开发) | 产品设计审核通过后启动，单轮完成「后端开发 + 测试」全流程：基于 API 文档完成数据库模型、接口逻辑、核心业务开发，同步编写后端单元测试与 API 测试 | 完整可运行后端代码、Postman 集合，测试通过率 100% |
| **前端开发工程师** (并行开发) | 与后端同步启动，单轮完成「前端开发 + 测试」全流程：基于 TS 类型与 API 规范，完成 API 客户端封装、页面开发，落地获批的创新功能，同步编写前端组件测试 | 完整可运行前端代码，无报错，测试通过率 100% |
| **审计工程师** (全程跟进 + 最终闭环) | 每阶段结束后更新 `logs/CHANGELOG_..._log{N}.md`；前后端完成后单轮完成全量审计，输出 `logs/AUDIT_REPORT_..._log{N}.md` | 审计报告、变更日志，所有交付物齐全，完成项目闭环 |

## Scoring Rules (Business Logic)

The scoring system is defined in `信息工程学院学生综合测评计分办法（2024版试行）.docx`. Total: **100 points**.

### Three Categories

| Category | Points | Description |
|---|---|---|
| 学习成绩 (Academic) | 60 | Course grades + professional skills |
| 思想道德素质 (Moral/Political) | 25 | Base 8pts + practice 17pts |
| 体美劳素质 (Physical/Arts/Labor) | 15 | Base 5pts + practice 10pts |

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
- **Base (5pts)**: Full 5pts if meets basic PE/health criteria
- **Practice (10pts)**:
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
