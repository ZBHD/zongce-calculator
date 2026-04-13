# AI 指标文档识别导入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 允许 college_admin/school_admin 上传综测评价办法文档（.docx/.pdf），由 DeepSeek AI 自动解析指标结构，经管理员预览编辑后批量写入数据库。

**Architecture:** 纯后端解析架构——前端上传文件到 `/api/metrics-import/parse`，后端用 mammoth/pdf-parse 提取文本后调用 DeepSeek API，返回结构化 JSON；前端展示可编辑预览表格，确认后调用 `/api/metrics-import/confirm` 批量写库。DeepSeek API Key 仅存于服务端环境变量，不暴露给前端。

**Tech Stack:** Node.js/Express（后端）、mammoth（.docx 解析）、pdf-parse（.pdf 解析）、openai npm 包（DeepSeek OpenAI 兼容接口）、Vue 3 + Element Plus（前端预览 UI）

---

## 文件结构

| 操作 | 文件 | 职责 |
|------|------|------|
| 新建 | `server/src/services/documentParser.js` | 从 .docx/.pdf 提取纯文本 |
| 新建 | `server/src/services/deepseekService.js` | 调用 DeepSeek API，返回结构化 JSON |
| 新建 | `server/src/controllers/metricsImportController.js` | parse 和 confirm 两个 handler |
| 新建 | `server/src/routes/metricsImport.js` | 路由定义 |
| 修改 | `server/src/index.js` | 注册 metricsImport 路由 |
| 修改 | `server/src/middleware/upload.js` | 扩展 fileFilter 支持 .docx |
| 修改 | `client/src/views/MetricsManage.vue` | 新增 AI 导入按钮、上传对话框、预览表格 |

---

## Task 1: 安装后端依赖

**Files:**
- Modify: `server/package.json`（npm install 自动更新）

- [ ] **Step 1: 安装依赖**

```bash
cd server
npm install mammoth pdf-parse openai
```

Expected output: 3 packages added, no errors.

- [ ] **Step 2: 验证安装**

```bash
node -e "require('mammoth'); require('pdf-parse'); require('openai'); console.log('OK')"
```

Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add server/package.json server/package-lock.json
git commit -m "chore: install mammoth, pdf-parse, openai for AI metrics import"
```

---

## Task 2: 扩展 upload.js 支持 .docx

**Files:**
- Modify: `server/src/middleware/upload.js`

- [ ] **Step 1: 修改 fileFilter**

将 `server/src/middleware/upload.js` 中的 `allowed` 数组和错误信息替换：

```js
const allowed = ['.jpg', '.jpeg', '.png', '.pdf', '.heic', '.heif', '.webp', '.docx'];
if (allowed.includes(ext)) cb(null, true);
else cb(new Error('仅支持 JPG/PNG/PDF/HEIC/WebP/DOCX 格式'));
```

- [ ] **Step 2: 验证语法**

```bash
node -e "require('./server/src/middleware/upload.js'); console.log('OK')"
```

Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add server/src/middleware/upload.js
git commit -m "feat: allow .docx uploads in multer fileFilter"
```

---

## Task 3: 创建 documentParser.js

**Files:**
- Create: `server/src/services/documentParser.js`

- [ ] **Step 1: 创建文件**

```js
// server/src/services/documentParser.js
const mammoth = require('mammoth');
const pdfParse = require('pdf-parse');
const path = require('path');

/**
 * 从文件路径提取纯文本
 * @param {string} filePath 绝对路径
 * @param {string} originalName 原始文件名（用于判断扩展名）
 * @returns {Promise<string>} 提取的纯文本
 */
async function extractText(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.docx') {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }
  if (ext === '.pdf') {
    const fs = require('fs');
    const buffer = fs.readFileSync(filePath);
    const result = await pdfParse(buffer);
    return result.text;
  }
  throw new Error(`不支持的文件格式：${ext}`);
}

module.exports = { extractText };
```

- [ ] **Step 2: 验证语法**

