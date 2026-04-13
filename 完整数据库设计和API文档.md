# 综测计算器指标管理系统增强功能 - 数据库设计与API文档

## 一、数据库设计

### 1.1 核心表结构修改

#### 1.1.1 metrics 表新增字段
```sql
-- 为现有metrics表添加新字段（如果尚未存在）
ALTER TABLE metrics 
ADD COLUMN IF NOT EXISTS updated_by INT NULL COMMENT '最后更新人ID',
ADD COLUMN IF NOT EXISTS version_number INT DEFAULT 1 COMMENT '版本号',
ADD INDEX IF NOT EXISTS idx_updated_by (updated_by),
ADD FOREIGN KEY IF NOT EXISTS (updated_by) REFERENCES users(id);
```

#### 1.1.2 批量操作日志表 (batch_operations_log)
```sql
CREATE TABLE batch_operations_log (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    operator_id BIGINT NOT NULL COMMENT '操作人员ID',
    operation_type ENUM('delete', 'update', 'move', 'activate', 'deactivate', 'template_apply') NOT NULL COMMENT '操作类型',
    target_metric_ids JSON NOT NULL COMMENT '目标指标ID数组',
    target_category_ids JSON COMMENT '目标分类ID数组（移动操作时）',
    operation_params JSON COMMENT '操作参数详情',
    affected_count INT NOT NULL DEFAULT 0 COMMENT '预期影响数量',
    success_count INT NOT NULL DEFAULT 0 COMMENT '成功处理数量',
    failed_count INT DEFAULT 0 COMMENT '失败数量',
    error_details JSON DEFAULT NULL COMMENT '错误详情',
    rollback_data JSON DEFAULT NULL COMMENT '回滚所需数据',
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
    completed_at TIMESTAMP(6) NULL COMMENT '完成时间',
    
    INDEX idx_operator_time (operator_id, created_at),
    INDEX idx_operation_type (operation_type),
    INDEX idx_created_at (created_at),
    INDEX idx_completed_at (completed_at),
    
    FOREIGN KEY (operator_id) REFERENCES users(id) ON DELETE CASCADE,
    
    COMMENT='记录所有批量操作的详细日志，支持回滚和审计'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='批量操作日志表';
```

#### 1.1.3 指标版本历史表 (metrics_versions)
```sql
CREATE TABLE metrics_versions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    metric_id BIGINT NOT NULL COMMENT '指标ID',
    category_id BIGINT NOT NULL COMMENT '所属分类ID',
    version_number INT NOT NULL COMMENT '版本号',
    change_type ENUM('create', 'update', 'delete') NOT NULL COMMENT '变更类型',
    change_description VARCHAR(500) NOT NULL COMMENT '变更描述',
    old_data JSON COMMENT '变更前数据',
    new_data JSON COMMENT '变更后数据',
    changed_by BIGINT NOT NULL COMMENT '变更人ID',
    changed_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) COMMENT '变更时间',
    change_reason TEXT COMMENT '变更原因',
    
    INDEX idx_metric_version (metric_id, version_number),
    INDEX idx_category_version (category_id, version_number),
    INDEX idx_changed_by (changed_by),
    INDEX idx_changed_at (changed_at),
    
    FOREIGN KEY (metric_id) REFERENCES metrics(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES metric_categories(id) ON DELETE CASCADE,
    FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL,
    
    COMMENT='记录指标的每个版本变化，支持版本对比和回滚'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='指标版本历史表';
```

#### 1.1.4 导入历史记录表 (metrics_import_history)
```sql
CREATE TABLE metrics_import_history (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    operator_id BIGINT NOT NULL COMMENT '操作人员ID',
    import_method ENUM('ai_parse', 'manual_input', 'template_apply', 'bulk_upload') NOT NULL COMMENT '导入方式',
    source_document VARCHAR(255) COMMENT '源文档文件名',
    ai_engine ENUM('deepseek', 'openai', 'local_parser', 'fallback') NULL COMMENT 'AI引擎类型',
    parsing_result JSON NOT NULL COMMENT 'AI解析结果',
    final_result JSON NOT NULL COMMENT '最终导入结果',
    quality_metrics JSON COMMENT '质量评估指标',
    confidence_score DECIMAL(5,4) NULL COMMENT '置信度分数（0-1）',
    processing_time_ms INT DEFAULT 0 COMMENT '处理时间（毫秒）',
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
    
    INDEX idx_operator_method (operator_id, import_method),
    INDEX idx_confidence_score (confidence_score),
    INDEX idx_created_at (created_at),
    
    FOREIGN KEY (operator_id) REFERENCES users(id) ON DELETE CASCADE,
    
    COMMENT='记录所有AI智能导入的历史，包含质量评估和性能监控'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI导入历史记录表';
```

