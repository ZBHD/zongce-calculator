# 用户管理增强功能 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为用户管理页面添加年级筛选、班级模糊搜索、多选批量修改（角色+班级）、批量归档（软删除）及归档找回功能。

**Architecture:** 后端在 users 表新增 is_archived 字段，扩展 GET /users 查询参数（archived、grade、class_name 模糊），新增 batch-update / batch-archive / batch-restore 三个接口；前端 UserManage.vue 新增年级下拉、Tab 切换、复选框多选、批量操作浮动栏和批量修改弹窗。

**Tech Stack:** Node.js + Express + MySQL2（后端）；Vue 3 Composition API + 原生 CSS（前端，无 Element Plus 表格，保持现有 custom table 风格）

---

## 文件变更清单

| 文件 | 操作 | 说明 |
|------|------|------|
| `server/migrate_add_archived.sql` | 新建 | 添加 is_archived 字段的迁移 SQL |
| `server/src/controllers/usersController.js` | 修改 | list 支持 archived/grade/class_name 模糊；新增 batchUpdate/batchArchive/batchRestore |
| `server/src/routes/users.js` | 修改 | 注册三条新路由 |
| `client/src/views/UserManage.vue` | 修改 | 全面改造：年级下拉、Tab、复选框、批量操作栏、批量修改弹窗 |

---

## Task 1：数据库迁移 — 新增 is_archived 字段

**Files:**
- Create: `server/migrate_add_archived.sql`

- [ ] **Step 1: 创建迁移 SQL 文件**

新建 `server/migrate_add_archived.sql`，内容如下：

```sql
-- 为 users 表新增归档字段
ALTER TABLE zongce_db.users
  ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0
  AFTER is_first_login;

CREATE INDEX idx_users_archived ON zongce_db.users(is_archived);
```

- [ ] **Step 2: 在本地数据库执行迁移**

```bash
cd server
mysql -u root -p zongce_db < migrate_add_archived.sql
```

预期：无报错，执行成功。

- [ ] **Step 3: 验证字段已添加**

```bash
mysql -u root -p -e "DESCRIBE zongce_db.users;" | grep archived
```

预期输出包含：`is_archived   tinyint(1)   NO     0`

- [ ] **Step 4: Commit**

```bash
git add server/migrate_add_archived.sql
git commit -m "feat: add is_archived field migration for users table"
```

---

## Task 2：后端 — 扩展 list 接口（archived + grade + class_name 模糊）

**Files:**
- Modify: `server/src/controllers/usersController.js`（list 函数）

当前 list 函数中 class_name 是精确匹配，需改为模糊；同时新增 archived 和 grade 参数处理。

- [ ] **Step 1: 修改 usersController.js 的 list 函数**

找到 `list` 函数，在构建 WHERE 条件的部分作以下修改：

**原有 class_name 处理（精确匹配）：**
```js
if (class_name) { where.push('u.class_name = ?'); params.push(class_name) }
```

**替换为（模糊匹配 + 新增 archived/grade）：**
```js
// archived 参数：默认只返回正常用户（is_archived=0）
const archived = req.query.archived === '1' ? 1 : 0
where.push('u.is_archived = ?')
params.push(archived)

// class_name 模糊搜索
if (class_name) { where.push('u.class_name LIKE ?'); params.push(`%${class_name}%`) }

// grade 年级筛选（匹配 class_name 前缀，如 "2025级"）
const grade = req.query.grade
if (grade) { where.push('u.class_name LIKE ?'); params.push(`${grade}级%`) }
```

> 注意：`grade` 和 `class_name` 可同时生效（AND 关系），若用户同时填了两个，取交集。

- [ ] **Step 2: 手动测试接口**

启动后端（`cd server && npm run dev`），用 curl 或 Postman 测试：

```bash
# 测试 archived 参数（默认返回正常用户）
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/users?page=1&pageSize=5"
# 预期：is_archived=0 的用户

# 测试 grade 筛选
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/users?grade=2025&page=1&pageSize=5"
# 预期：class_name 以 "2025级" 开头的用户

# 测试 class_name 模糊
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/users?class_name=计算机&page=1&pageSize=5"
# 预期：class_name 包含 "计算机" 的用户
```

