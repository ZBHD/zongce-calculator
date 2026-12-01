# 平台超级管理员后台设计（首版历史）

> 当前目标规范已扩展为多院校控制面、受控服务器部署、授权认证、日志预警和双层应用层安全，请以 [`2026-09-12-platform-control-plane-design.md`](./2026-09-12-platform-control-plane-design.md) 为准。本文件保留首版平台后台的实现记录。

**日期**：2026-09-12  
**项目**：综测计算器  
**部署域名**：`admin.zc.example.com`

## 目标

增加独立的 `super_admin` 平台角色和平台控制台。首版聚焦当前单实例的运维控制能力：运行总览、院校注册信息、账号治理、全量审计和平台安全设置。平台页面与 `school_admin` 业务页面隔离，避免把校级业务权限误扩展成平台权限。

## 明确边界

- 当前生产数据只有一个 `zongce_db`，没有 `schools/tenants` 数据模型。
- 首版所有跨院校统计只展示当前实例可证明的数据，不把 `college_id` 冒充院校 ID。
- 首版平台 API 只操作平台元数据和受控账号治理；学生申报、审核、评分和工作流继续走原有校级业务 API。
- 不开放 impersonation，不提供平台人员代替业务角色审批申报。
- 院校拆库需要独立的数据平面迁移设计，本次只预留平台注册表和部署域名入口。

## 角色模型

- `super_admin`：访问 `/platform/*` 和 `/api/platform/*`；可查看全实例运行数据、管理平台账号、查看审计、调整平台设置。
- `school_admin`：保留现有单校业务权限；访问平台路由返回 403。
- `college_admin` 及其他角色：保留现有范围和路由。
- `super_admin` 不得通过普通用户接口创建、修改、删除或提升其他 `super_admin`；账号由一次性迁移/引导脚本创建。

## 首版功能

### 平台总览

展示用户角色规模、学院数量、活跃学期、申报与审核积压、近 24 小时审计事件和失败/拒绝数量。每项统计注明数据来源和更新时间。

### 院校注册

在当前单实例中维护平台注册元数据：实例名称、平台域名、运行状态、管理员数量、学院数量、用户数量、当前学期和最近活动时间。支持启用、维护、只读、归档状态切换；状态变化必须写审计。

### 账号治理

支持查看平台账号、筛选角色和状态、归档/恢复平台账号、注销会话、强制首次登录改密。密码只允许一次性生成，不写入平台设置或审计 metadata。

### 审计纠察

支持分页、事件类型、结果、角色、请求 ID、目标对象和时间筛选；支持查看单条事件的 metadata、before_state、after_state、IP、User-Agent 和失败原因。审计查询本身写入访问记录。

### 安全设置

首版只提供可持久化的非秘密配置：维护模式、默认会话小时数、登录失败窗口、审计保留天数和文件上传上限。JWT、数据库密码、Cookie 密钥等秘密不进入页面。

## API

- `GET /api/platform/overview`
- `GET /api/platform/registry`
- `PUT /api/platform/registry`
- `GET /api/platform/accounts`
- `PUT /api/platform/accounts/:id/status`
- `POST /api/platform/accounts/:id/revoke-sessions`
- `GET /api/platform/audit`
- `GET /api/platform/audit/:id`
- `GET /api/platform/settings`
- `PUT /api/platform/settings`

所有接口要求 `requireAuth` + `super_admin`，写操作使用 CSRF，参数白名单校验，成功/拒绝/失败都记录审计。

## 前端信息架构

- `/platform/dashboard`：运行总览
- `/platform/registry`：院校/实例注册
- `/platform/accounts`：平台账号
- `/platform/audit`：审计纠察
- `/platform/security`：安全设置

复用现有管理员壳层的侧栏折叠、暗亮主题、标签页、键盘焦点和响应式规则；平台页面使用独立的 `platform` scope 标签，文案明确“当前实例”，不宣称已完成拆库多租户。

## 验收标准

1. `super_admin` 首次登录后被路由到 `/platform/dashboard`。
2. `school_admin` 请求 `/api/platform/*` 返回 403，前端无法进入 `/platform/*`。
3. 账号状态变更、会话注销、注册信息变更、安全设置变更均产生完整审计。
4. 审计详情可展开查看前后状态和请求 ID，敏感字段已脱敏。
5. 客户端构建、契约测试、后端测试全部通过；部署到 `admin.zc.example.com` 后完成健康检查和真实登录验证。
