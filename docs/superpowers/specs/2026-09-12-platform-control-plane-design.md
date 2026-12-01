# 平台控制面与院校运维设计

**日期**：2026-09-12
**项目**：综测计算器
**控制面域名**：admin.zc.example.com
**业务域名**：zc.example.com
**状态**：已根据 Q1-Q16 决策及上线阻断评审修订，当前仅作为设计规范，不代表功能已上线

## 1. 目标与边界

平台控制面面向多院校 To B 运营。超管负责平台最高层的院校生命周期、授权、受控部署、内容源、平台安全和跨院校纠察；校级管理员负责本校组织、业务流程和本校安全运营。

默认边界：

- 超管只管理平台和院校配置、运行状态、授权和审计，不直接代替校级管理员查看或审核学生申报、成绩和材料。
- 每个院校使用独立业务数据库；控制面保存院校注册与连接元数据。
- 菜单可见性配置与后端权限分离，隐藏菜单不等于授权。
- 删除采用归档语义，保留数据、日志、备份和回滚信息。
- 当前超管保护方式为账号密码；MFA 只保留接口扩展位，不作为本阶段前置条件。

## 2. 角色与作用域

### 2.1 super_admin

可访问平台控制面：

- 院校注册、授权、归档与恢复
- 服务器连接、能力探测、部署任务、备份、迁移和受控重启
- 内容下载域名、版本源、签名公钥和内容校验
- 各院校校级管理员增删改查、重置密码、会话注销、状态管理
- 平台级日志、部署日志、授权日志、预警和纠察
- 平台应用层防火墙策略、安全模式和菜单模板

不直接代替校管执行业务审核和学生数据操作。

### 2.2 school_admin

作用域固定为本校：

- 学院、专业、班级、学期、辅导员、学生、班委
- 公告、评分标准、模板、申报流程和业务配置
- 本校日志、本校预警
- 本校应用层防火墙策略、安全模式和角色菜单配置

校管策略受平台上限约束；平台级封禁、全局域名、全局审计保留和跨院校策略由超管掌控。

### 2.3 其他角色

继续使用现有学生、班委、辅导员、院级管理员权限模型，并由院校数据库与业务范围约束。

## 3. 院校生命周期与授权

超管创建院校时填写：

- 院校编码、名称、联系人和状态
- 业务域名、管理域名、文件下载域名
- 计划版本、授权模块、授权开始时间和结束时间
- 是否连接对方服务器并一键部署

院校状态：

- 草稿：只保存注册资料
- 连接待检查：等待服务器能力探测
- 部署中：部署任务运行
- 运行中：健康检查通过且授权有效
- 只读：保留查看和审计，停止业务写入
- 维护中：只允许维护入口和平台运维
- 已过期：授权到期，进入只读或冻结策略
- 已归档：停止业务访问，保留数据和备份

授权校验必须同时检查：

- 院校编码与实例 ID
- 授权模块
- 有效期
- 签名或校验摘要
- 实例回连状态

## 4. 受控服务器连接与一键部署

### 4.1 连接信息

支持 SSH 主机、端口、部署目录、数据库连接方式和一次性凭据。凭据由服务器端密钥存储管理，控制面只保留引用、指纹和脱敏摘要。

不开放任意远程命令输入。远程动作采用固定白名单：

- 能力探测
- 上传版本包
- 安装依赖
- 初始化或迁移数据库
- 写入受控环境变量
- 启动、停止、重启应用服务
- 健康检查
- 备份和回滚

### 4.2 部署向导

1. 基本信息与部署选项
2. 服务器连接测试
3. 操作系统、Node、数据库、Nginx、端口、磁盘和时间同步检查
4. 版本、文件范围、数据库动作和回滚点预览
5. 备份现有应用与数据库
6. 上传并校验版本包
7. 安装依赖、初始化/迁移数据库、配置域名和服务
8. 健康检查
9. 下载最新内容并校验 HTTPS、域名白名单、签名和 SHA-256
10. 创建或绑定校级管理员并完成初始授权
11. 验证首次改密、角色、院校范围、菜单和授权有效期
12. 实例自动向控制面注册并回传版本、健康和审计回连状态
13. 生成部署报告、失败列表和回滚入口

每一步产生任务事件和请求 ID；失败时保留备份、输出可复核日志并支持回滚。

## 5. 内容源与域名配置

超管可配置：

- 下载域名和 API 域名
- 内容源版本
- 允许的 HTTPS 域名白名单
- 签名公钥和版本摘要
- 上传/下载路径与缓存策略

域名校验：

- 只接受 HTTPS 和合法 FQDN
- 禁止控制字符、内网地址和未登记域名
- 下载前执行解析结果和重定向目标校验
- 内容包必须通过摘要和签名校验

## 6. 应用层安全策略

### 6.1 平台级

- 管理域名限制
- 全局 IP 黑名单与紧急封禁
- 来源域名白名单
- 登录、批量操作、下载和上传限流
- 全局会话时长和失败窗口
- 审计保留周期
- 全局上传大小和文件类型策略

### 6.2 校级

