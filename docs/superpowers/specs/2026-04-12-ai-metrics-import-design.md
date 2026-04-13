# AI 指标文档识别导入 — 设计规格

**日期：** 2026-04-12
**状态：** 已批准
**版本：** v1.0

---

## 背景与目标

当前综测计算器的指标体系需要管理员手动逐条录入，效率低下。各学院的综测评价办法通常以 Word 或 PDF 文档形式存在。本功能通过 AI（DeepSeek）自动解析上传的文档，提取指标分类和评分规则，经管理员审核确认后批量写入数据库，大幅降低录入成本。

---

## 功能范围

### 核心流程

1. 管理员上传 `.docx` 或 `.pdf` 格式的综测评价办法文档
2. 后端提取文档纯文本，调用 DeepSeek API 解析指标结构
3. 前端展示解析结果（可编辑预览表格）
4. 管理员确认后，批量写入 `metric_categories` 和 `metrics` 表

### 权限控制

- 仅 `college_admin`（院学工办）和 `school_admin` 可访问此功能
- `student`、`class_committee`、`counselor` 无权访问

---

## 技术方案

### 后端

| 组件 | 职责 |
|------|------|
| `server/src/services/documentParser.js` | 从 .docx/.pdf 提取纯文本 |
| `server/src/services/deepseekService.js` | 调用 DeepSeek API，返回结构化 JSON |
| `server/src/controllers/metricsImportController.js` | parse 和 confirm 两个 handler |
| `server/src/routes/metricsImport.js` | 路由定义，注册到 index.js |

**依赖包：**
- `mammoth` — .docx 转纯文本
- `pdf-parse` — .pdf 转纯文本
- `openai` — DeepSeek API（OpenAI 兼容格式）

**新增环境变量：**
- `DEEPSEEK_API_KEY` — DeepSeek API 密钥

### API 端点

```
POST /api/metrics-import/parse
  - multipart/form-data, field: "document"
  - 权限: college_admin, school_admin
  - 返回: { success, data: { categories: [...], metrics: [...] } }

POST /api/metrics-import/confirm
  - JSON body: { college_id, categories: [...], metrics: [...] }
  - 权限: college_admin, school_admin
  - 返回: { success, data: { categoriesCreated, metricsCreated } }
```

### DeepSeek 提示词结构

系统提示要求模型输出严格 JSON，格式如下：

```json
{
  "categories": [
    { "name": "学习成绩", "level": 1, "sort_order": 1 },
    { "name": "专业技能", "level": 2, "parent_name": "学习成绩", "sort_order": 1 }
  ],
  "metrics": [
    {
      "category_name": "专业技能",
      "name": "英语四级",
      "description": "通过CET-4获得加分",
      "score_type": "fixed",
      "score_value": 4,
      "max_score": 4,
      "is_deduction": false,
      "is_one_time": true,
      "requires_proof": true
    }
  ]
}
```

`score_type` 枚举：`fixed`（固定分）/ `tiered`（分档计分）/ `formula`（公式）

### 前端

在 `MetricsManage.vue` 中：
- 顶部操作栏新增「AI 导入」按钮（仅 college_admin/school_admin 可见）
- 点击弹出上传对话框（el-dialog）
- 上传后显示加载状态（解析中...）
- 解析完成后展示可编辑预览表格（分类列表 + 指标列表）
- 底部「确认导入」按钮触发 confirm 接口

---

## 数据库写入逻辑

**confirm 接口执行顺序：**

1. 开启事务
2. 按 level 顺序插入 `metric_categories`（先一级，再二级），记录 name→id 映射
3. 用映射关系填充 `category_id`，批量插入 `metrics`
4. 提交事务

**冲突处理：** 同名分类已存在时跳过插入，复用已有 id（`INSERT IGNORE` 或先查询）

---

## 文件上传限制

- 格式：`.docx`、`.pdf`
- 大小：最大 10MB（复用现有 multer 配置，扩展 mimetype 白名单）

---

## 错误处理

| 场景 | HTTP 状态 | 错误信息 |
|------|-----------|----------|
| 文件格式不支持 | 400 | "仅支持 .docx 和 .pdf 格式" |
| 文件过大 | 413 | "文件大小不能超过 10MB" |
| DeepSeek API 失败 | 502 | "AI 解析服务暂时不可用，请稍后重试" |
| 解析结果为空 | 422 | "未能从文档中识别出有效指标，请检查文档格式" |
| 数据库写入失败 | 500 | "导入失败，请重试" |

---

## 不在范围内

- 自动覆盖/更新已有指标（本期只做新增）
- 解析历史记录
- 多文档批量上传
- 解析进度实时推送（WebSocket）
