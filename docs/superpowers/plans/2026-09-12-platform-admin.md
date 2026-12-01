# 平台超级管理员后台实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为当前综测实例交付独立 `super_admin` 平台控制台，并部署到 `admin.zc.example.com`。

**Architecture:** 新增独立平台角色、平台元数据表和 `/api/platform/*` 控制器，避免把 `super_admin` 塞入现有单校业务角色分支。前端增加 `/platform/*` 路由和平台工作台，复用既有管理员壳层的视觉令牌但独立维护 scope。部署脚本新增幂等迁移、Nginx 子域名和 HTTPS 配置。

**Tech Stack:** Node.js、Express、MariaDB、Vue 3、Vue Router 4、Axios、Element Plus、Nginx、PM2。

**Spec:** `docs/superpowers/specs/2026-09-12-platform-admin-design.md`

## Global Constraints

- 不重置数据库，不删除既有校级账号和虚拟院校数据。
- 不把 `college_id` 当作院校租户 ID，不声称已完成跨库隔离。
- `super_admin` 只访问平台 API；旧业务 API 保持原角色边界。
- 所有平台写操作必须有 CSRF、参数校验和审计记录。
- 密码、JWT、数据库凭据和 Cookie 内容不得写入仓库、审计 metadata 或部署产物。
- 前端控件使用现有 Element Plus 图标，支持 loading/error/empty/focus/reduced-motion 状态。

---

### Task 1: 平台角色、迁移和后端 API

**Files:**
- Create: `server/src/migrations/add-platform-admin.js`
- Create: `server/src/services/platformAdmin.js`
- Create: `server/src/controllers/platformController.js`
- Create: `server/src/routes/platform.js`
- Modify: `server/src/index.js`, `server/src/middleware/auth.js`, `server/init.sql`
- Test: `server/test/platform-admin.test.js`

**Interfaces:**
- `requirePlatformAdmin`：从当前数据库用户重新读取角色，仅接受 `super_admin`。
- `GET /api/platform/overview` 返回 `{ users, colleges, semesters, applications, audit }`。
- `GET/PUT /api/platform/registry` 返回当前实例注册信息。
- `GET /api/platform/accounts` 返回分页账号摘要；不返回 password。
- `PUT /api/platform/accounts/:id/status` 接受 `{ archived: boolean }`。
- `POST /api/platform/accounts/:id/revoke-sessions` 注销目标账号会话。
- `GET /api/platform/audit` 与 `GET /api/platform/audit/:id` 复用安全审计字段。
- `GET/PUT /api/platform/settings` 只接受白名单非秘密配置。

- [ ] 写角色迁移测试：旧角色保持可用，`super_admin` 可插入，迁移重复执行不报错。
- [ ] 写权限测试：校管访问平台接口返回 403；超管访问成功；普通用户返回 403。
- [ ] 写平台账号状态、审计详情和设置白名单测试。
- [ ] 运行后端测试确认新测试先失败。
- [ ] 实现迁移、权限中间件、控制器、服务和路由。
- [ ] 将路由挂载到 `/api/platform`，部署脚本执行迁移。
- [ ] 运行后端全套测试并检查审计字段脱敏。

### Task 2: 平台前端工作台

**Files:**
- Create: `client/src/components/PlatformDashboard.vue`
- Modify: `client/src/router/index.js`, `client/src/views/Home.vue`, `client/src/style.css`
- Test: `client/tests/ui-contract.test.mjs`

**Interfaces:**
- `/platform/dashboard`、`/platform/registry`、`/platform/accounts`、`/platform/audit`、`/platform/security`。
- `PlatformDashboard` 使用 `/api/platform/overview`、`/api/platform/registry`、`/api/platform/audit`。
- 平台页面保持现有 Home 壳层导航、标签恢复、主题切换和 scope badge。

- [ ] 先增加平台路由与契约断言，确认当前构建失败。
- [ ] 增加 `super_admin` 默认首页、路由前缀和平台菜单。
- [ ] 实现总览、注册信息、账号治理、审计详情和安全设置页面。
- [ ] 增加空状态、错误重试、加载骨架、危险操作确认和响应式样式。
- [ ] 运行契约测试与 Vite 构建。
- [ ] 执行 Impeccable detector 并修复平台页面发现的问题。

### Task 3: 部署与真实验证

**Files:**
- Modify: `deploy_new_server.sh`
- Create: `server/scripts/bootstrap-platform-admin.js`
- Create: `docs/platform-admin-runbook.md`

- [ ] 编写幂等迁移和一次性超管引导脚本，密码只输出到当前终端。
- [ ] 添加 `admin.zc.example.com` Nginx server block 和证书申请配置。
- [ ] 构建前端、打包、备份、部署，不执行数据库重置。
- [ ] 验证根页面、`/api/health`、平台登录、校管 403、超管 overview、审计详情和 HTTPS。
- [ ] 记录部署版本、迁移结果、回滚位置和验证命令。

### Task 4: 总体回归

- [ ] 后端全套 Jest 测试。
- [ ] 前端契约测试和构建。
- [ ] 使用浏览器完成超管登录、切换页面、筛选审计、修改安全设置、退出登录。
- [ ] 使用校管账号验证原有 `/school/*` 业务不受影响。
- [ ] 检查响应式布局、键盘焦点、暗色模式和 reduced-motion。