- 本校管理员登录 IP 白名单
- 本校文件下载限制
- 本校 API 频率限制
- 本校上传上限
- 本校高风险操作二次验证开关
- 本校维护和只读开关

校管策略不能突破平台上限。

## 7. 安全模式

平台和院校都支持：

- 正常：业务读写开放
- 严格：高风险操作增加二次确认或重新认证
- 只读：停止新增、修改和删除
- 维护：仅维护入口、管理员和审计可访问
- 紧急冻结：停止业务写入，保留登录、审计和恢复入口

安全模式切换立即生效，写入审计并记录生效人、范围、原因和恢复时间。

## 8. 日志与预警

日志统一记录：

- 操作者、角色、院校、实例和服务器
- 时间、来源 IP、User-Agent、请求 ID、会话标识
- 请求方法、路径、对象、前后状态
- 结果、失败原因、风险级别
- 部署步骤、授权校验、健康检查和回滚事件

日志按作用域显示：

- 超管：全平台
- 校管：本校
- 院级管理员：本院
- 辅导员：本人和管辖范围
- 学生：本人登录和申报相关

日志采用保留周期自动归档，不提供业务删除；导出行为本身写审计。

预警类型：

- 登录失败、异常 IP、批量访问、批量下载、越权访问
- 审计写入失败、数据库异常、文件异常
- 服务器离线、证书临期、磁盘不足、备份失败
- 部署失败、授权过期、高风险策略变更

预警级别：信息、低、中、高、紧急。支持确认、转派、关闭、备注和处理结果。

## 9. 菜单自定义

支持四级配置：

- 平台默认
- 院校级
- 角色级
- 用户级例外

配置项：

- 显示/隐藏
- 排序
- 分组
- 文案
- 功能开关
- 灰度开放
- 预览
- 恢复默认

只允许选择预定义功能模块和路由，不能录入任意路由。菜单配置变化即时生效并写审计。

## 10. 数据模型边界

控制面核心实体使用以下 canonical 名称；旧的 `schools`、`alerts` 等简称只作为迁移脚本别名，不作为新代码表名：

- `platform_schools`：学校、`school_id`、`instance_id`、状态和数据库引用
- `school_authorizations`：授权能力、版本、签名、有效期和撤销状态
- `school_servers`：目标服务器、凭据引用、指纹和连接状态
- `school_domains`：业务、管理、下载、API、静态域名和归属关系
- `deployment_jobs` / `deployment_steps` / `deployment_events`：作业状态、步骤、事件和 worker lease
- `content_sources`：渠道、版本 pin、包摘要、签名 key_id 和来源证明
- `school_admin_accounts`：用户与学校的显式关系
- `platform_policies` / `school_policies` / `firewall_rule_versions`：分层策略与版本
- `security_alerts`：平台或学校范围的统一预警，`school_id` 可为空
- `approval_requests` / `step_up_tokens`：高风险审批和重新认证
- `backup_refs` / `device_credentials`：备份引用和实例/设备信任材料
- `audit_outbox`：关键事务内的追加式审计待发送队列
- `menu_templates` / `menu_assignments`：菜单模板和覆盖配置
- `audit_events`：追加式审计事件

所有实体至少包含稳定主键、`created_at`、`updated_at`、`created_by`、`updated_by`、版本号和归档/撤销字段；跨实体关系必须有外键或等价一致性校验，唯一约束覆盖学校编码、实例 ID、域名、活动授权和活动部署作业。敏感字段只进入服务器端密钥存储；数据库保存密钥引用、指纹和状态。每个院校业务库独立部署，控制面不复制学生业务材料。

## 11. 验收标准

- 超管可以创建院校、登记授权、测试服务器并运行完整部署向导。
- 部署流程对每个步骤提供状态、日志、请求 ID、失败原因和回滚记录。
- 校级管理员只能访问本校数据库、日志、预警和策略。
- 超管默认无法代替校管执行学生申报审核。
- 授权过期、服务器离线、策略切换和部署失败都有明确预警。
- 账号、会话、授权、服务器和策略变更全部可追溯。
- 业务域与管理域按 Host 和角色双重隔离。
- 账号密码首次登录改密由后端强制。
- 后端测试、前端构建、浏览器真实流程和线上健康检查全部通过。

## 12. Capability 矩阵

平台能力使用 capability 枚举承载，路由 guard 同时校验角色、school_id 和资源状态：

| 角色 | 允许能力 | 明确禁止 |
|---|---|---|
| super_admin | `platform.school.*`、`platform.school-admin.*`、`platform.server.*`、`platform.deployment.*`、`platform.license.*`、`platform.content-source.*`、`platform.audit.*`、`platform.alert.*`、`platform.firewall.*`、`platform.security-mode.*`、`platform.menu-template.*` | 学生/申报业务写入、审核、导出、impersonation |
| school_admin | `school.org.*`、`school.semester.*`、`school.user.*`、`school.audit.*`、`school.security-alert.*`、`school.firewall.*`、`school.security-mode.*`、`school.menu-template.*`，且均为本校范围 | `platform.*`、服务器凭据、部署、授权、跨校资源 |
| college_admin/counselor | 现有本院/管辖班级能力，以及按范围只读的安全信息 | 平台能力、跨院校资源 |
| student/class_committee | 现有个人/班级业务能力 | 平台和安全管理能力 |