```bash
node -e "require('./server/src/services/documentParser.js'); console.log('OK')"
```

Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add server/src/services/documentParser.js
git commit -m "feat: add documentParser service for docx/pdf text extraction"
```

---

## Task 4: 创建 deepseekService.js

**Files:**
- Create: `server/src/services/deepseekService.js`

- [ ] **Step 1: 创建文件**

```js
// server/src/services/deepseekService.js
const OpenAI = require('openai');

const SYSTEM_PROMPT = `你是一个专业的高校综合测评规则解析助手。
用户会提供一份综测评价办法的文档文本，你需要从中提取所有指标分类和评分规则。

请严格按照以下 JSON 格式输出，不要输出任何其他内容：
{
  "categories": [
    { "name": "一级分类名", "level": 1, "sort_order": 1 },
    { "name": "二级分类名", "level": 2, "parent_name": "一级分类名", "sort_order": 1 }
  ],
  "metrics": [
    {
      "category_name": "所属二级分类名（若无二级则填一级分类名）",
      "name": "指标名称",
      "description": "简要说明（可为空字符串）",
      "score_type": "fixed",
      "score_value": 4,
      "max_score": 4,
      "is_deduction": false,
      "is_one_time": true,
      "requires_proof": true
    }
  ]
}

score_type 说明：
- fixed：固定分值，score_value 为具体分数
- tiered：分档计分，score_value 填最高档分数，description 中说明各档规则
- formula：公式计算（如课程平均分×50%），score_value 填 0，description 中说明公式

is_deduction：true 表示扣分项，false 表示加分项
is_one_time：true 表示只能获得一次（如证书类）
requires_proof：true 表示需要上传证明材料`;

/**
 * 调用 DeepSeek API 解析文档文本，返回结构化指标数据
 * @param {string} documentText 文档纯文本
 * @returns {Promise<{categories: Array, metrics: Array}>}
 */
async function parseMetricsFromText(documentText) {
  if (!process.env.DEEPSEEK_API_KEY) {
    throw new Error('DEEPSEEK_API_KEY 未配置');
  }

  const client = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY,
    baseURL: 'https://api.deepseek.com',
  });

  const response = await client.chat.completions.create({
    model: 'deepseek-chat',
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: `请解析以下综测评价办法文档：\n\n${documentText}` },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
  });

  const content = response.choices[0].message.content;
  const parsed = JSON.parse(content);

  if (!parsed.categories || !parsed.metrics) {
    throw new Error('AI 返回格式不符合预期');
  }

  return parsed;
}

module.exports = { parseMetricsFromText };
```

- [ ] **Step 2: 验证语法**

```bash
node -e "require('./server/src/services/deepseekService.js'); console.log('OK')"
```

Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add server/src/services/deepseekService.js
git commit -m "feat: add deepseekService for AI metrics extraction"
```

---

## Task 5: 创建 metricsImportController.js

**Files:**
- Create: `server/src/controllers/metricsImportController.js`

- [ ] **Step 1: 创建文件**

