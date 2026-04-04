# 综测计算器微信小程序迁移计划书


**目标：** 在保留现有 Web 端不变的前提下，以 uni-app 框架将综测计算器迁移为微信小程序，面向学生和班委，实现填报、查询、审核等核心功能。

**架构方案：** 采用 uni-app（Vue 3 语法），一套代码同时编译到 H5 和微信小程序；后端 REST API 零改动，仅调整前端请求层和存储层（localStorage → uni.setStorageSync）；管理后台（指标、用户、学期管理）保留 Web 端，小程序不做管理后台。

**技术栈：** uni-app + Vue 3 Composition API + uni-ui 组件库 + 现有 Express/MySQL 后端（不变）

---

## 一、整体规划概览

### 范围界定

| 模块 | 小程序端 | Web 端 |
|------|---------|--------|
| 登录 / 改密 | ✅ | ✅ |
| 首页综测得分总览 | ✅ | ✅ |
| 公告列表 | ✅ | ✅ |
| 申报填报（含附件） | ✅ | ✅ |
| 我的申请记录 + 申诉 | ✅ | ✅ |
| 冲刺模拟 | ✅ | ✅ |
| 班委审核 | ✅（简化版） | ✅ |
| 用户 / 指标 / 学期管理 | ❌（不做） | ✅ |
| PDF / Excel 导出 | ❌（不做） | ✅ |

### 时间估算

| 阶段 | 内容 | 估算工期 |
|------|------|----------|
| 阶段一 | 环境搭建 + 登录 | 1 天 |
| 阶段二 | 首页 + 公告 | 1 天 |
| 阶段三 | 申报填报 | 2-3 天 |
| 阶段四 | 申请记录 + 申诉 | 1-2 天 |
| 阶段五 | 冲刺模拟 | 1 天 |
| 阶段六 | 班委审核 | 1-2 天 |
| 阶段七 | 联调测试 + 提审 | 2-3 天 |
| **合计** | | **约 9-13 天** |

---

## 二、注册与准备（开始编码前必做）

### 步骤 1：注册微信小程序账号

- 访问 https://mp.weixin.qq.com → 立即注册 → 选择「小程序」
- 主体类型选「个人」（免费，满足本项目需求）
- 填写个人身份信息完成认证
- 登录后台 → 设置 → 基本设置，记录 **AppID**（格式：`wx` 开头的字符串）

### 步骤 2：配置合法域名

- 登录小程序后台 → 开发 → 开发设置 → 服务器域名
- 在「request 合法域名」中添加你的后端域名（必须 HTTPS，如 `https://yourdomain.com`）
- 在「uploadFile 合法域名」中同样添加（用于附件上传）
- ⚠️ 域名必须已备案（你的备案正在流程中，等备案完成后再填写）

### 步骤 3：安装开发工具

```bash
# 安装微信开发者工具
# 下载地址：https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html

# 安装 HBuilderX（uni-app 官方 IDE）
# 下载地址：https://www.dcloud.io/hbuilderx.html

# 或使用 CLI 方式（推荐，与现有 npm 工作流一致）
npm install -g @dcloudio/uvm
npx degit dcloudio/uni-preset-vue#vite-ts miniapp
cd miniapp
npm install
```

---

## 三、项目结构设计

```
miniapp/                          # uni-app 项目根目录
├── src/
│   ├── pages/
│   │   ├── login/
│   │   │   └── index.vue         # 登录页
│   │   ├── home/
│   │   │   └── index.vue         # 首页（综测得分 + 公告）
│   │   ├── submit/
│   │   │   └── index.vue         # 申报填报
│   │   ├── records/
│   │   │   └── index.vue         # 我的申请记录
│   │   ├── simulate/
│   │   │   └── index.vue         # 冲刺模拟
│   │   └── audit/
│   │       └── index.vue         # 班委审核（仅班委角色可见）
│   ├── api/
│   │   ├── request.js            # 封装 uni.request（含 token 注入）
│   │   ├── auth.js               # 登录 / 改密接口
│   │   ├── applications.js       # 申报 / 审核接口
│   │   ├── calculate.js          # 得分计算接口
│   │   └── announcements.js      # 公告接口
│   ├── store/
│   │   └── user.js               # 用户状态（Pinia）
│   ├── utils/
│   │   └── score.js              # 评分本地计算（从后端 calculateController 提取）
│   ├── App.vue
│   ├── main.js
│   ├── pages.json                # 页面路由 + TabBar 配置
│   └── manifest.json             # AppID 等小程序配置
├── package.json
└── vite.config.js
```