能力枚举不由前端菜单决定；隐藏菜单的请求仍必须通过后端 guard，直接访问未授权路由统一返回 403/404。

## 13. 当前版本交付切分

未来实现切片先交付控制面元数据、授权和部署作业状态机接口，以及可复核的前端向导。院校业务库拆分、远端 agent 和真实 SSH 执行按部署作业接口接入，默认使用 dry-run/受限执行器；没有完整凭据、签名发布包和目标服务器能力探测结果时，作业保持可审计的待执行状态，不伪造成功。当前仓库和线上实例不因此获得任何新能力。

## 14. 前端设计规范（Impeccable + UI/UX Pro Max）

### 14.1 设计模式

这是一个 **Operate** 型后台：界面优先帮助管理员判断状态、执行受控操作和复核证据。视觉方向采用“克制的运营控制台”：冷静中性底色、单一主强调色、清晰的状态色和稳定的表格密度。避免营销式大图、装饰性渐变、过度玻璃拟态和无意义动画。

当前壳层继续使用深色侧栏、浅色内容区、顶部面包屑和可关闭标签页；平台页面在此基础上增加明确的 scope 标识（平台/院校/部署作业），不能让用户误以为自己正在编辑学校业务数据。

### 14.2 信息架构

超管侧栏顺序固定为：

1. 平台总览
2. 授权院校
3. 部署中心
4. 服务器连接
5. 内容源
6. 校级管理员
7. 平台日志
8. 平台预警
9. 应用层防火墙
10. 安全模式
11. 菜单模板
12. 平台设置

校管侧栏顺序固定为：

1. 本校总览
2. 组织与学期
3. 用户与班级
4. 业务设置
5. 本校日志
6. 本校预警
7. 应用层防火墙
8. 安全模式
9. 菜单设置

菜单可自定义显示、排序、分组和文案，但所有路由来自预定义模块清单；“隐藏”只影响导航，不改变后端权限。

### 14.3 页面骨架

- 页面顶端必须同时显示页面标题、作用域、最近更新时间和当前安全模式。
- 重要动作靠近其影响对象；部署、归档、冻结、回滚等危险动作使用带影响范围的确认面板，不使用无上下文的浏览器原生确认框。
- 总览首屏先放四到六个状态指标，再放“待处理事件”和“最近作业”；每项指标显示来源时间和 stale 状态。
- 列表页面使用筛选栏 + 表格/卡片双布局。桌面优先表格，窄屏切为横向滚动或卡片，不能让表格撑破视口。
- 详情优先使用右侧抽屉或同页详情区，保留返回上下文；部署详情使用时间线和步骤面板，不用长串日志直接铺满首屏。

### 14.4 一键部署向导

向导采用 6 步固定结构：

1. 学校信息
2. 连接选项
3. 目标预检
4. 版本与内容校验
5. 授权与管理员认证
6. 健康检查与回连

每一步都显示：当前步骤、输入摘要、可跳过条件、风险说明、开始/完成时间、请求 ID、失败原因和下一步动作。连接/部署选项必须明确区分“未连接”“已连接待检查”“dry-run”“真实执行”。

成功页面必须展示授权有效期、实例 ID、版本摘要、回连时间和回滚点；失败页面必须展示失败步骤、是否可重试、备份引用和回滚按钮。不得用“部署完成”替代未完成的健康检查或回连。

### 14.5 视觉令牌

- 字体：系统无衬线字体为主；代码、请求 ID、版本摘要使用等宽字体。
- 正文最小 14px，辅助信息不低于 12px；标题层级连续使用 h1 → h2 → h3。
- 主色只用于当前导航、主要动作、链接和关键状态；不把整块面板染成高饱和色。
- 状态语义统一：成功绿色、警告琥珀、失败/冻结红色、信息蓝色、禁用中性灰；颜色之外必须有文字或图标说明。
- 浅色模式正文对比度至少 4.5:1；暗色模式保证文本、边框和焦点环可见。
- 控件触控目标至少 44×44px，焦点环不能被裁剪；图标按钮必须有 aria-label 和可见 tooltip。
- 卡片边框 1px、圆角统一 8px 左右；阴影只用于浮层、抽屉和 toast，不用于所有面板。

### 14.6 交互与反馈

所有按钮和表单必须定义 default、hover、focus、active、disabled、loading、error 状态。加载使用骨架或局部状态，避免整页空白；空状态要说明原因并给出下一步动作；错误信息靠近出错控件，并提供重试或修复路径。

动画只表达状态变化，通常 150–250ms；部署进度可使用静态时间线和有限的进度过渡。尊重 \\`prefers-reduced-motion\\`，降级为颜色/透明度变化。

### 14.7 可访问性与响应式验收

- 键盘可完成侧栏切换、筛选、抽屉关闭、确认和向导导航。
- 表格有明确表头、行操作名称和空状态；移动端使用横向滚动或卡片，不出现页面级横向溢出。
- 关键状态使用文本、图标和 aria-live，不依赖颜色单独传达。
- 验收宽度：375px、768px、1024px、1440px，以及当前浏览器实际视口。
- 支持暗色模式、系统高对比度和 reduced-motion。