- [ ] **Step 3: Commit**

```bash
git add server/src/controllers/usersController.js
git commit -m "feat: support archived/grade filter and fuzzy class_name search in GET /users"
```

---

## Task 3：后端 — 新增批量操作接口（batchUpdate / batchArchive / batchRestore）

**Files:**
- Modify: `server/src/controllers/usersController.js`（新增三个函数）
- Modify: `server/src/routes/users.js`（注册路由）

- [ ] **Step 1: 在 usersController.js 末尾新增三个函数**

在 `module.exports` 之前添加：

```js
// 批量修改用户（角色 / 班级）
async function batchUpdate(req, res) {
  const { ids, role, class_name } = req.body
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: '请选择要修改的用户' })
  }
  if (!role && class_name === undefined) {
    return res.status(400).json({ success: false, message: '请至少指定要修改的字段（角色或班级）' })
  }
  const validRoles = ['student', 'class_committee', 'counselor', 'college_admin', 'school_admin']
  if (role && !validRoles.includes(role)) {
    return res.status(400).json({ success: false, message: '角色值不合法' })
  }
  try {
    const setClauses = []
    const params = []
    if (role) { setClauses.push('role = ?'); params.push(role) }
    if (class_name !== undefined) { setClauses.push('class_name = ?'); params.push(class_name) }
    const placeholders = ids.map(() => '?').join(',')
    params.push(...ids)
    const [result] = await pool.query(
      `UPDATE users SET ${setClauses.join(', ')} WHERE id IN (${placeholders}) AND is_archived = 0`,
      params
    )
    res.json({ success: true, affected: result.affectedRows })
  } catch (e) {
    console.error('batchUpdate error:', e)
    res.status(500).json({ success: false, message: '批量修改失败' })
  }
}

// 批量归档用户（软删除，设 is_archived=1）
async function batchArchive(req, res) {
  const { ids } = req.body
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: '请选择要归档的用户' })
  }
  try {
    const placeholders = ids.map(() => '?').join(',')
    const [result] = await pool.query(
      `UPDATE users SET is_archived = 1 WHERE id IN (${placeholders})`,
      ids
    )
    res.json({ success: true, affected: result.affectedRows })
  } catch (e) {
    console.error('batchArchive error:', e)
    res.status(500).json({ success: false, message: '批量归档失败' })
  }
}

// 批量恢复归档用户（设 is_archived=0）
async function batchRestore(req, res) {
  const { ids } = req.body
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: '请选择要恢复的用户' })
  }
  try {
    const placeholders = ids.map(() => '?').join(',')
    const [result] = await pool.query(
      `UPDATE users SET is_archived = 0 WHERE id IN (${placeholders})`,
      ids
    )
    res.json({ success: true, affected: result.affectedRows })
  } catch (e) {
    console.error('batchRestore error:', e)
    res.status(500).json({ success: false, message: '批量恢复失败' })
  }
}
```

在 `module.exports` 中新增三个导出：

```js
module.exports = {
  // ...原有导出...
  batchUpdate,
  batchArchive,
  batchRestore,
}
```

- [ ] **Step 2: 在 routes/users.js 注册三条新路由**

在 `router.post('/batch', ...)` 之后添加（放在 `/:id` 路由之前，避免参数路由拦截）：

```js
router.put('/batch-update', requireRole('school_admin', 'college_admin'), c.batchUpdate);
router.put('/batch-archive', requireRole('school_admin', 'college_admin'), c.batchArchive);
router.put('/batch-restore', requireRole('school_admin', 'college_admin'), c.batchRestore);
```

完整 routes/users.js 应为：