```js
// server/src/controllers/metricsImportController.js
const fs = require('fs');
const { extractText } = require('../services/documentParser');
const { parseMetricsFromText } = require('../services/deepseekService');
const pool = require('../config/db');

/**
 * POST /api/metrics-import/parse
 * 上传文档 → 提取文本 → AI 解析 → 返回预览数据
 */
async function parse(req, res) {
  if (!req.file) {
    return res.status(400).json({ success: false, message: '请上传文件' });
  }

  const filePath = req.file.path;
  try {
    const text = await extractText(filePath, req.file.originalname);
    if (!text || text.trim().length < 50) {
      return res.status(422).json({ success: false, message: '未能从文档中识别出有效内容，请检查文档格式' });
    }

    const result = await parseMetricsFromText(text);

    if (!result.metrics || result.metrics.length === 0) {
      return res.status(422).json({ success: false, message: '未能从文档中识别出有效指标，请检查文档格式' });
    }

    return res.json({ success: true, data: result });
  } catch (err) {
    if (err.message && err.message.includes('DEEPSEEK_API_KEY')) {
      return res.status(502).json({ success: false, message: 'AI 解析服务未配置，请联系管理员' });
    }
    if (err.status >= 500 || err.code === 'ECONNREFUSED') {
      return res.status(502).json({ success: false, message: 'AI 解析服务暂时不可用，请稍后重试' });
    }
    console.error('[metricsImport] parse error:', err);
    return res.status(500).json({ success: false, message: err.message || '解析失败' });
  } finally {
    // 解析完成后删除临时文件
    fs.unlink(filePath, () => {});
  }
}

/**
 * POST /api/metrics-import/confirm
 * 接收前端确认的数据，批量写入 metric_categories 和 metrics
 */
async function confirm(req, res) {
  const { college_id, categories, metrics } = req.body;

  if (!Array.isArray(categories) || !Array.isArray(metrics)) {
    return res.status(400).json({ success: false, message: '数据格式错误' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 按 level 排序，先插一级再插二级
    const sorted = [...categories].sort((a, b) => a.level - b.level);
    const nameToId = {};

    for (const cat of sorted) {
      const parentId = cat.parent_name ? nameToId[cat.parent_name] || null : null;
      // 同名分类已存在则复用
      const [existing] = await conn.query(
        'SELECT id FROM metric_categories WHERE name = ? AND (parent_id <=> ?)',
        [cat.name, parentId]
      );
      if (existing.length > 0) {
        nameToId[cat.name] = existing[0].id;
      } else {
        const [result] = await conn.query(
          'INSERT INTO metric_categories (parent_id, name, level, sort_order) VALUES (?, ?, ?, ?)',
          [parentId, cat.name, cat.level, cat.sort_order || 0]
        );
        nameToId[cat.name] = result.insertId;
      }
    }

    let metricsCreated = 0;
    for (const m of metrics) {
      const categoryId = nameToId[m.category_name] || null;
      await conn.query(
        `INSERT INTO metrics
          (college_id, category_id, name, description, score_type, score_value, max_score, is_deduction, is_one_time, requires_proof, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          college_id || null,
          categoryId,
          m.name,
          m.description || '',
          m.score_type || 'fixed',
          m.score_value ?? 0,
          m.max_score ?? m.score_value ?? 0,
          m.is_deduction ? 1 : 0,
          m.is_one_time ? 1 : 0,
          m.requires_proof ? 1 : 0,
          m.sort_order || 0,
        ]
      );
      metricsCreated++;
    }

    await conn.commit();
    return res.json({
      success: true,
      data: { categoriesCreated: Object.keys(nameToId).length, metricsCreated },
    });
  } catch (err) {
    await conn.rollback();
    console.error('[metricsImport] confirm error:', err);
    return res.status(500).json({ success: false, message: '导入失败，请重试' });
  } finally {
    conn.release();
  }
}

module.exports = { parse, confirm };
```

- [ ] **Step 2: 验证语法**

```bash
node -e "require('./server/src/controllers/metricsImportController.js'); console.log('OK')"
```

Expected: `OK`

- [ ] **Step 3: Commit**

```bash
git add server/src/controllers/metricsImportController.js
git commit -m "feat: add metricsImportController with parse and confirm handlers"
```

---

## Task 6: 创建路由并注册到 index.js

**Files:**
- Create: `server/src/routes/metricsImport.js`
- Modify: `server/src/index.js`

- [ ] **Step 1: 创建路由文件**

```js
// server/src/routes/metricsImport.js
const express = require('express');
const router = express.Router();
const upload = require('../middleware/upload');
const { requireAuth, requireRole } = require('../middleware/auth');
const { parse, confirm } = require('../controllers/metricsImportController');

router.use(requireAuth);
router.use(requireRole('college_admin', 'school_admin'));

router.post('/parse', upload.single('document'), parse);
router.post('/confirm', confirm);