### 14.8 视觉验收

设计实现完成后只进行一轮批量截图检查（桌面 + 移动 + 当前视口），再进行一轮集中修复和复验。运行 Impeccable detector；发现的机械问题必须在交付前关闭。设计验收看真实浏览器页面，不以静态代码或构建成功替代视觉证据。

## 15. 上线阻断项修订（设计评审后）

本节是 P0/P1/P2 评审意见转化后的硬性需求。未满足 P0 条件时，控制面可以展示设计态和 dry-run 作业，但不允许报告“已部署”“已授权”或“已完成隔离”。

### 15.1 多院校与独立数据库

控制面必须拥有以下实体，并且每个实体都有稳定主键和审计字段：

- `platform_schools`：学校编码、名称、状态、`instance_id`、当前版本、数据库引用、健康状态。
- `school_authorizations`：授权编号、能力集合、签发时间、到期时间、签名版本、摘要、撤销时间。
- `school_servers`：学校、目标主机、端口、部署目录、凭据引用、主机指纹、连接状态。
- `school_domains`：业务、管理、下载、API、静态资源域名及验证状态。
- `deployment_jobs` / `deployment_steps` / `deployment_events`：部署作业、步骤、事件、幂等键、fencing token、重试和回滚引用。
- `school_admin_accounts`：学校与校管账号的显式关系，不能只依赖 `college_id`。
- `school_policies` / `security_alerts` / `menu_assignments`：学校级策略、统一预警和菜单覆盖。
- `approval_requests` / `step_up_tokens` / `backup_refs` / `device_credentials`：审批、重新认证、备份和设备信任材料。
- `audit_outbox` / `audit_events`：关键事务审计队列和不可变审计事件。
- `firewall_rule_versions` / `menu_templates`：防火墙规则版本和菜单模板。

业务库切分前，现有单库数据必须有显式迁移映射：

1. 创建唯一的 `school_id` 与 `instance_id`。
2. 将现有单实例数据标记为迁移来源，建立逐表映射和校验报告。
3. 所有业务查询通过 `req.schoolId` 或数据库路由获得学校上下文；前端传入的 `school_id` 不具备可信度。
4. 只有当用户、学期、学院、申报、附件、公告、审计等表均完成学校范围约束后，才把“本校数据库隔离”标记为可验收。

### 15.2 Host 隔离默认闭合

生产环境必须同时配置并校验 `BUSINESS_DOMAIN` 与 `PLATFORM_DOMAIN`。任一为空、相同、包含端口、包含路径或不符合合法 FQDN 时，服务拒绝启动。

Node 层和 Nginx 层都必须执行 Host 隔离：

- 业务域只允许业务 SPA、业务 API、健康检查和附件范围。
- 管理域只允许平台 SPA、认证、平台 API 和健康检查。
- 业务域访问 `/platform/*`、`/api/platform/*` 返回统一 404。
- 管理域访问学校业务 API、业务角色页面和业务附件返回统一 404。
- 未登记 Host、IP 直连 Host、带端口 Host 和伪造 `X-Forwarded-Host` 都进入拒绝和审计路径。

Host 配置缺失属于启动错误，不能使用“配置为空时放行”的降级行为。

域名映射规则固定为：共享平台域 `PLATFORM_DOMAIN` 只映射控制面；兼容单实例业务域 `BUSINESS_DOMAIN` 只映射其唯一实例；多院校域名必须在 `school_domains` 中以唯一的 host → `school_id` → `instance_id` 关系登记。重复、未知、带端口、带路径或解析到多个活动实例的 Host 一律拒绝，不允许按请求参数或默认学校回退。域名、授权和安全模式的吊销传播延迟上限为 30 秒，目标实例在本地再次校验授权。

### 15.3 账号密码保护下的高风险控制

当前阶段仍采用账号密码作为主要登录因素，但高权限能力必须追加以下补偿控制：

- 超管登录会话同时受绝对 TTL、空闲 TTL、来源 IP 策略和全会话撤销约束。
- 部署、恢复、授权签发/撤销、密钥轮换、紧急冻结等动作必须重新输入当前密码（step-up）。
- 删除语义统一为归档；恢复备份、切换紧急冻结和发布全局封禁需要第二个不同超管账号复核。没有第二个超管时，操作保持待审批状态。
- 平台保留一个离线紧急恢复账号，凭据只存在密钥托管系统，使用、轮换和封存均写审计。
- 首次登录改密、密码历史复用限制、失败锁定、重置凭据短时一次性、旧会话全部撤销由后端强制。

MFA 仍作为后续扩展位；在 MFA 上线前，部署和恢复能力不能跳过上述 step-up、审批和审计条件。

### 15.4 授权与实例身份模型

授权记录必须包含：`school_id`、`instance_id`、`license_id`、单调递增的 `license_version`、授权能力、版本范围、签发/到期时间、状态、签名版本、`key_id`、发行包摘要、撤销时间和最后验证时间；`(school_id, instance_id, license_version)` 唯一且不可回退。