```js
const express = require('express');
const router = express.Router();
const c = require('../controllers/usersController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);
router.get('/classes', c.getClasses);
router.get('/', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.list);
router.post('/batch', requireRole('school_admin', 'college_admin'), c.batchImport);
router.put('/batch-update', requireRole('school_admin', 'college_admin'), c.batchUpdate);
router.put('/batch-archive', requireRole('school_admin', 'college_admin'), c.batchArchive);
router.put('/batch-restore', requireRole('school_admin', 'college_admin'), c.batchRestore);
router.get('/:id', requireRole('school_admin', 'college_admin', 'counselor', 'class_committee'), c.get);
router.post('/', requireRole('school_admin', 'college_admin'), c.create);
router.put('/:id', requireRole('school_admin', 'college_admin'), c.update);
router.delete('/:id', requireRole('school_admin', 'college_admin'), c.remove);

module.exports = router;
```

- [ ] **Step 3: 手动测试新接口**

```bash
# 测试批量修改（把 id=1,2 的用户角色改为 class_committee）
curl -X PUT -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"ids":[1,2],"role":"class_committee"}' \
  "http://localhost:3000/api/users/batch-update"
# 预期：{ "success": true, "affected": 2 }

# 测试批量归档
curl -X PUT -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"ids":[1,2]}' \
  "http://localhost:3000/api/users/batch-archive"
# 预期：{ "success": true, "affected": 2 }

# 验证归档用户不在正常列表中
curl -H "Authorization: Bearer <token>" "http://localhost:3000/api/users?page=1&pageSize=100"
# 预期：id=1,2 不在结果中

# 测试批量恢复
curl -X PUT -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"ids":[1,2]}' \
  "http://localhost:3000/api/users/batch-restore"
# 预期：{ "success": true, "affected": 2 }
```

- [ ] **Step 4: Commit**

```bash
git add server/src/controllers/usersController.js server/src/routes/users.js
git commit -m "feat: add batch-update/batch-archive/batch-restore endpoints for users"
```

---

## Task 4：前端 — 改造 UserManage.vue（script 部分）

**Files:**
- Modify: `client/src/views/UserManage.vue`（`<script setup>` 区块）

在现有 script 基础上新增：年级列表、Tab 状态、多选状态、批量操作相关方法。

- [ ] **Step 1: 新增响应式状态变量**

在现有 `const classFilter = ref('')` 之后添加：

```js
// 新增筛选状态
const gradeFilter = ref('')   // 年级筛选（如 "2025"）
const grades = ref([])        // 年级选项列表

// Tab 状态：'normal' | 'archived'
const activeTab = ref('normal')

// 多选状态
const selectedIds = ref([])   // 选中的用户 id 数组

// 批量操作状态
const batchLoading = ref(false)

// 批量修改弹窗
const batchEditVisible = ref(false)
const batchForm = ref({ role: '', class_name: '' })
const batchSaving = ref(false)
```

- [ ] **Step 2: 修改 fetchList 函数**

将现有 `fetchList` 替换为：

```js
async function fetchList() {
  loading.value = true
  selectedIds.value = []  // 切换/刷新时清空选中
  try {
    const params = {
      keyword: keyword.value,
      role: roleFilter.value,
      class_name: classFilter.value,
      page: page.value,
      pageSize: pageSize.value,
      archived: activeTab.value === 'archived' ? '1' : '0',
    }
    if (gradeFilter.value) params.grade = gradeFilter.value
    const res = await ax.get('/users', { params })
    list.value = res.data.data || []
    total.value = res.data.total || 0
  } catch { ElMessage.error('加载用户列表失败') }
  finally { loading.value = false }
}
```

- [ ] **Step 3: 修改 fetchRoleCounts 函数**

统计时加上 `archived: '0'`，归档用户不计入：

```js
async function fetchRoleCounts() {
  const roles = ['student', 'class_committee', 'counselor', 'college_admin']
  const results = await Promise.all(roles.map(r =>
    ax.get('/users', { params: { role: r, page: 1, pageSize: 1, archived: '0' } })
      .catch(() => ({ data: { total: 0 } }))
  ))
  roleCounts.value = {
    student: results[0].data.total || 0,
    class_committee: results[1].data.total || 0,
    counselor: results[2].data.total || 0,
    college_admin: results[3].data.total || 0,
  }
}
```

- [ ] **Step 4: 新增 fetchGrades 函数和 Tab 切换处理**