#### 1.1.5 模板市场表 (metric_templates)
```sql
CREATE TABLE metric_templates (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL COMMENT '模板名称',
    description TEXT COMMENT '模板描述',
    author_id BIGINT NOT NULL COMMENT '创建者ID',
    template_data JSON NOT NULL COMMENT '模板数据（包含分类和指标）',
    template_schema_version VARCHAR(20) DEFAULT '1.0' COMMENT '模板schema版本',
    tags JSON DEFAULT NULL COMMENT '标签数组',
    download_count INT DEFAULT 0 COMMENT '下载次数',
    rating DECIMAL(3,2) DEFAULT 0.00 COMMENT '评分（0-5）',
    review_count INT DEFAULT 0 COMMENT '评价次数',
    is_public TINYINT(1) DEFAULT 1 COMMENT '是否公开',
    is_verified TINYINT(1) DEFAULT 0 COMMENT '是否经过验证',
    validation_status ENUM('pending', 'approved', 'rejected') DEFAULT 'pending' COMMENT '验证状态',
    validation_notes TEXT COMMENT '验证备注',
    usage_stats JSON DEFAULT NULL COMMENT '使用统计',
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) COMMENT '创建时间',
    updated_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6) COMMENT '更新时间',
    
    INDEX idx_author_public (author_id, is_public),
    INDEX idx_tags_public ((JSON_UNQUOTE(JSON_EXTRACT(tags, '$[0]'))), is_public),
    INDEX idx_rating_public (rating, is_public),
    INDEX idx_validation_status (validation_status),
    INDEX idx_created_at (created_at),
    
    FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
    
    COMMENT='综合测评指标模板市场，支持分享、下载和应用'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='指标模板市场表';
```

#### 1.1.6 AI服务监控表 (ai_service_monitor)
```sql
CREATE TABLE ai_service_monitor (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    service_type ENUM('deepseek', 'openai', 'local_parser', 'fallback') NOT NULL COMMENT '服务类型',
    request_id VARCHAR(100) NOT NULL COMMENT '请求ID',
    prompt_tokens INT DEFAULT 0 COMMENT '提示词token数',
    completion_tokens INT DEFAULT 0 COMMENT '生成token数',
    total_tokens INT DEFAULT 0 COMMENT '总token数',
    response_time_ms INT DEFAULT 0 COMMENT '响应时间（毫秒）',
    success BOOLEAN DEFAULT TRUE COMMENT '是否成功',
    error_message TEXT COMMENT '错误信息',
    retry_count INT DEFAULT 0 COMMENT '重试次数',
    fallback_triggered BOOLEAN DEFAULT FALSE COMMENT '是否触发降级',
    created_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6) COMMENT '请求时间',
    
    UNIQUE KEY uk_request_id (request_id),
    INDEX idx_service_type (service_type),
    INDEX idx_success (success),
    INDEX idx_response_time (response_time_ms),
    INDEX idx_created_at (created_at),
    
    COMMENT='AI服务调用监控和性能分析'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI服务监控表';
```

### 1.2 视图设计

#### 1.2.1 指标变更历史视图
```sql
CREATE VIEW metrics_change_history AS
SELECT
    mv.metric_id,
    m.name as metric_name,
    mc.name as category_name,
    mv.version_number,
    mv.change_type,
    mv.change_description,
    mv.old_data,
    mv.new_data,
    mv.changed_by,
    u.name as changed_by_name,
    mv.changed_at,
    mv.change_reason
FROM metrics_versions mv
JOIN metrics m ON mv.metric_id = m.id
JOIN metric_categories mc ON mv.category_id = mc.id
LEFT JOIN users u ON mv.changed_by = u.id
ORDER BY mv.metric_id, mv.version_number DESC;
```