实例身份必须包含：设备 ID、mTLS 设备证书引用、目标服务器指纹、注册时间、最后回连时间、断连状态和轮换版本。授权校验同时检查学校、实例、服务器指纹、发行包摘要、能力和时间窗口。

授权过期或撤销后：

- 业务写入进入只读或冻结模式；活动部署作业撤销 worker lease 和 fencing token，转入 `blocked` 或 `rollback_pending`。
- 下载、部署、回连令牌立即失效。
- 校管高风险操作进入拒绝状态。
- 平台产生高优先级预警并保留恢复入口。

### 15.5 部署控制面契约

最低 API 契约为：

- `POST /api/platform/schools`、`GET/PUT /api/platform/schools/:id`
- `POST /api/platform/servers/:id/test`
- `POST /api/platform/schools/:id/deployments`
- `GET /api/platform/deployments/:id`
- `POST /api/platform/deployments/:id/cancel`
- `POST /api/platform/deployments/:id/retry`
- `POST /api/platform/deployments/:id/rollback`
- `GET /api/platform/deployments/:id/events`
- `GET/POST/PUT /api/platform/authorizations`
- `GET/POST/PUT /api/platform/content-sources`
- `GET/POST/PUT /api/platform/security-alerts`

创建部署只返回 `202 Accepted` 和 `job_id`，Web 请求不直接执行 SSH、依赖安装或迁移。所有写请求带 `Idempotency-Key`；同一学校、版本和目标在锁定期间只能存在一个活动作业。

实体与路由必须保持一一对应：授权使用 `school_authorizations`，预警使用 `security_alerts`，学校使用 `platform_schools`。最低补充路由为 `GET /api/platform/schools`、`GET/POST/PUT /api/platform/servers`、`GET/POST/PUT /api/platform/policies`、`GET/POST/PUT /api/platform/firewall-rules`、`GET/POST/PUT /api/platform/menu-templates`、`POST /api/platform/backups`、`GET /api/platform/backups`、`POST /api/platform/backups/:id/verify`、`POST /api/platform/backups/:id/restore`、`POST /api/platform/backups/:id/destroy`、`POST /api/platform/backups/:id/restore-tests`、`POST /api/platform/approvals`、`POST /api/platform/approvals/:id/approve`、`POST /api/platform/approvals/:id/reject`、`POST /api/platform/approvals/:id/execute`、`POST /api/platform/approvals/:id/cancel`、`POST /api/platform/step-up`、`POST /api/platform/step-up/:id/consume`、`POST /api/instance/v1/enroll` 和 `POST /api/instance/v1/heartbeat`。动作端点必须拆分为独立路由，禁止使用含糊的 `:id/cancel|retry|rollback` 占位写法。

每个写路由都声明所需 capability、school scope、资源状态、`Idempotency-Key`、`If-Match`/版本条件和 step-up/审批要求；列表接口必须声明分页、排序、筛选和最大 page size。错误响应统一包含 `code`、`message`、`request_id`、`retryable` 和当前资源版本，禁止把底层 SSH、数据库或密钥错误原文返回浏览器。域名映射失败、授权无效、策略读取失败和资源版本冲突均为 fail-closed。

### 15.6 部署状态机

合法主链为：

`queued → preflight → downloading → authorizing → deploying → health_check → registering → succeeded`

失败分支为：

`任意执行态 → failed → rollback_pending → rolled_back`

控制规则：

- 每次状态变更持有单调递增 fencing token；旧 worker 的写入被拒绝。
- 每个步骤有超时、最大重试次数、退避时间、是否可重试和失败原因。
- `cancel` 只允许在可取消步骤执行；进入不可逆步骤后转为待人工回滚。
- 授权、签名、备份、健康检查或审计关键写入失败时进入 fail-closed 状态。
- 重试沿用同一作业和幂等键，不创建重复学校、重复管理员或重复授权。
- 回滚不能覆盖原备份；回滚成功后仍需重新健康检查和权限认证。

六步 UI 与后端十三步映射如下：

| UI 步骤 | 后端步骤 |
|---|---|
| 学校信息 | 创建 registry、school、domain 草稿 |
| 连接选项 | server 连接测试、凭据引用、目标锁定 |
| 目标预检 | OS/运行时/数据库/Nginx/端口/磁盘/时间同步/备份路径 |
| 版本与内容校验 | 版本预览、下载、重定向校验、摘要/签名、包解压安全检查 |
| 授权与管理员认证 | license 绑定、管理员初始化、首次改密、角色/学校范围/有效期认证 |
| 健康检查与回连 | 迁移、服务启动、健康检查、实例注册回连、部署报告和回滚入口 |

### 15.7 安全策略必须执行

`platform_policies` 与 `school_policies` 不只是 key/value 存储，必须由统一策略中间件在请求路径执行：

- 维护、只读、冻结模式对写请求直接拦截。
- 会话 TTL、失败窗口、上传上限、下载配额和 API 限流由运行时读取。
- 校级策略先与平台上限做合并，采用“平台更严格值优先”。
- 策略发布前执行语法、冲突、作用域和影响预览；发布后生成版本并可回滚。
- 策略状态变化立即生效，返回当前版本和生效时间。

