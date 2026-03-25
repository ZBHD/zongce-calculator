# 综测计算器 · API 设计文档

> 本次迭代：用户管理、指标管理、学期管理、Excel 排名导出
> 更新日期：2026-03-23

所有接口均以 `/api` 为前缀。需鉴权的接口须携带 `Authorization: Bearer <token>` 头。

---

## 一、用户管理 `/api/users`

### 1.1 获取用户列表
```
GET /api/users
权限：admin
查询参数：
  role       string   筛选角色（student/admin/committee）
  class_name string   筛选班级
  keyword    string   按学号或姓名模糊搜索
  page       int      页码，默认 1
  pageSize   int      每页数量，默认 20

响应 200：
{
  success: true,
  data: [{ id, student_id, name, role, class_name, is_first_login, created_at }],
  total: 100
}
```

### 1.2 获取单个用户
```
GET /api/users/:id
权限：admin 或本人

响应 200：
{ success: true, data: { id, student_id, name, role, class_name, is_first_login, created_at } }
```

### 1.3 创建用户
```
POST /api/users
权限：admin
Body（JSON）：
  student_id  string  必填，学号（唯一）
  name        string  必填，姓名
  password    string  必填，初始密码（后端需 bcrypt 哈希存储）
  role        string  可选，默认 student（student/admin/committee）
  class_name  string  可选，班级

响应 201：{ success: true, data: { id } }
响应 409：{ success: false, message: '学号已存在' }
```

### 1.4 更新用户
```
PUT /api/users/:id
权限：admin
Body（JSON，所有字段可选）：
  name, role, class_name, is_first_login
  password（传入则更新，需 bcrypt 哈希）

响应 200：{ success: true }
```

### 1.5 删除用户
```
DELETE /api/users/:id
权限：admin

响应 200：{ success: true }
响应 400：{ success: false, message: '不能删除有申报记录的用户' }（若有关联申请）
```

### 1.6 批量导入用户（新增）
```
POST /api/users/batch
权限：admin
Body（JSON）：
  users: [
    { student_id, name, role, class_name, password }
  ]

响应 200：
{
  success: true,
  data: {
    created: 45,
    skipped: 2,
    errors: [
      { row: 3, student_id: '20240003', reason: '学号已存在' }
    ]
  }
}
```

---

## 二、指标管理 `/api/metrics`

### 2.1 获取指标树
```
GET /api/metrics
权限：所有登录用户

响应 200：
{
  success: true,
  data: [
    {
      id, name, level: 1,
      children: [
        {
          id, name, level: 2,
          metrics: [{ id, name, score_type, score_value, score_config, max_score, is_deduction, is_one_time, requires_proof, sort_order, is_active }]
        }
      ]
    }
  ]
}
```

### 2.2 获取单个指标
```
GET /api/metrics/:id
权限：所有登录用户

响应 200：{ success: true, data: { ...metric } }
```

### 2.3 创建指标
```
POST /api/metrics
权限：admin
Body（JSON）：
  category_id   int     必填，所属二级分类 ID
  name          string  必填，指标名称
  description   string  可选，说明
  score_type    string  必填：fixed / tiered
  score_value   number  fixed 类型时的固定分值
  score_config  object  tiered 类型时的档位配置（JSON）
  max_score     number  该指标最高可得分
  is_deduction  bool    是否为扣分项，默认 false
  is_one_time   bool    是否一次性，默认 false
  requires_proof bool   是否需要附件，默认 true
  sort_order    int     排序权重，默认 0

响应 201：{ success: true, data: { id } }
```

### 2.4 更新指标
```
PUT /api/metrics/:id
权限：admin
Body（JSON，所有字段可选）：
  name, description, score_type, score_value, score_config,
  max_score, is_deduction, is_one_time, requires_proof,
  sort_order, is_active

响应 200：{ success: true }
```

### 2.5 删除指标（软删除，新增）
```
DELETE /api/metrics/:id
权限：admin
说明：将 is_active 置为 0，不物理删除（保护历史申报记录）

响应 200：{ success: true }
```

---

## 三、学期管理 `/api/semesters`

### 3.1 获取所有学期
```
GET /api/semesters
权限：所有登录用户

响应 200：
{
  success: true,
  data: [{ id, name, start_date, end_date, is_active, is_archived, created_at }]
}
```

### 3.2 获取当前激活学期
```
GET /api/semesters/active
权限：所有登录用户

响应 200：{ success: true, data: { id, name, start_date, end_date, ... } }
响应 404：{ success: false, message: '无激活学期' }
```