---

## 四、各阶段详细任务

### 阶段一：环境搭建 + 登录

**涉及文件：**
- 新建：`src/api/request.js`
- 新建：`src/api/auth.js`
- 新建：`src/store/user.js`
- 新建：`src/pages/login/index.vue`
- 修改：`src/pages.json`（配置登录页为入口）

**任务清单：**

- [ ] 用 CLI 初始化 uni-app + Vue 3 项目，填入 AppID
- [ ] 在 `manifest.json` 配置 AppID 和小程序基本信息
- [ ] 封装 `src/api/request.js`：
  - 基础 URL 指向后端域名
  - 自动从 `uni.getStorageSync('token')` 读取 token
  - 自动在 header 中注入 `Authorization: Bearer <token>`
  - 统一处理 401（跳转登录页）
- [ ] 编写 `src/api/auth.js`：`login(username, password)` → `POST /api/auth/login`
- [ ] 编写登录页 `src/pages/login/index.vue`：
  - 用户名 / 密码输入框
  - 登录成功后 token 存入 `uni.setStorageSync('token', ...)`
  - 首次登录（`is_first_login === true`）弹出改密弹窗，改密完成后进入首页
  - 登录成功跳转 `/pages/home/index`
- [ ] 在微信开发者工具中真机预览，验证登录流程

---

### 阶段二：首页综测得分 + 公告

**涉及文件：**
- 新建：`src/api/calculate.js`
- 新建：`src/api/announcements.js`
- 新建：`src/pages/home/index.vue`
- 修改：`src/pages.json`（配置 TabBar）

**任务清单：**

- [ ] 配置 `pages.json` TabBar（4 个 Tab：首页 / 填报 / 记录 / 模拟）
- [ ] 封装 `src/api/calculate.js`：`getScore(userId, semesterId)` → `GET /api/calculate/from-db/:userId/:semesterId`
- [ ] 封装 `src/api/announcements.js`：`getAnnouncements()` → `GET /api/announcements`
- [ ] 编写首页 `src/pages/home/index.vue`：
  - 顶部显示当前用户姓名、学号
  - 综测得分卡片（学习 / 思想道德 / 体美劳 三块分数 + 总分）
  - 得分为 0 或未评时显示「当前学期暂无评测数据」
  - 公告横幅列表（最新 3 条，点击展开全文）
- [ ] 验证首页数据加载与展示

---

### 阶段三：申报填报（核心，复杂度高）

**涉及文件：**
- 新建：`src/api/applications.js`
- 新建：`src/pages/submit/index.vue`

**任务清单：**

- [ ] 封装 `src/api/applications.js`：
  - `getMetrics()` → `GET /api/metrics`（获取指标树）
  - `getDraft(userId, semesterId)` → `GET /api/drafts/:userId/:semesterId`
  - `saveDraft(userId, semesterId, data)` → `PUT /api/drafts/:userId/:semesterId`
  - `submitApplication(data)` → `POST /api/applications`
  - `uploadAttachment(filePath)` → `uni.uploadFile` → `POST /api/upload`
- [ ] 编写填报页 `src/pages/submit/index.vue`：
  - 加载指标树，按一级 / 二级分类分组渲染
  - 每项指标显示：名称、最高分、勾选框
  - 勾选后展开：分值输入 + 说明文字框 + 附件上传按钮
  - 附件上传使用 `uni.chooseMedia` + `uni.uploadFile`，回显文件名
  - 底部「保存草稿」按钮 + 「提交申报」按钮
  - 进入页面时自动读取草稿回填
  - 提交前校验必填项，确认弹窗后提交