Capability guard 至少提供：`requireCapability(capability)`、`requireSchoolScope()`、`requireResourceState()`，并将 capability、school_id、资源状态写入审计。

### 15.8 审计、保留与预警

审计事件显式保存 `school_id`、`instance_id`、`scope_type`、`server_id`、`deployment_job_id`、`correlation_id`、`severity`、`retention_until` 和导出哈希；`tenant_id` 不再复用 `college_id` 代替学校。

- 超管查询全平台；校管查询强制 `school_id = req.schoolId`；其他角色按管辖范围裁剪。
- 关键写操作的审计失败会使事务进入失败/待审状态，并创建高优先级预警。
- 普通查询可降级，但必须记录 `audit_degraded` 和补写任务。
- 保留任务按 `retention_until` 归档到不可变存储，归档、清理和恢复均审计。
- 审计导出异步生成，带水印、字段分级、大小限制、下载期限和导出审批。

预警实体统一支持 `open → acknowledged → assigned → escalated → resolved → closed`，同一问题重现时自动 `reopen`；紧急预警不可静默。每级预警定义通知通道、升级时限、值班接收人和处理 SLA。

### 15.9 SSH、下载与依赖边界

- 目标主机、端口、部署路径和连接类型来自已验证目标表；页面不接受任意 shell。
- SSH 生产环境 MUST 使用签名且版本固定的受限 agent/egress broker，并启用 host-key pinning、最小权限账号、连接超时、命令超时、输出大小上限和并发锁。
- 下载只允许 HTTPS 白名单域名；解析后固定 IPv4/IPv6 地址并拒绝环回、私网、链路本地、保留段和 DNS rebinding。
- 重定向最多 3 跳，每跳重新校验协议、域名、解析地址和响应大小。
- 压缩包解压拒绝路径穿越、符号链接逃逸、过度嵌套和 zip bomb；记录文件清单和摘要。
- 依赖使用锁文件、固定 registry、签名/摘要校验和可复现构建；生产构建不接受未锁定版本。

### 15.10 备份与回滚

备份必须记录应用版本、数据库版本、文件清单、校验摘要、加密状态、密钥引用、创建人、创建时间和存储位置。数据库与文件备份必须关联同一个 `backup_ref`，恢复前执行一致性校验。

平台定义并展示每个学校的 RPO/RTO、最近成功备份、最近恢复演练和版本兼容结果。备份存储使用不可变保留策略；`retention_until` 前的销毁请求必须拒绝，过期后的销毁也需要双人审批、延迟执行和审计。访问、下载和恢复均需要审计与 step-up。

### 15.11 实例回连信任链

注册使用 `POST /api/instance/v1/enroll`，提交一次性 enrollment token、`instance_id`、`device_id`、目标指纹和 CSR；服务端返回短期 bootstrap 结果及 mTLS 设备证书。token 只保存哈希，消费后立即吊销。后续回连只依赖 TLS 客户端证书认证；若增加应用层签名，必须另定义 canonical hash 与字段，不能使用未定义的“证书签名”。服务端拒绝重放、时钟漂移过大和已撤销设备。

设备密钥支持轮换和吊销；连续断连进入预警，超过 15 分钟进入只读/冻结策略。回连只上报版本、健康摘要和审计回连状态，不上传学生业务明细。

### 15.12 前端危险操作与菜单/预警/防火墙

危险操作必须使用产品内置的确认对话框或侧滑确认面板，展示对象、影响范围、不可逆后果、当前安全模式、请求 ID 和回滚点；需要 step-up 时在同一上下文完成，不调用浏览器原生 `window.confirm`。

菜单、预警和防火墙必须具备实体、API、作用域、版本和优先级规则：

- 菜单合并优先级：平台默认 → 院校覆盖 → 角色覆盖 → 用户例外；后者只能收窄能力，不能放大后端权限。
- 防火墙规则字段：scope、priority、route、method、IP/CIDR、role、action、enabled、effective_at、expires_at；发布前冲突检查、影响预览和版本回滚。
- 预警支持确认、转派、关闭、备注、处理结果和审计；紧急预警保留不可静默标记。

### 15.13 会话、时钟与账号恢复

- Cookie 使用 HttpOnly、Secure、SameSite、明确 Path；CSRF token 与会话绑定。
- 会话区分绝对 TTL、空闲 TTL、并发会话上限和全会话撤销时间；refresh token 如启用则轮换并检测重放。
- 所有授权、证书和临期判断使用受信时间源；检测时钟回拨，证书提前 30/14/7 天分级预警。
- 校管密码重置只返回一次性短时设置凭据，不在日志和审计中保存原文；重置立即撤销旧会话并强制首次改密。
- 院校归档立即吊销域名、部署令牌、回连凭据和恢复权限；恢复必须重新验证授权、健康和管理员状态。

### 15.14 自审查补充契约

以下条款是对本规范自审查后的可执行补充；实现、测试和上线验收必须引用这些契约，而不能只引用概念性要求。

#### 15.14.1 院校状态转移

院校状态转移必须由后端状态机执行，禁止前端直接写状态。合法转移如下：

