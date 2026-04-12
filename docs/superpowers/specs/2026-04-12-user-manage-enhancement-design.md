# 用户管理增强功能设计文档

**日期**：2026-04-12  
**项目**：综测计算器 (zongce-calculator)  
**涉及文件**：
- `client/src/views/UserManage.vue`
- `server/src/controllers/usersController.js`
- `server/src/routes/users.js`
- `server/migrate_add_archived.sql`（新建）

---

## 背景与目标

当前用户管理页面搜索功能不够直观（缺少年级筛选），且不支持多选批量操作。随着每学年毕业生离校，需要一种安全的用户清理方式（支持误操作找回），而非直接物理删除。

本次增强目标：
1. 搜索支持年级筛选（从 class_name 解析）
2. 表格支持多选，批量修改角色/班级
3. 批量归档用户（软删除），支持在「已归档」Tab 中找回
4. 搜索框 placeholder 明确标注支持模糊搜索

---

## 数据层

### 数据库变更

在 `users` 表新增字段：

```sql
-- server/migrate_add_archived.sql
ALTER TABLE users ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0;
CREATE INDEX idx_users_archived ON users(is_archived);
```

- 默认值 0（正常用户），归档后设为 1
- 现有数据无需迁移（默认 0 即正常）
- 物理删除接口（`DELETE /users/:id`）保留不变，供彻底清除使用

---

## 后端接口

### 现有接口修改

**`GET /users`** 新增查询参数：

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `archived` | `0\|1` | `0` | 0=正常用户，1=已归档用户 |
| `grade` | string | — | 年级年份，后端用 `LIKE '${grade}级%'` 匹配 class_name |

> `keyword` 参数已支持模糊匹配 name/student_id（`LIKE '%keyword%'`），无需修改。  
> `class_name` 参数改为模糊匹配（`LIKE '%class_name%'`），原为精确匹配，需修改 `usersController.list`。

统计卡片请求（role=student/class_committee 等）默认加上 `archived=0`，归档用户不计入统计。

### 新增接口

| 方法 | 路径 | 请求体 | 说明 |
|------|------|--------|------|
| `PUT` | `/users/batch-update` | `{ ids: number[], role?: string, class_name?: string }` | 批量修改角色/班级，两项均可选填 |
| `PUT` | `/users/batch-archive` | `{ ids: number[] }` | 批量归档（is_archived=1） |
| `PUT` | `/users/batch-restore` | `{ ids: number[] }` | 批量恢复（is_archived=0） |

**权限**：以上三个接口仅 `school_admin` 和 `college_admin` 可访问（与现有编辑/删除权限一致）。

**返回格式**（统一）：
```json
{ "success": true, "affected": 5 }
```

---

## 前端 UI 设计

### 搜索/筛选区

在现有 keyword + 角色 + 班级 基础上新增：
- **年级下拉**：选项从 `GET /users`（全量，不分页）中动态提取，用正则 `/^(\d{4})级/` 解析 class_name，去重降序排列（最新年级在前）
- **搜索框 placeholder**：keyword 框改为「搜索姓名 / 学号」，班级框改为「搜索班级」（不出现"模糊"字样）

筛选参数联动：grade + role + keyword + class_name 可同时组合。

### Tab 切换

表格上方新增两个 Tab：
- **正常用户**（默认）：`archived=0`
- **已归档用户**：`archived=1`，操作栏变为「批量恢复」

切换 Tab 时重置分页（回到第 1 页），保留 keyword/grade/role 筛选条件。

### 表格多选 & 批量操作栏

- 最左列新增复选框（`el-table` selection-column）
- 选中行数 > 0 时，表头下方以动画浮现**批量操作栏**，显示「已选 X 人」及操作按钮：
  - **正常用户 Tab**：「批量修改」+ 「批量归档」
  - **已归档用户 Tab**：「批量恢复」

### 批量修改弹窗

- 角色选择（el-select，与单个编辑一致，可不填）
- 班级输入（文本框，可不填）
- 两项均选填，至少填一项方可提交
- 提交前显示确认：「将修改 X 名用户的信息」

### 批量归档确认

- el-MessageBox 确认对话框：
  「确认将 X 名用户归档？归档后可在「已归档用户」标签页中找回。」
- 执行后刷新列表 + 统计卡片

### 批量恢复

- el-MessageBox 确认：「确认恢复 X 名用户？」
- 执行后刷新列表

### 统计卡片

所有统计请求加上 `archived=0`，已归档用户不计入任何角色统计数。

---

## 年级提取逻辑（前端）

```js
// 从完整用户列表（不分页）提取年级
async function fetchGrades() {
  const res = await axios.get(`${apiUrl}/users`, { params: { pageSize: 9999, archived: 0 } })
  const gradeSet = new Set()
  res.data.data.forEach(u => {
    const m = u.class_name?.match(/^(\d{4})级/)
    if (m) gradeSet.add(m[1])
  })
  grades.value = [...gradeSet].sort().reverse()
}
```

> 年级下拉选项在页面初始化时加载一次，筛选/归档操作后重新加载。

---

## 动效规范

遵循项目统一动效标准：
- 批量操作栏出现：`pageFadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both`
- Tab 切换内容区：`pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both`

---

## 验证方式

1. **年级筛选**：选择某年级，确认表格只显示 class_name 以该年份开头的用户
2. **模糊搜索**：输入姓名片段（如"张"），确认能匹配所有含"张"的用户
3. **多选批量修改**：选中 3 名用户，批量改角色为 class_committee，确认数据库和列表均更新
4. **批量归档**：选中毕业生，归档后：
   - 正常用户列表消失
   - 统计卡片数量减少
   - 切换「已归档」Tab 可见
5. **批量恢复**：在已归档 Tab 选中用户，恢复后回到正常列表
6. **权限验证**：用 counselor/class_committee 账号登录，确认批量操作按钮不显示

---

*设计版本：v1.0 | 2026-04-12*
