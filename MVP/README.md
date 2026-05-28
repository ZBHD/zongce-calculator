# 综测智评平台 · 社区版 MVP

> 开箱即用的学生综合测评在线管理与计算系统，面向高校「无代码配置规则 + 全流程在线管理」需求。

**在线演示**：[https://zhangzixuan2007.cn/zongceMVP](https://zhangzixuan2007.cn/zongceMVP)

---

## 功能概览

### 多角色体系

| 角色 | 核心能力 |
|------|---------|
| 学生 | 填报申报、查看得分、冲刺模拟、申诉 |
| 班委 | 审核本班申报、填报进度管理、个人填报 |
| 辅导员 | 确认/退回班委提交、管辖班级进度总览 |
| 院学工办 | 学院内用户管理、审核汇总、指标配置 |
| 校学工办 | 全校统计、学院管理、指标/学期/公告管理 |

### 核心功能

- **动态指标引擎** — 支持固定分值(fixed)、分级计分(tiered)、公式计算(formula) 三种类型，指标树可在线配置
- **全流程在线** — 学生填报 → 班委审核 → 辅导员确认 → 学院汇总，五阶段工作流可视化
- **综测计算** — 自动按规则（学习成绩 60 分 + 思想道德 25 分 + 体美劳 15 分）计分，含上限封顶、一次性证书、团队前 7 名等复杂规则
- **冲刺模拟** — 学生可实时模拟各项加分，预测综测总分
- **Excel 导出** — 综测排名、成绩排名一键导出
- **附件上传** — 证明材料在线上传，支持图片/文档多格式
- **公告系统** — 定向推送（按角色/班级），紧急公告横幅提醒
- **暗色模式** — 全站双主题，用户可切换

---

## 技术栈

| 层 | 技术 |
|----|------|
| 前端 | Vue 3.5 + Vite 6 + Vue Router 4 + Element Plus 2.13 + Axios |
| 后端 | Node.js + Express 4.18（CommonJS） |
| 数据库 | MariaDB 10.4 / MySQL 8，mysql2 连接池 |
| 鉴权 | JWT（Bearer Token），HS256 签名 |
| 文件上传 | multer，存 `server/uploads/` |
| 进程管理 | PM2 |
| 反向代理 | Nginx |

---

## 目录结构

```
MVP/
├── client/                     # 前端 Vue 3 项目
│   ├── src/
│   │   ├── main.js             # 入口：Vue + ElementPlus + Router
│   │   ├── App.vue             # 根组件
│   │   ├── router/index.js     # 路由表 + 导航守卫
│   │   ├── views/              # 页面组件
│   │   │   ├── Login.vue       # 登录页（含版本号）
│   │   │   ├── Register.vue    # 注册页
│   │   │   ├── Verify.vue      # 邮箱验证
│   │   │   ├── ClassSetup.vue  # 班委首次登录班级设置
│   │   │   ├── Home.vue        # 主 Shell（侧边栏 + 面板路由）
│   │   │   ├── Submission.vue  # 综测填报
│   │   │   ├── Audit.vue       # 审核
│   │   │   ├── UserManage.vue  # 用户管理
│   │   │   ├── MetricsManage.vue # 指标管理
│   │   │   └── SemesterManage.vue # 学期管理
│   │   ├── components/         # 子组件
│   │   │   ├── MyApps.vue      # 我的申请记录
│   │   │   ├── SimulatePanel.vue # 冲刺模拟
│   │   │   ├── CommitteeHome.vue # 班委工作台
│   │   │   ├── SchoolHome.vue  # 校学工办首页
│   │   │   ├── CollegeHome.vue # 院学工办首页
│   │   │   ├── CounselorHome.vue # 辅导员首页
│   │   │   ├── WorkflowProgress.vue # 工作流进度
│   │   │   ├── AnnouncementsManage.vue # 公告管理
│   │   │   └── ...             # 其他业务组件
│   │   └── utils/              # 工具函数
│   ├── vite.config.js
│   └── .env                    # VITE_API_URL
│
└── server/                     # 后端 Express 项目
    ├── src/
    │   ├── index.js            # Express 入口，注册路由
    │   ├── config/
    │   │   └── dbManager.js    # 主库 + Slot 库连接池管理
    │   ├── middleware/
    │   │   ├── auth.js         # JWT 鉴权 + 角色校验
    │   │   ├── dbRouter.js     # Slot 数据库路由中间件
    │   │   └── upload.js       # multer 文件上传配置
    │   ├── controllers/        # 业务逻辑
    │   ├── routes/             # 路由模块
    │   └── services/           # 邮件等服务
    ├── schema-slot.sql         # Slot 库建表 + 默认指标
    └── .env                    # 环境变量
```

---

## 架构设计

### 多租户 Slot 数据库

系统采用**主库 + Slot 库**架构实现数据隔离：

- **主库 `zongce_master`**：存储用户账号、数据库池分配表（`db_pool`）
- **Slot 库 `zongce_slot_N`**：每个班级分配独立数据库，含学生、指标、申报、学期等业务表

请求流程：`JWT 解析 → 获取 slot_id → dbRouter 中间件路由到对应 Slot 库`

### 前端面板路由

Home.vue 是唯一的 Shell 组件，通过 `route.meta.panel` 驱动面板切换，避免嵌套路由导致的白屏问题：

```
/committee/dashboard   → committee-home
/committee/submission  → committee-submission
/student/welcome       → welcome
/student/submission    → submission
...
```

### API 路由汇总（`/api` 前缀）

| 模块 | 路由文件 | 说明 |
|------|----------|------|
| 认证 | `routes/auth.js` | 登录/登出/改密/登录日志 |
| 用户 | `routes/users.js` | 用户 CRUD + 批量导入 |
| 学生 | `routes/students.js` | 学生信息查询 |
| 指标 | `routes/metrics.js` | 指标树 CRUD |
| 申报 | `routes/applications.js` | 提交/查询/审核/批量审核 |
| 申诉 | `routes/appeals.js` | 申诉发起与处理 |
| 学期 | `routes/semesters.js` | 创建/激活/归档 |
| 草稿 | `routes/drafts.js` | 草稿保存/读取 |
| 上传 | `routes/upload.js` | 附件上传 |
| 计算 | `routes/calculate.js` | 综测分数计算 |
| 导出 | `routes/export.js` | Excel 排名导出 |
| 公告 | `routes/announcements.js` | 公告 CRUD |

---

## 快速开始

### 环境要求

- Node.js ≥ 18
- MariaDB 10.4+ 或 MySQL 8+
- npm 或 pnpm

### 1. 克隆项目

```bash
git clone https://github.com/your-repo/zongce-calculator_stable_version.git
cd zongce-calculator_stable_version/MVP
```

### 2. 配置数据库

```bash
# 登录 MySQL/MariaDB
mysql -u root -p

# 创建主库
CREATE DATABASE zongce_master DEFAULT CHARSET utf8mb4 COLLATE utf8mb4_general_ci;
USE zongce_master;

# 创建用户表和数据库池表
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(100) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('student','class_committee','college_admin','school_admin','counselor') NOT NULL,
  name VARCHAR(50),
  student_id VARCHAR(20),
  class_name VARCHAR(50),
  college_id INT,
  slot_id INT,
  is_first_login TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS db_pool (
  id INT AUTO_INCREMENT PRIMARY KEY,
  db_name VARCHAR(64) NOT NULL UNIQUE,
  status ENUM('available','assigned') DEFAULT 'available',
  assigned_to INT NULL,
  assigned_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 3. 配置后端

```bash
cd server

# 安装依赖
npm install

# 创建环境变量
cp .env.example .env
```

编辑 `server/.env`：

```env
PORT=3001
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password
MASTER_DB_NAME=zongce_master
JWT_SECRET=your_jwt_secret_at_least_32_characters_long
NODE_ENV=development
```

### 4. 配置前端

```bash
cd client

# 安装依赖
npm install

# 创建环境变量
echo 'VITE_API_URL=/zongceMVP/api' > .env
```

### 5. 启动开发服务器

```bash
# 终端 1：后端
cd server && npm run dev

# 终端 2：前端
cd client && npm run dev
```

访问 `http://localhost:5173/zongceMVP/`

### 6. 生产构建

```bash
cd client && npm run build
# 产物输出到 client/dist/，部署到 Nginx 静态目录
```

---

## 生产部署

### Nginx 配置示例

```nginx
location /zongceMVP/api/ {
    proxy_pass http://127.0.0.1:3001/api/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
}

location /zongceMVP/uploads/ {
    proxy_pass http://127.0.0.1:3001/uploads/;
}

location /zongceMVP/ {
    alias /www/wwwroot/zongce_web/zongceMVP/client/dist/;
    try_files $uri $uri/ /zongceMVP/index.html;
}

location /zongceMVP {
    return 301 /zongceMVP/;
}
```

### PM2 启动

```bash
cd server
pm2 start src/index.js --name zongce-mvp-server
pm2 save
```

---

## 默认指标体系

基于《信息工程学院学生综合测评计分办法（2024版试行）》，总分 **100 分**：

| 类别 | 分值 | 说明 |
|------|------|------|
| 学习成绩 | 60 分 | 专业成绩 50 分 + 专业技能 10 分 |
| 思想道德素质 | 25 分 | 基础分 8 分 + 实践 17 分 |
| 体美劳素质 | 15 分 | 实践 15 分（无基础分） |

指标通过 `schema-slot.sql` 初始化，支持在线管理修改。

---

## 安全

- JWT Bearer Token 鉴权，HS256 签名
- CORS 白名单
- 登录速率限制（15 分钟 15 次）
- API 全局限流（200 次/分钟）
- Helmet 安全头
- 文件上传类型校验
- Slot 数据库隔离，行级权限控制

---

## License

MIT