| 当前状态 | 允许转移 | 触发条件 |
|---|---|---|
| 草稿 | 连接待检查、已归档 | 注册资料完整；归档需审批 |
| 连接待检查 | 部署中、草稿、已归档 | 预检通过或明确撤回 |
| 部署中 | 运行中、只读、维护中、已归档 | 部署成功、失败或人工取消 |
| 运行中 | 只读、维护中、已过期、已归档 | 策略、维护、授权或归档动作 |
| 只读 | 运行中、维护中、已过期、已归档 | 恢复检查通过或授权变化 |
| 维护中 | 运行中、只读、已归档 | 健康检查和维护窗口结束 |
| 已过期 | 只读、维护中、已归档 | 授权续期、恢复或归档 |
| 已归档 | 草稿、连接待检查 | 仅在恢复审批、重新授权和重新预检全部通过时允许 |

每次转移必须持有 `school_state_version` 乐观锁、记录触发请求和操作者，并在并发冲突时拒绝旧版本写入。授权校验、实例身份或审计关键写入失败时只能进入更严格状态，不能自动恢复到运行中。

#### 15.14.2 授权签名与校验

授权使用 Ed25519 detached signature，对 RFC 8785 JCS 规范化 JSON 签名。签名 payload 至少包含 `schema_version`、`license_id`、`school_code`、`school_id`、`instance_id`、`modules`、`plan_version`、`not_before`、`expires_at`、`issued_at`、`package_sha256` 和 `key_id`。私钥只允许存于 KMS/HSM；控制面保存信任根和 `key_id` 状态（`active`、`retired`、`revoked`），轮换支持新旧密钥重叠窗口。

校验顺序固定为：JCS 规范化 → `key_id` 信任检查 → 签名验证 → 学校/实例/服务器指纹绑定 → 包摘要和版本范围 → 时间窗口（时钟偏差 ±300 秒）→ 撤销状态与授权版本单调性。任一步失败均 fail-closed，并返回可审计错误码、`verify_at` 和 `license_version`；禁止回滚到更低授权版本。校验 API 为 `POST /api/platform/authorizations/:id/verify`，实例侧为 `POST /api/instance/v1/license/verify`。

授权状态转移为 `draft → pending_review → active → suspended → expired|revoked → archived`；只有审批通过、签名有效且处于时间窗口内才可进入 `active`。`revoked` 不可恢复，恢复只能新签发 `license_id`/`license_version`；每次转移记录操作者、原因、请求 ID、前置状态和并发版本。

#### 15.14.3 step-up 与双人审批

`approval_requests` 至少包含 `id`、`action_type`、`target_ref`、`target_version`、`requested_by`、`approver_id`、`decided_at`、`status`、`request_hash`、`expires_at`、`step_up_token_id`、`decision_reason` 和 `executed_at`。数据库约束 `approver_id != requested_by`，且审批动作 hash 必须绑定目标版本。状态为 `pending → approved|rejected|expired|canceled → executing → succeeded|failed`；过期或目标版本变化后不可 execute。恢复、紧急冻结、全局封禁、授权签发/撤销和密钥轮换必须由不同的第二个超管审批；没有第二个超管时保持 `approval_pending`。

`step_up_tokens` 只保存哈希，绑定会话、动作的 canonical hash 和 school scope，一次性 TTL 不超过 10 分钟。跨会话、改参数、重放、过期或已使用均拒绝。API 固定为 `request`、`approve`、`reject`、`execute`、`cancel` 五类动作，所有阶段写入审计；执行前再次检查当前密码和资源版本。

#### 15.14.4 部署终态、重试与取消

除主链和失败分支外，部署作业必须支持 `approval_pending`、`blocked`、`timed_out`、`connection_lost`、`cancel_requested` 和 `canceled` 状态。状态边界固定为：`approval_pending → authorizing|canceled|expired`；`connection_lost → retryable|failed`；`timed_out → retryable|failed`；`cancel_requested → canceled|rollback_pending`；`blocked → retryable|rollback_pending|failed`；`rollback_pending → rolled_back|failed`。`succeeded`、`canceled`、`rolled_back`、`failed` 为终态；终态作业不可直接恢复，重试必须创建同一 `job_id` 的新尝试号并重新执行前置检查，已回滚作业只能在新版本/新备份下重新部署。

`retry` 仅允许 `failed`、`timed_out`、`connection_lost` 或 `blocked` 且前置检查仍有效的作业；`cancel` 仅允许可取消步骤，进入不可逆步骤后只能转 `cancel_requested` 并等待回滚；`rollback` 仅允许存在完整 `backup_ref` 且作业未处于执行中的状态。状态事件按单调序列写入，SSE/轮询均以事件序号去重，刷新页面可从最后序号续接。

#### 15.14.5 统一策略评估顺序

每个请求必须按以下顺序评估，任一步拒绝即停止：`Host → 身份/会话 → school scope → 授权状态 → 平台安全模式 → 校级安全模式 → 应用层防火墙 → capability → 资源状态`。评估结果、命中的策略版本和拒绝原因写入审计；前端传入的 `school_id`、角色或菜单项不能改变评估上下文。策略读取失败、版本过期或广播未确认时按更严格模式执行并 fail-closed；模式切换只有所有活动实例确认后才向操作者显示成功。