### 3.3 创建学期（新增）
```
POST /api/semesters
权限：admin
Body（JSON）：
  name        string  必填，如「2024-2025学年第一学期」
  start_date  string  必填，格式 YYYY-MM-DD
  end_date    string  必填，格式 YYYY-MM-DD

响应 201：{ success: true, data: { id } }
```

### 3.4 更新学期（新增）
```
PUT /api/semesters/:id
权限：admin
Body（JSON，所有字段可选）：
  name, start_date, end_date, is_active
说明：将某学期 is_active 置为 1 时，后端自动将其他学期 is_active 置为 0

响应 200：{ success: true }
```

### 3.5 归档学期（新增）
```
POST /api/semesters/:id/archive
权限：admin
说明：冻结该学期所有申请为只读，生成统计快照，is_archived 置为 1，同时将 is_active 置为 0

响应 200：{ success: true }
响应 400：{ success: false, message: '学期已归档' }
```

---

## 四、导出 `/api/export`

### 4.1 导出材料 ZIP（已有）
```
GET /api/export/materials/:semesterId
权限：admin
说明：将该学期所有已审批通过申请的附件打包为 ZIP 下载
目录结构：学号-姓名/项目名称/文件名
```

### 4.2 导出综合测评排名 Excel
```
GET /api/export/ranking/:semesterId
权限：admin
查询参数：
  class_name  string  必填，指定班级

响应：application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="综合测评排名.xlsx"

Excel 结构（Sheet名：综合成绩）：
  第1行：「{学期}\n{班级}综合测评排名」（合并全列 A1:J1）
  第2行：序号 / 学号 / 姓名 / 学习成绩（合并D2:E2）/ 思想道德素质（合并F2:G2）/ 体美劳素质（合并H2:I2）/ 总分 / 排名
  第3行：（空）/（空）/（空）/ 总分 / 排名 / 总分 / 排名 / 总分 / 排名
  第4行起：数据，按总分升序排列
  末行备注：「排名：按升序进行排列」

响应 404：{ success: false, message: '该学期暂无已审批数据' }
```

### 4.3 导出学习成绩排名 Excel
```
GET /api/export/academic/:semesterId
权限：admin
查询参数：
  class_name  string  必填，指定班级

响应：application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="学习成绩排名.xlsx"

Excel 结构（Sheet名：学业成绩）：
  第1行：「{学期}\n{班级}学习成绩排名」（合并全列 A1:E1）
  第2行：序号 / 学号 / 姓名 / 总计 / 排名
  第3行起：数据，按学习成绩升序排列

响应 404：{ success: false, message: '该学期暂无已审批数据' }
```

### 4.4 批量审核申请
```
POST /api/applications/batch-review
权限：admin / committee
Body（JSON）：
  ids           number[]  必填，申请 ID 列表
  status        string    必填，'approved' | 'rejected'
  review_remark string    可选，统一备注

响应 200：
{ success: true, data: { updated: 12, failed: 0, errors: [] } }
```

---

## 五、申诉 `/api/applications/:id/appeal`

### 5.1 发起申诉
```
POST /api/applications/:id/appeal
权限：本人（student）
条件：status = rejected 且 appeal_count < 2
Body（JSON）：
  appeal_type  string  必填，'material_not_recognized' | 'score_error' | 'other'
  remark       string  必填，申诉说明（10-500字）

响应 200：{ success: true }
响应 400：{ success: false, message: '已达申诉上限' }
响应 403：{ success: false, message: '当前状态不可申诉' }
```

### 5.2 获取申请时间轴
```
GET /api/applications/:id/logs
权限：本人或 admin/committee

响应 200：
{
  success: true,
  data: [
    { id, actor_name, action, appeal_type, remark, created_at }
  ]
}
```

---

## 六、认证 `/api/auth`（现有，备忘）

```
POST /api/auth/login     登录，返回 JWT token
POST /api/auth/logout    登出
GET  /api/auth/me        获取当前用户信息
POST /api/auth/change-password  修改密码（需校验旧密码，且只能改自己）
```

---

## 附：数据库新增字段说明

| 表 | 新增字段 | 类型 | 说明 |
|---|---|---|---|
| `semesters` | `is_archived` | TINYINT(1) | 是否已归档，默认 0 |
| `semesters` | `stats_snapshot` | JSON | 归档时生成的统计快照 |