在 `fetchColleges` 函数之后添加：

```js
// 获取年级列表（从全量正常用户的 class_name 提取）
async function fetchGrades() {
  try {
    const res = await ax.get('/users', { params: { pageSize: 9999, archived: '0' } })
    const gradeSet = new Set()
    ;(res.data.data || []).forEach(u => {
      const m = u.class_name?.match(/^(\d{4})级/)
      if (m) gradeSet.add(m[1])
    })
    grades.value = [...gradeSet].sort().reverse()
  } catch {}
}

// 切换 Tab
function switchTab(tab) {
  activeTab.value = tab
  page.value = 1
  selectedIds.value = []
  fetchList()
}
```

- [ ] **Step 5: 新增多选相关函数**

```js
// 全选 / 取消全选
function toggleSelectAll() {
  if (selectedIds.value.length === list.value.length && list.value.length > 0) {
    selectedIds.value = []
  } else {
    selectedIds.value = list.value.map(r => r.id)
  }
}

// 单行复选框切换
function toggleSelect(id) {
  const idx = selectedIds.value.indexOf(id)
  if (idx === -1) selectedIds.value.push(id)
  else selectedIds.value.splice(idx, 1)
}

const isAllSelected = computed(() =>
  list.value.length > 0 && selectedIds.value.length === list.value.length
)
const isIndeterminate = computed(() =>
  selectedIds.value.length > 0 && selectedIds.value.length < list.value.length
)
```

- [ ] **Step 6: 新增批量操作函数**

```js
// 批量修改
async function doBatchUpdate() {
  if (!batchForm.value.role && !batchForm.value.class_name.trim()) {
    return ElMessage.warning('请至少填写一项要修改的内容')
  }
  batchSaving.value = true
  try {
    const payload = { ids: selectedIds.value }
    if (batchForm.value.role) payload.role = batchForm.value.role
    if (batchForm.value.class_name.trim() !== '') payload.class_name = batchForm.value.class_name.trim()
    const res = await ax.put('/users/batch-update', payload)
    ElMessage.success(`已修改 ${res.data.affected} 名用户`)
    batchEditVisible.value = false
    batchForm.value = { role: '', class_name: '' }
    fetchList(); fetchRoleCounts()
  } catch (e) { ElMessage.error(e.response?.data?.message || '批量修改失败') }
  finally { batchSaving.value = false }
}

// 批量归档
async function doBatchArchive() {
  const count = selectedIds.value.length
  try {
    await ElMessageBox.confirm(
      `确认将 ${count} 名用户归档？归档后可在「已归档用户」标签页中找回。`,
      '批量归档确认',
      { confirmButtonText: '确认归档', cancelButtonText: '取消', type: 'warning' }
    )
    batchLoading.value = true
    const res = await ax.put('/users/batch-archive', { ids: selectedIds.value })
    ElMessage.success(`已归档 ${res.data.affected} 名用户`)
    fetchList(); fetchRoleCounts(); fetchGrades()
  } catch (e) { if (e !== 'cancel') ElMessage.error('归档失败') }
  finally { batchLoading.value = false }
}

// 批量恢复
async function doBatchRestore() {
  const count = selectedIds.value.length
  try {
    await ElMessageBox.confirm(
      `确认恢复 ${count} 名用户？`,
      '批量恢复确认',
      { confirmButtonText: '确认恢复', cancelButtonText: '取消', type: 'success' }
    )
    batchLoading.value = true
    const res = await ax.put('/users/batch-restore', { ids: selectedIds.value })
    ElMessage.success(`已恢复 ${res.data.affected} 名用户`)
    fetchList(); fetchRoleCounts(); fetchGrades()
  } catch (e) { if (e !== 'cancel') ElMessage.error('恢复失败') }
  finally { batchLoading.value = false }
}
```

- [ ] **Step 7: 修改 onMounted**

```js
onMounted(() => { fetchList(); fetchRoleCounts(); fetchColleges(); fetchGrades() })
```

- [ ] **Step 8: Commit（仅 script 部分，template 下一个 Task）**