- [ ] 在开发者工具中测试完整填报流程（含附件上传）

---

### 阶段四：申请记录 + 申诉

**涉及文件：**
- 新建：`src/pages/records/index.vue`

**任务清单：**

- [ ] 复用 `src/api/applications.js`，补充：
  - `getMyApplications(semesterId)` → `GET /api/applications?semesterId=...`
  - `getLogs(applicationId)` → `GET /api/applications/:id/logs`
  - `submitAppeal(applicationId, reason)` → `POST /api/appeals`
- [ ] 编写记录页 `src/pages/records/index.vue`：
  - 申请列表卡片（状态标签：待审核 / 已通过 / 已驳回）
  - 点击卡片展开：审核时间线（从 `/logs` 接口获取）
  - 「已驳回」状态显示「发起申诉」按钮，弹窗填写申诉原因后提交
- [ ] 验证状态流转与申诉提交

---

### 阶段五：冲刺模拟

**涉及文件：**
- 新建：`src/utils/score.js`
- 新建：`src/pages/simulate/index.vue`

**任务清单：**

- [ ] 从后端 `server/src/controllers/calculateController.js` 提取核心评分逻辑，移植到 `src/utils/score.js`（纯 JS，无 Node.js 依赖）
- [ ] 编写模拟页 `src/pages/simulate/index.vue`：
  - 与填报页相同的指标勾选表单（复用组件）
  - 实时计算得分（调用 `score.js` 本地计算，不请求后端）
  - 底部显示三大类得分 + 总分预览
- [ ] 验证本地计算结果与后端计算结果一致

---

### 阶段六：班委审核（简化版）

**涉及文件：**
- 新建：`src/pages/audit/index.vue`

**任务清单：**

- [ ] 复用 `src/api/applications.js`，补充：
  - `getApplicationsForAudit(semesterId)` → `GET /api/applications?role=committee`
  - `reviewApplication(id, action, comment)` → `PUT /api/applications/:id/review`
  - `batchReview(ids, action)` → `POST /api/applications/batch-review`
- [ ] 编写审核页 `src/pages/audit/index.vue`：
  - 仅 `class_committee` 角色可见此 Tab（登录后根据 role 判断 TabBar 是否显示）
  - 待审核列表（显示申请人、指标名、申请分值）
  - 点击展开：查看申请详情 + 附件链接
  - 「通过」/「驳回」按钮，驳回需填写原因
  - 顶部「全选 + 批量通过」快捷操作
- [ ] 验证审核流程与状态回显

---

### 阶段七：联调测试 + 提审上线

**任务清单：**

- [ ] 在微信开发者工具中完整走通所有角色的核心流程：
  - 学生：登录 → 填报 → 查看记录 → 申诉
  - 班委：登录 → 查看待审核 → 审核通过/驳回
- [ ] 真机测试（Android + iOS 各一台）
- [ ] 检查小程序后台「合法域名」配置完整
- [ ] 确认备案域名已生效
- [ ] 提交小程序审核（个人主体审核通常 1-3 个工作日）
- [ ] 审核通过后点击「发布」

---

## 五、关键技术适配对照表

| Web 端写法 | 小程序（uni-app）写法 |
|-----------|---------------------|
| `axios.get(url)` | `uni.request({ url, method: 'GET' })` 或封装后的 `request.get(url)` |
| `localStorage.setItem('token', v)` | `uni.setStorageSync('token', v)` |
| `localStorage.getItem('token')` | `uni.getStorageSync('token')` |
| `<input type="file">` | `uni.chooseMedia()` + `uni.uploadFile()` |
| `router.push('/home')` | `uni.switchTab({ url: '/pages/home/index' })` |
| `router.push('/detail')` | `uni.navigateTo({ url: '/pages/detail/index' })` |
| `element-plus` 组件 | `uni-ui` 组件（`uni-card`、`uni-list`、`uni-popup` 等） |
| `import.meta.env.VITE_API_URL` | `manifest.json` 中配置或常量文件 `src/config.js` |