#### 15.14.6 审计 outbox 与预警生命周期

关键事务在同一数据库事务内写入 append-only `audit_outbox`，dispatcher 再写入 WORM 不可变归档；审计主链故障时使用本地 AES-256-GCM 加密 spool，补写 SLA 不超过 5 分钟，并通过独立监控通道产生告警，无法持久化高风险动作审计时阻断动作。事件包含 `event_id`、单调 `sequence`、前一事件哈希、`school_id`、`instance_id`、`scope`、`correlation_id`、`retention_until` 和 `export_hash`；禁止更新或删除，只能追加更正事件。

`security_alerts` 支持 `dedupe_key`、首次/最近发现时间、出现次数、`reopen`、`escalated`、通知重试与回执、责任人和 SLA。完整状态为 `open → acknowledged → assigned → escalated → resolved → closed`；同一问题重现自动 `reopen`，紧急告警不可静默，关闭必须具备处理证据并通过角色校验。

#### 15.14.7 连接、下载与构建硬边界

生产环境 MUST 使用签名且版本固定的受限 agent/egress broker，禁止控制面直接执行任意 shell。目标主机、端口、CIDR、部署路径、命令白名单版本和并发/输出/资源配额均来自已审核配置。SSH host-key 首次登记需人工复核指纹；轮换要求旧、新双指纹重叠窗口，撤销后立即拒绝。

下载解析后固定 IPv4/IPv6 地址，拒绝 loopback、私网、链路本地、保留段和 IPv4-mapped 地址；最多 3 次重定向且每跳复验。压缩包必须检查路径穿越、符号链接、嵌套深度、展开比和文件总量。部署报告必须包含 SBOM、锁文件、registry pin、构建签名和包摘要。

#### 15.14.8 备份恢复验收值

备份使用 AES-256-GCM envelope encryption，数据密钥由 KMS 托管和轮换；数据库与文件在同一 `backup_ref` 下以 quiesce/LSN、manifest 和 SHA-256 保证一致。不可变 WORM 保留至少 30 天；每校 RPO ≤ 15 分钟、RTO ≤ 60 分钟，每月进行恢复演练并记录 `restore_test_at` 与结果。恢复前执行一致性和恶意文件扫描，恢复后重建权限、回连和授权校验；下载、恢复、销毁均需 step-up、双人审批和审计。

#### 15.14.9 实例回连协议

本阶段固定采用 mTLS 设备证书。心跳 API 为 `POST /api/instance/v1/heartbeat`，请求包含 `instance_id`、`device_id`、`seq`、`ts`、`nonce`、`version`、`health` 和 `audit_cursor`；客户端证书在 TLS 层认证，不再添加未定义的证书签名字段。enrollment token TTL 不超过 10 分钟；服务端以 nonce 缓存和单调 `seq` 防重放，允许时钟偏差 ±300 秒。CA/证书轮换保留双证书窗口并支持吊销查询。

默认心跳间隔 60 秒，连续 3 次缺失标记 `degraded`，15 分钟标记 `disconnected` 并告警；超过 15 分钟触发本地只读/冻结。恢复必须调用人工恢复 API，并通过 step-up 与审批。回连仅上传版本、健康摘要和审计游标，不上传学生业务明细。

#### 15.14.10 前端全状态与无障碍验收

部署向导必须覆盖断网、刷新续接、重复提交、事件乱序、SSE/轮询断线、审批阻塞、取消、超时、连接丢失、回滚和恢复；恢复后从最后事件序号继续，重复点击不得创建第二个作业。每种状态均显示可执行下一步和请求 ID。

除截图外，验收必须包含纯键盘完成关键流程、屏幕阅读器读取标题/作用域/状态/错误、`aria-live` 状态播报、模态框焦点进入并循环于对话框内、Esc 关闭且焦点回到触发控件、375px/768px/1024px/1440px 无页面级横向溢出、暗色/高对比度/reduced-motion 和断网恢复。危险操作确认面板必须展示对象、影响范围、不可逆后果、当前模式、请求 ID、回滚点和 step-up 要求。

### 15.15 自审查后的默认运行参数

- SSH 连接超时 ≤10 秒，单命令 ≤15 分钟，单命令输出 ≤10MB，每个目标并发 ≤1。
- 下载响应 ≤2GB，重定向 ≤3 次；解压展开总量 ≤4GB、展开/压缩比 ≤100:1、路径深度 ≤20。
- 策略发布通过版本/ETag 广播到所有 worker，旧缓存最长 30 秒；安全模式只有在所有活动实例确认后才显示切换成功。
- 预警默认 SLA：紧急 5 分钟确认/15 分钟升级，高 15 分钟/60 分钟，中 4 小时/24 小时；超时自动 `escalated` 并写通知回执。紧急预警不可关闭，只能 `resolved` 后由复核人关闭。
- `audit_outbox` 必须与控制面关键业务事务同库同事务；若跨库，必须使用具备事务消息语义的可靠队列并记录原事务 ID，禁止先提交业务后补写审计的无界窗口。

\n