```bash
git add client/src/views/UserManage.vue
git commit -m "feat: add grade/archived state and batch operation logic to UserManage"
```

---

## Task 5：前端 — 改造 UserManage.vue（template 部分）

**Files:**
- Modify: `client/src/views/UserManage.vue`（`<template>` 区块）

- [ ] **Step 1: 在筛选区新增年级下拉，修改 placeholder**

将现有筛选区（`<div class="um-filter">`）替换为：

```html
<div class="um-filter">
  <div class="um-search-wrap">
    <svg class="um-search-icon" viewBox="0 0 16 16" fill="none"><circle cx="6.5" cy="6.5" r="4" stroke="currentColor" stroke-width="1.4"/><path d="M10 10l3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    <input v-model="keyword" class="um-search" placeholder="搜索姓名 / 学号" @keyup.enter="fetchList" />
  </div>
  <select v-model="gradeFilter" class="um-select" @change="page=1; fetchList()">
    <option value="">全部年级</option>
    <option v-for="g in grades" :key="g" :value="g">{{ g }}级</option>
  </select>
  <select v-model="roleFilter" class="um-select" @change="page=1; fetchList()">
    <option value="">全部角色</option>
    <option value="student">学生</option>
    <option value="class_committee">班委</option>
    <option value="counselor">辅导员</option>
  </select>
  <input v-model="classFilter" class="um-search" placeholder="搜索班级" @keyup.enter="fetchList" style="width:120px" />
  <span class="um-filter-count">共 <strong>{{ total }}</strong> 条记录</span>
</div>
```

- [ ] **Step 2: 在表格区上方插入 Tab 和批量操作栏**

在 `<div class="um-filter">` 和 `<div class="um-table-wrap">` 之间插入：

```html
<!-- Tab 切换 -->
<div class="um-tabs">
  <button class="um-tab" :class="{ active: activeTab === 'normal' }" @click="switchTab('normal')">正常用户</button>
  <button class="um-tab" :class="{ active: activeTab === 'archived' }" @click="switchTab('archived')">已归档用户</button>
</div>

<!-- 批量操作浮动栏（选中后出现） -->
<div v-if="selectedIds.length > 0" class="um-batch-bar">
  <span class="um-batch-info">已选 <strong>{{ selectedIds.length }}</strong> 人</span>
  <template v-if="activeTab === 'normal'">
    <button class="um-btn-secondary" @click="batchForm = { role: '', class_name: '' }; batchEditVisible = true">批量修改</button>
    <button class="um-btn-danger" :disabled="batchLoading" @click="doBatchArchive">批量归档</button>
  </template>
  <template v-else>
    <button class="um-btn-secondary" :disabled="batchLoading" @click="doBatchRestore">批量恢复</button>
  </template>
  <button class="um-btn-ghost" @click="selectedIds = []">取消选择</button>
</div>
```

- [ ] **Step 3: 在表格中添加复选框列**

将 `<thead>` 替换为（新增复选框列）：

```html
<thead><tr>
  <th style="width:36px">
    <input type="checkbox"
      :checked="isAllSelected"
      :indeterminate="isIndeterminate"
      @change="toggleSelectAll"
      class="um-checkbox"
    />
  </th>
  <th style="width:40px">#</th>
  <th>学号</th><th>姓名</th><th>角色</th><th>班级</th><th>创建日期</th><th style="width:100px">操作</th>
</tr></thead>
```

将 `<tbody>` 中的 `<tr v-for...>` 替换为（新增复选框单元格）：