#### 1.2.2 批量操作汇总视图
```sql
CREATE VIEW batch_operations_summary AS
SELECT
    bo.operator_id,
    u.name as operator_name,
    bo.operation_type,
    COUNT(*) as total_operations,
    SUM(bo.affected_count) as total_affected_items,
    SUM(bo.success_count) as total_success_items,
    AVG(bo.success_count * 100.0 / NULLIF(bo.affected_count, 0)) as success_rate,
    MAX(bo.created_at) as last_operation_time
FROM batch_operations_log bo
JOIN users u ON bo.operator_id = u.id
WHERE bo.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
GROUP BY bo.operator_id, bo.operation_type
ORDER BY last_operation_time DESC;
```

---

## 二、RESTful API 接口设计

### 2.1 批量操作API

#### 2.1.1 批量删除指标
```
POST /api/metrics/batch-delete

请求体:
{
  "metricIds": [1, 2, 3, ...],
  "reason": "优化指标结构"  // 可选，用于审计
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "deletedCount": 3,
    "message": "成功删除3个指标"
  }
}

响应 (400 Bad Request):
{
  "success": false,
  "message": "请选择要删除的指标",
  "code": "MISSING_METRIC_IDS"
}
```

#### 2.1.2 批量更新指标属性
```
POST /api/metrics/batch-update

请求体:
{
  "metricIds": [1, 2, 3, ...],
  "updates": {
    "score_value": 5.0,
    "is_deduction": true,
    "description": "更新后的描述"
  },
  "reason": "统一调整分值标准"
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "updatedCount": 3,
    "message": "成功更新3个指标"
  }
}
```

#### 2.1.3 批量移动指标到分类
```
POST /api/metrics/batch-move

请求体:
{
  "metricIds": [1, 2, 3, ...],
  "targetCategoryId": 4,
  "reason": "重新归类专业技能指标"
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "movedCount": 3,
    "message": "成功移动3个指标"
  }
}
```

#### 2.1.4 批量启用/禁用指标
```
POST /api/metrics/batch-toggle-active

请求体:
{
  "metricIds": [1, 2, 3, ...],
  "active": false, // true表示启用，false表示禁用
  "reason": "暂时停用过时指标"
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "affectedCount": 3,
    "message": "成功更新3个指标的激活状态"
  }
}
```

### 2.2 模板管理API

#### 2.2.1 获取模板列表
```
GET /api/templates?page=1&limit=20&search=&tags=&sortBy=name&sortOrder=asc

查询参数:
- page: 页码 (默认1)
- limit: 每页数量 (默认20)
- search: 搜索关键词
- tags: 逗号分隔的标签数组
- sortBy: 排序字段 (name, rating, download_count, created_at)
- sortOrder: 排序方式 (asc, desc)

响应 (200 OK):
{
  "success": true,
  "data": {
    "templates": [
      {
        "id": 1,
        "name": "信息工程学院综测标准",
        "description": "适用于信息工程学院的综合测评",
        "authorName": "张三",
        "rating": 4.5,
        "downloadCount": 120,
        "tags": ["学院", "综测", "2024"],
        "createdAt": "2024-03-15T10:00:00Z"
      }
    ],
    "pagination": {
      "currentPage": 1,
      "totalPages": 5,
      "totalItems": 100,
      "itemsPerPage": 20
    }
  }
}
```

#### 2.2.2 创建模板
```
POST /api/templates

请求体:
{
  "name": "信息工程学院综测标准",
  "description": "适用于信息工程学院的综合测评指标配置",
  "tags": ["学院", "综测"],
  "templateData": { /* 完整的指标结构 */ }
}

响应 (201 Created):
{
  "success": true,
  "data": {
    "id": 1,
    "message": "模板创建成功"
  }
}
```

#### 2.2.3 应用模板
```
POST /api/templates/:id/apply

请求体:
{
  "overwriteExisting": false,  // 是否覆盖现有指标
  "mergeStrategy": "smart",    // smart, replace, skip
  "reason": "应用最新学院标准"
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "appliedCategories": 3,
    "appliedMetrics": 25,
    "skippedItems": 2,
    "message": "模板应用成功"
  }
}
```

### 2.3 导入历史API

#### 2.3.1 获取导入历史
```
GET /api/audit/metrics-import?page=1&limit=20&method=&startDate=&endDate=

响应 (200 OK):
{
  "success": true,
  "data": {
    "records": [
      {
        "id": 1,
        "operatorName": "张三",
        "importMethod": "ai_parse",
        "sourceDocument": "综测办法.pdf",
        "aiEngine": "deepseek",
        "confidenceScore": 0.85,
        "processingTimeMs": 2500,
        "categoriesCreated": 3,
        "metricsCreated": 25,
        "createdAt": "2024-03-15T10:30:00Z"
      }
    ],
    "pagination": { /* 分页信息 */ }
  }
}
```