---

## 六、流程图

### 整体开发流程

```
┌─────────────────────────────────────────────────────┐
│                   开始前提条件                        │
│  域名备案完成 → 注册小程序账号 → 配置合法域名           │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│              阶段一：环境搭建 + 登录                   │
│  CLI 初始化 uni-app → 封装 request.js → 实现登录页    │
│  ✓ 验证：能正常登录并跳转首页                          │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│              阶段二：首页 + 公告                       │
│  配置 TabBar → 接入得分 API → 接入公告 API             │
│  ✓ 验证：首页正确显示综测得分和公告                     │
└────────────────────┬────────────────────────────────┘
                     │
          ┌──────────┴──────────┐
          ▼                     ▼
┌──────────────────┐   ┌──────────────────┐
│  阶段三：申报填报  │   │  阶段五：冲刺模拟  │
│  指标树渲染       │   │  提取评分逻辑到   │
│  附件上传         │   │  score.js 本地    │
│  草稿保存/提交    │   │  实时计算展示     │
└────────┬─────────┘   └────────┬─────────┘
         │                      │
         ▼                      │
┌──────────────────┐            │
│  阶段四：申请记录  │            │
│  状态展示         │            │
│  审核时间线        │            │
│  发起申诉         │            │
└────────┬─────────┘            │
         │                      │
         └──────────┬───────────┘
                    ▼
┌─────────────────────────────────────────────────────┐
│              阶段六：班委审核                          │
│  审核列表 → 通过/驳回 → 批量操作                       │
│  ✓ 验证：审核状态正确回流到学生端                       │
└────────────────────┬────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────┐
│              阶段七：联调测试 + 提审                   │
│  完整流程真机测试 → 提交微信审核 → 等待 1-3 工作日      │
│  审核通过 → 发布上线                                   │
└─────────────────────────────────────────────────────┘
```

### 用户角色流程

```
【学生角色】

登录
  │
  ├─► 首页：查看综测得分总览 + 公告
  │
  ├─► 填报：选择指标 → 填写分值/说明 → 上传附件
  │         ├─ 保存草稿（可随时继续）
  │         └─ 提交申报 → 等待班委审核
  │
  ├─► 记录：查看历史申报状态
  │         ├─ 已通过 → 查看时间线
  │         └─ 已驳回 → 发起申诉 → 填写理由 → 提交
  │
  └─► 模拟：模拟勾选指标 → 实时预览得分

【班委角色】

登录（多出「审核」Tab）
  │
  ├─► 首页（同学生）
  │
  ├─► 填报（同学生）
  │
  ├─► 记录（同学生）
  │
  ├─► 模拟（同学生）
  │
  └─► 审核：查看待审核列表
            ├─ 查看申请详情 + 附件
            ├─ 通过（可批量）
            └─ 驳回（需填写原因）
```

---

## 七、风险与注意事项

| 风险点 | 说明 | 应对方案 |
|--------|------|----------|
| 域名备案未完成 | 小程序正式版必须 HTTPS + 备案域名 | 开发阶段在开发者工具「不校验合法域名」模式下开发，等备案完成再提审 |
| 个人主体限制 | 不支持微信支付、手机号获取 | 本项目无需这两个功能，不影响 |
| 附件上传格式 | 小程序 `wx.chooseMedia` 支持图片/视频，不支持直接选 PDF | 引导用户上传图片格式佐证材料，或告知用户将 PDF 截图后上传 |
| 评分逻辑同步 | 后端评分规则更新后 `score.js` 需同步更新 | 冲刺模拟可改为调后端接口计算，避免双份逻辑 |
| 审核时间 | 微信个人小程序审核通常 1-7 天不等 | 提前准备好审核材料（类目选「工具 > 效率」），截图备好功能说明 |