```html
<tr v-for="(row, idx) in list" :key="row.id" class="um-row" :class="{ selected: selectedIds.includes(row.id) }">
  <td>
    <input type="checkbox"
      :checked="selectedIds.includes(row.id)"
      @change="toggleSelect(row.id)"
      class="um-checkbox"
    />
  </td>
  <td class="um-td-idx">{{ (page-1)*pageSize+idx+1 }}</td>
  <td class="um-td-id">{{ row.student_id }}</td>
  <td class="um-td-name">{{ row.name }}</td>
  <td><span class="um-role" :class="'um-role-'+row.role"><span class="um-role-dot"></span>{{ ROLE_MAP[row.role]||row.role }}</span></td>
  <td class="um-td-muted">{{ row.class_name||"—" }}</td>
  <td class="um-td-muted">{{ row.created_at?row.created_at.slice(0,10):"—" }}</td>
  <td class="um-td-ops">
    <template v-if="activeTab === 'normal'">
      <button class="um-op" @click="openEdit(row)">编辑</button>
      <span class="um-op-sep">·</span>
      <button v-if="row.role==='counselor'" class="um-op um-op-class" @click="openClassDialog(row)">班级</button>
      <span v-if="row.role==='counselor'" class="um-op-sep">·</span>
      <button class="um-op um-op-del" @click="deleteUser(row)">删除</button>
    </template>
    <template v-else>
      <span class="um-td-muted" style="font-size:11px">已归档</span>
    </template>
  </td>
</tr>
```

- [ ] **Step 4: 在所有弹窗之后，新增批量修改弹窗**

在辅导员班级设置弹窗的 `</div>` 之后添加：

```html
<!-- 批量修改弹窗 -->
<div v-if="batchEditVisible" class="um-mask" @click.self="batchEditVisible = false">
  <div class="um-modal">
    <div class="um-modal-head">
      <div class="um-modal-title">批量修改 · {{ selectedIds.length }} 名用户</div>
      <button class="um-modal-close" @click="batchEditVisible = false">×</button>
    </div>
    <div class="um-modal-body">
      <p class="um-hint">以下字段留空则不修改，至少填写一项。</p>
      <div class="um-field">
        <label class="um-label">角色</label>
        <select v-model="batchForm.role" class="um-input">
          <option value="">— 不修改 —</option>
          <option value="student">学生</option>
          <option value="class_committee">班委</option>
          <option value="counselor">辅导员</option>
          <option value="college_admin">院学工办</option>
        </select>
      </div>
      <div class="um-field">
        <label class="um-label">班级</label>
        <input v-model="batchForm.class_name" class="um-input" placeholder="如：2025级计算机1班（留空不修改）" />
      </div>
    </div>
    <div class="um-modal-foot">
      <button class="um-btn-ghost" @click="batchEditVisible = false">取消</button>
      <button class="um-btn-primary" :disabled="batchSaving" @click="doBatchUpdate">
        {{ batchSaving ? '修改中…' : `确认修改 ${selectedIds.length} 人` }}
      </button>
    </div>
  </div>
</div>
```

- [ ] **Step 5: Commit**

```bash
git add client/src/views/UserManage.vue
git commit -m "feat: add tab/checkbox/batch-bar/batch-edit UI to UserManage"
```

---

## Task 6：前端 — 新增 CSS 样式

**Files:**
- Modify: `client/src/views/UserManage.vue`（`<style scoped>` 区块）

- [ ] **Step 1: 在 `<style scoped>` 末尾追加以下样式**

```css
/* Tab 切换 */
.um-tabs {
  display: flex;
  gap: 0;
  border-bottom: 1px solid var(--border);
  margin-bottom: 0;
}
.um-tab {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 10px 20px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
  letter-spacing: 0.3px;
  transition: color 0.15s, border-color 0.15s;
  margin-bottom: -1px;
}
.um-tab:hover { color: var(--text); }
.um-tab.active { color: var(--accent); border-bottom-color: var(--accent); }

/* 批量操作浮动栏 */
.um-batch-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  background: var(--bg-sub);
  border: 1px solid var(--border);
  border-top: none;
  animation: pageFadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both;
}
.um-batch-info {
  font-size: 13px;
  color: var(--text-sub);
  margin-right: 4px;
}
.um-batch-info strong { color: var(--accent); font-weight: 700; }

/* 危险按钮（归档用） */
.um-btn-danger {
  background: none;
  border: 1px solid var(--accent);
  color: var(--accent);
  padding: 7px 14px;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s;
}
.um-btn-danger:hover { background: var(--accent); color: #fff; }
.um-btn-danger:disabled { opacity: 0.4; cursor: not-allowed; }

/* 复选框 */
.um-checkbox {
  width: 15px;
  height: 15px;
  cursor: pointer;
  accent-color: var(--accent);
}

/* 已选中行高亮 */
.um-row.selected td { background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
```