module.exports = router;
```

- [ ] **Step 2: 在 index.js 注册路由**

在 `server/src/index.js` 的路由注册区域（`app.use('/api/workflow', workflowRouter);` 之后）添加：

```js
const metricsImportRouter = require('./routes/metricsImport');
// ...（已有路由）
app.use('/api/metrics-import', metricsImportRouter);
```

同时在文件顶部 require 区域添加对应的 require 语句（与其他路由 require 放在一起）：

```js
const metricsImportRouter = require('./routes/metricsImport');
```

- [ ] **Step 3: 验证服务器启动**

```bash
cd server && node -e "
process.env.JWT_SECRET='test';
process.env.PORT='3099';
const app = require('./src/index.js');
" 2>&1 | head -5
```

Expected: 包含 `服务器运行在` 或无报错退出。

- [ ] **Step 4: Commit**

```bash
git add server/src/routes/metricsImport.js server/src/index.js
git commit -m "feat: register metrics-import routes (parse + confirm)"
```

---

## Task 7: 前端 — AI 导入按钮与上传对话框

**Files:**
- Modify: `client/src/views/MetricsManage.vue`

> 注意：此任务前必须先调用 `frontend-design` skill。

- [ ] **Step 1: 在 `<script setup>` 中添加导入相关状态和函数**

在 `MetricsManage.vue` 的 `<script setup>` 末尾（`</script>` 之前）添加：

```js
// ---- AI 导入 ----
const userRole = ref(JSON.parse(localStorage.getItem('user') || '{}').role || '')
const importDialogVisible = ref(false)
const importStep = ref('upload') // 'upload' | 'parsing' | 'preview'
const importFile = ref(null)
const importParsed = ref({ categories: [], metrics: [] })
const importConfirming = ref(false)

function openImportDialog() {
  importStep.value = 'upload'
  importFile.value = null
  importParsed.value = { categories: [], metrics: [] }
  importDialogVisible.value = true
}

function handleFileChange(e) {
  importFile.value = e.target.files[0] || null
}

async function startParse() {
  if (!importFile.value) return ElMessage.warning('请先选择文件')
  importStep.value = 'parsing'
  try {
    const fd = new FormData()
    fd.append('document', importFile.value)
    const res = await ax.post('/metrics-import/parse', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    importParsed.value = res.data.data
    importStep.value = 'preview'
  } catch (e) {
    importStep.value = 'upload'
    ElMessage.error(e.response?.data?.message || 'AI 解析失败，请重试')
  }
}

async function confirmImport() {
  importConfirming.value = true
  try {
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    const res = await ax.post('/metrics-import/confirm', {
      college_id: user.college_id || null,
      categories: importParsed.value.categories,
      metrics: importParsed.value.metrics,
    })
    ElMessage.success(`导入成功：${res.data.data.metricsCreated} 条指标`)
    importDialogVisible.value = false
    fetchTree()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '导入失败')
  } finally {
    importConfirming.value = false
  }
}
```

- [ ] **Step 2: 在模板中添加 AI 导入按钮**

找到 `<div class="page-head">` 内的按钮区域，在 `+ 新增顶级指标` 按钮旁边添加：

```html
<button
  v-if="userRole === 'college_admin' || userRole === 'school_admin'"
  class="btn-secondary"
  @click="openImportDialog"
>
  AI 导入