#### 2.3.2 回滚导入操作
```
POST /api/audit/metrics-import/:id/rollback

请求体:
{
  "reason": "发现识别错误，需要回滚",
  "rollbackStrategy": "full"  // full, partial
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "rolledBackCategories": 3,
    "rolledBackMetrics": 25,
    "message": "回滚成功"
  }
}
```

### 2.4 AI服务增强API

#### 2.4.1 获取AI服务质量报告
```
GET /api/ai-service/quality-report?days=30

响应 (200 OK):
{
  "success": true,
  "data": {
    "period": {
      "startDate": "2024-02-15",
      "endDate": "2024-03-15"
    },
    "summary": {
      "totalRequests": 150,
      "successRate": 0.95,
      "averageResponseTime": 2800,
      "fallbackTriggered": 5
    },
    "enginePerformance": {
      "deepseek": {
        "successRate": 0.97,
        "avgResponseTime": 2200,
        "usagePercentage": 80
      },
      "openai": {
        "successRate": 0.92,
        "avgResponseTime": 3200,
        "usagePercentage": 15
      }
    }
  }
}
```

#### 2.4.2 手动触发解析质量检查
```
POST /api/ai-service/validate-parsing

请求体:
{
  "text": "综测评分标准文档内容...",
  "expectedResult": { /* 期望的解析结果 */ }
}

响应 (200 OK):
{
  "success": true,
  "data": {
    "qualityScore": 0.85,
    "suggestions": [
      {
        "type": "missing_field",
        "field": "max_score",
        "suggestion": "建议设置分值上限"
      }
    ]
  }
}
```

### 2.5 高级可视化API

#### 2.5.1 获取搜索过滤选项
```
GET /api/metrics/search-filters

响应 (200 OK):
{
  "success": true,
  "data": {
    "categories": [
      {
        "id": 1,
        "name": "学习成绩",
        "childCategories": [...]
      }
    ],
    "scoreTypes": [
      {"value": "fixed", "label": "固定分"},
      {"value": "tiered", "label": "分档"}
    ],
    "deductionOptions": [
      {"value": "", "label": "全部"},
      {"value": true, "label": "是扣分项"},
      {"value": false, "label": "非扣分项"}
    ],
    "proofRequirements": [
      {"value": "", "label": "全部"},
      {"value": true, "label": "需要证明材料"},
      {"value": false, "label": "无需证明材料"}
    ]
  }
}
```

#### 2.5.2 实时搜索指标
```
GET /api/metrics/search?q=&filters={}&page=1&limit=20

查询参数:
- q: 搜索关键词
- filters: URL编码的JSON对象
- page: 页码
- limit: 每页数量

响应 (200 OK):
{
  "success": true,
  "data": {
    "metrics": [...],
    "total": 150,
    "suggestedFilters": [...]
  }
}
```

---

## 三、前端组件设计规范

### 3.1 批量编辑器 (BatchEditor)

#### 3.1.1 Props
```javascript
props: {
  metricsTree: {
    type: Array,
    required: true,
    validator: (value) => value.every(node => node.id && node.name)
  },
  selectedMetrics: {
    type: Array,
    default: () => []
  },
  loading: {
    type: Boolean,
    default: false
  }
}
```

#### 3.1.2 Emits
```javascript
emits: ['batch-operate', 'selection-change', 'update:selectedMetrics']
```

#### 3.1.3 事件处理器
```javascript
// 批量操作事件处理器
handleBatchOperation(operation) {
  this.$emit('batch-operate', {
    type: operation.type,
    ids: operation.ids,
    params: operation.params,
    reason: operation.reason
  })
}
```

### 3.2 模板市场 (TemplateMarket)

#### 3.2.1 主要功能
- 模板浏览和搜索
- 模板评分和评价
- 模板预览
- 模板应用向导