- [ ] **Step 2: 验证样式**

在浏览器中（`npm run dev`）打开用户管理页，确认：
- Tab 切换正常，激活 Tab 显示红色下划线
- 勾选复选框后批量操作栏从上方滑入
- 已选中行有淡色背景高亮
- 批量归档按钮为描边红色样式

- [ ] **Step 3: Commit**

```bash
git add client/src/views/UserManage.vue
git commit -m "feat: add tab/batch-bar/checkbox styles to UserManage"
```

---

## Task 7：端对端验证

- [ ] **Step 1: 年级筛选验证**

1. 打开用户管理页
2. 年级下拉应显示数据库中存在的年级（如 2025、2024）
3. 选择某年级，表格只显示 class_name 以该年份开头的用户

- [ ] **Step 2: 班级模糊搜索验证**

1. 在班级搜索框输入"计算机"（不完整班级名），回车
2. 表格显示所有 class_name 包含"计算机"的用户

- [ ] **Step 3: 多选批量修改验证**

1. 勾选 3 名学生
2. 批量操作栏出现，显示「已选 3 人」
3. 点击「批量修改」，弹窗打开
4. 选角色为「班委」，班级留空，点确认
5. 确认这 3 名用户角色已变为 class_committee，班级不变

- [ ] **Step 4: 批量归档验证**

1. 勾选若干用户，点「批量归档」
2. 确认弹窗出现，点确认
3. 这些用户从正常列表消失
4. 统计卡片数量减少
5. 切换「已归档用户」Tab，可见这些用户

- [ ] **Step 5: 批量恢复验证**

1. 在「已归档用户」Tab 勾选用户
2. 点「批量恢复」，确认
3. 切换回「正常用户」Tab，这些用户重新出现

- [ ] **Step 6: 权限验证**

1. 用 counselor 或 class_committee 账号登录
2. 打开用户管理页，批量操作栏不应出现（无复选框 / 操作按钮被隐藏 / 接口返回 403）

> 注意：当前前端未对权限做差异化 UI，若需隐藏复选框，可读取 JWT 中的 role 字段并加 v-if 判断。此为可选增强。

- [ ] **Step 7: 最终 Commit**

```bash
git add .
git commit -m "feat: complete user management enhancement - grade filter, fuzzy search, multi-select batch ops, archive/restore"
```

---

---

## Task 8：项目名称更新

**Files:**
- Modify: `client/index.html`（第 7 行 title）
- Modify: `client/src/views/Login.vue`（brand-title h1）
- Modify: `client/src/views/Home.vue`（brand-zh span）

新名称：**综测智评平台**

- [ ] **Step 1: 修改 client/index.html**

将：
```html
<title>大学生综测计算器</title>
```
改为：
```html
<title>综测智评平台</title>
```

- [ ] **Step 2: 修改 Login.vue brand-title**

将：
```html
<h1 class="brand-title">综合测评计算器</h1>
```
改为：
```html
<h1 class="brand-title">综测智评平台</h1>
```

- [ ] **Step 3: 修改 Home.vue brand-zh**

将：
```html
<span class="brand-zh">大学生综测计算器</span>
```
改为：
```html
<span class="brand-zh">综测智评平台</span>
```

- [ ] **Step 4: Commit**

```bash
git add client/index.html client/src/views/Login.vue client/src/views/Home.vue
git commit -m "feat: rename project to 综测智评平台"
```

---

## 部署

```bash
# 1. 推送到 GitHub
git push

# 2. 登录服务器，执行迁移（仅第一次部署需要）
ssh root@<YOUR_SERVER_IP>
mysql -u <user> -p zongce_db < /www/wwwroot/zongce/server/migrate_add_archived.sql

# 3. 执行部署脚本
bash /www/wwwroot/zongce/deploy.sh
```

> **注意**：服务器上的数据库迁移需在 deploy.sh 执行前手动运行一次，之后无需重复。