</button>
```

- [ ] **Step 3: 添加 AI 导入对话框**

在 `</template>` 之前（现有 `el-dialog` 之后）添加：

```html
<!-- AI 导入对话框 -->
<el-dialog v-model="importDialogVisible" title="AI 识别导入指标" width="680px" :close-on-click-modal="false">
  <!-- Step: upload -->
  <div v-if="importStep === 'upload'" class="import-upload">
    <p class="import-hint">上传综测评价办法文档（.docx 或 .pdf），AI 将自动识别指标结构。</p>
    <input type="file" accept=".docx,.pdf" @change="handleFileChange" class="file-input" />
    <p v-if="importFile" class="file-name">已选择：{{ importFile.name }}</p>
  </div>

  <!-- Step: parsing -->
  <div v-if="importStep === 'parsing'" class="import-parsing">
    <el-icon class="is-loading" style="font-size:32px"><Loading /></el-icon>
    <p>AI 正在解析文档，请稍候…</p>
  </div>

  <!-- Step: preview -->
  <div v-if="importStep === 'preview'" class="import-preview">
    <p class="preview-summary">
      识别到 <strong>{{ importParsed.categories.length }}</strong> 个分类，
      <strong>{{ importParsed.metrics.length }}</strong> 条指标。请确认后导入。
    </p>
    <el-table :data="importParsed.metrics" max-height="360" size="small" border>
      <el-table-column prop="category_name" label="分类" width="120" />
      <el-table-column prop="name" label="指标名称" min-width="160" />
      <el-table-column prop="score_type" label="类型" width="70" />
      <el-table-column prop="score_value" label="分值" width="60" />
      <el-table-column prop="max_score" label="上限" width="60" />
      <el-table-column label="扣分" width="55">
        <template #default="{ row }">{{ row.is_deduction ? '是' : '否' }}</template>
      </el-table-column>
      <el-table-column label="一次性" width="65">
        <template #default="{ row }">{{ row.is_one_time ? '是' : '否' }}</template>
      </el-table-column>
    </el-table>
  </div>

  <template #footer>
    <el-button @click="importDialogVisible = false">取消</el-button>
    <el-button v-if="importStep === 'upload'" type="primary" @click="startParse" :disabled="!importFile">
      开始解析
    </el-button>
    <el-button v-if="importStep === 'preview'" type="primary" @click="confirmImport" :loading="importConfirming">
      确认导入
    </el-button>
  </template>
</el-dialog>
```

- [ ] **Step 4: 添加 Loading 图标 import**

在 `<script setup>` 顶部的 import 区域添加：

```js
import { Loading } from '@element-plus/icons-vue'
```

- [ ] **Step 5: 添加样式**

在 `<style scoped>` 中添加：

```css
.btn-secondary {
  padding: 6px 14px;
  border: 1px solid #d0d5dd;
  border-radius: 6px;
  background: #fff;
  color: #344054;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-secondary:hover { background: #f9fafb; }

.import-upload { padding: 8px 0; }
.import-hint { color: #667085; font-size: 13px; margin-bottom: 12px; }
.file-input { display: block; margin-bottom: 8px; }
.file-name { font-size: 13px; color: #344054; }

.import-parsing {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 32px 0;
  color: #667085;
}

.import-preview .preview-summary {
  font-size: 13px;
  color: #344054;
  margin-bottom: 12px;
}
```

- [ ] **Step 6: Commit**

```bash
git add client/src/views/MetricsManage.vue
git commit -m "feat: add AI import button and dialog to MetricsManage"
```

---

## Task 8: 配置 DEEPSEEK_API_KEY 环境变量

**Files:**
- Modify: `server/.env`（本地）
- Modify: `server/.env.example`

- [ ] **Step 1: 在 .env.example 中添加占位符**

在 `server/.env.example` 末尾添加：

```
DEEPSEEK_API_KEY=your_deepseek_api_key_here
```

- [ ] **Step 2: 在本地 .env 中填入真实 Key**

在 `server/.env` 末尾添加（替换为真实 Key）：

```
DEEPSEEK_API_KEY=sk-xxxxxxxxxxxxxxxx
```

- [ ] **Step 3: 在 deploy.sh 中添加 Key 写入**

在服务器的 `/www/wwwroot/zongce/deploy.sh` 的 `.env` heredoc 中添加：

```bash
DEEPSEEK_API_KEY=sk-xxxxxxxxxxxxxxxx
```

- [ ] **Step 4: Commit（仅 .env.example，不提交 .env）**

```bash
git add server/.env.example
git commit -m "chore: add DEEPSEEK_API_KEY placeholder to .env.example"
```

---

## 验证清单

完成所有任务后，手动验证以下流程：

- [ ] 以 `college_admin` 账号登录，进入「指标管理」，顶部出现「AI 导入」按钮
- [ ] 以 `student` 账号登录，「AI 导入」按钮不可见
- [ ] 点击「AI 导入」，上传一份 .docx 综测文档，点击「开始解析」，出现加载动画
- [ ] 解析完成后，预览表格显示识别到的分类和指标数量
- [ ] 点击「确认导入」，提示「导入成功：X 条指标」
- [ ] 刷新指标管理页面，新导入的指标出现在树形列表中
- [ ] 上传不支持的格式（如 .txt），提示格式错误