#### 3.2.2 组件结构
```vue
<template>
  <div class="template-market">
    <!-- 搜索和过滤器 -->
    <SearchFilters @filter-change="handleFilterChange" />
    
    <!-- 模板网格 -->
    <div class="template-grid">
      <TemplateCard
        v-for="template in templates"
        :key="template.id"
        :template="template"
        @preview="viewTemplate"
        @apply="applyTemplate"
      />
    </div>
    
    <!-- 分页器 -->
    <el-pagination @current-change="handlePageChange" />
  </div>
</template>
```

### 3.3 导入历史面板 (ImportHistoryPanel)

#### 3.3.1 功能特性
- 时间线展示
- 操作详情查看
- 回滚功能
- 导出报告

#### 3.3.2 交互设计
```javascript
methods: {
  // 查看详细记录
  viewDetails(record) {
    this.$router.push(`/audit/import/${record.id}`)
  },
  
  // 回滚操作
  async rollback(record) {
    const confirmed = await this.$confirm(
      `确定要回滚此操作吗？将删除 ${record.metrics_deleted} 个指标`,
      '确认回滚',
      { type: 'warning' }
    )
    
    try {
      await this.ax.post(`/audit/metrics-import/${record.id}/rollback`)
      this.loadHistory()
    } catch (error) {
      this.$message.error('回滚失败')
    }
  }
}
```

---

## 四、安全性和权限控制

### 4.1 RBAC权限矩阵

| 操作 | 管理员 | 院级管理员 | 班级委员 |
|------|--------|------------|----------|
| 批量删除指标 | ✅ | ✅ | ❌ |
| 批量更新指标 | ✅ | ✅ | ❌ |
| 批量移动指标 | ✅ | ✅ | ❌ |
| 应用模板 | ✅ | ✅ | ❌ |
| 查看导入历史 | ✅ | ✅ | ✅ |
| 导出模板 | ✅ | ✅ | ✅ |
| 创建公开模板 | ✅ | ✅ | ❌ |

### 4.2 输入验证规则

#### 4.2.1 批量操作验证
```javascript
const validationRules = {
  metricIds: {
    type: 'array',
    min: 1,
    max: 100,
    required: true
  },
  scoreValue: {
    type: 'number',
    min: 0,
    max: 100,
    precision: 2
  },
  reason: {
    type: 'string',
    minLength: 5,
    maxLength: 500
  }
}
```

#### 4.2.2 批量大小限制
- 单次批量操作最多100个项目
- 总分值更新限制在5000分以内
- 并发批量操作用户数量限制

### 4.3 审计日志要求

所有批量操作必须记录：
- 操作时间戳（精确到毫秒）
- 操作人员ID和姓名
- 目标项目列表
- 操作参数详情
- 成功/失败统计
- 操作原因说明
- IP地址和操作设备信息

---

## 五、性能优化策略

### 5.1 数据库优化

#### 5.1.1 索引策略
```sql
-- 批量操作日志索引优化
CREATE INDEX idx_batch_ops_performance ON batch_operations_log (
  operator_id, 
  operation_type, 
  created_at DESC
) USING BTREE;

-- 版本历史索引优化
CREATE INDEX idx_metric_versions_query ON metrics_versions (
  metric_id, 
  version_number DESC, 
  changed_at DESC
) USING BTREE;
```

#### 5.1.2 查询优化
- 分页查询使用游标分页而非OFFSET
- 批量操作使用预处理语句
- 复杂查询使用物化视图缓存

### 5.2 缓存策略

#### 5.2.1 Redis缓存设计
```javascript
// 缓存键设计
const cacheKeys = {
  metricsTree: 'cache:metrics:tree:v1',
  searchResults: `cache:metrics:search:${hash}`,
  templatesList: `cache:templates:list:${filtersHash}`,
  aiQualityReport: `cache:ai:quality:${period}`
};

// 缓存TTL设置
const cacheTTL = {
  metricsTree: 300,     // 5分钟
  searchResults: 60,    // 1分钟
  templatesList: 600,   // 10分钟
  aiQualityReport: 3600 // 1小时
};
```

### 5.3 前端性能优化

#### 5.3.1 虚拟滚动
```vue
<template>
  <el-table
    :data="visibleData"
    :row-height="50"
    :header-cell-style="{ height: 'auto' }"
    v-virtual-scroll
  >
  </el-table>
</template>
```

#### 5.3.2 懒加载策略
- 树形结构按需展开
- 搜索结果延迟加载
- 模板预览图懒加载

---

这个完整的数据库设计和API文档提供了所有增强功能的详细技术规格，可以直接用于开发实施。