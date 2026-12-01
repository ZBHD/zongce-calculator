<template>
  <div class="batch-operations">
    <!-- 批量操作工具栏 -->
    <div class="batch-toolbar" v-if="selectedCount > 0">
      <div class="selection-info">
        <span class="count">{{ selectedCount }}</span>
        <span class="label">项已选择</span>
      </div>

      <div class="action-buttons">
        <el-button-group>
          <el-button
            type="primary"
            size="small"
            @click="handleBatchEnable"
            :loading="loading.batchEnable"
          >
            批量启用
          </el-button>

          <el-button
            type="danger"
            size="small"
            @click="handleBatchDisable"
            :loading="loading.batchDisable"
          >
            批量禁用
          </el-button>

          <el-button
            type="warning"
            size="small"
            @click="handleBatchDelete"
            :loading="loading.batchDelete"
            confirm-message="确定要停用选中的指标吗？停用后仍可通过批量启用恢复。"
          >
            批量删除
          </el-button>
        </el-button-group>

        <el-button
          size="small"
          @click="clearSelection"
          :disabled="loadingAny"
        >
          取消选择
        </el-button>
      </div>
    </div>

    <!-- 批量更新对话框 -->
    <el-dialog
      v-model="updateDialogVisible"
      title="批量更新指标"
      width="600px"
      destroy-on-close
    >
      <div class="batch-update-form">
        <el-form :model="updateForm" label-width="120px">
          <el-form-item label="指标名称">
            <el-input
              v-model="updateForm.name"
              placeholder="留空则不修改"
              clearable
            />
          </el-form-item>

          <el-form-item label="描述说明">
            <el-input
              v-model="updateForm.description"
              type="textarea"
              rows="3"
              placeholder="留空则不修改"
              clearable
            />
          </el-form-item>

          <el-form-item label="分值类型">
            <el-select
              v-model="updateForm.score_type"
              placeholder="请选择分值类型"
              clearable
            >
              <el-option value="fixed" label="固定分" />
              <el-option value="tiered" label="分档" />
              <el-option value="formula" label="公式" />
            </el-select>
          </el-form-item>

          <el-form-item label="分值上限">
            <el-input-number
              v-model="updateForm.score_value"
              :min="0"
              :max="100"
              controls-position="right"
              placeholder="留空则不修改"
              style="width: 100%"
            />
          </el-form-item>

          <el-form-item label="是否扣分项">
            <el-switch
              v-model="updateForm.is_deduction"
              active-text="是"
              inactive-text="否"
            />
          </el-form-item>

          <el-form-item label="是否一次性">
            <el-switch
              v-model="updateForm.is_one_time"
              active-text="是"
              inactive-text="否"
            />
          </el-form-item>

          <el-form-item label="需要证明材料">
            <el-switch
              v-model="updateForm.requires_proof"
              active-text="是"
              inactive-text="否"
            />
          </el-form-item>

          <el-form-item label="排序序号">
            <el-input-number
              v-model="updateForm.sort_order"
              :min="0"
              controls-position="right"
              placeholder="留空则不修改"
              style="width: 100%"
            />
          </el-form-item>
        </el-form>
      </div>

      <template #footer>
        <el-button @click="updateDialogVisible = false">取消</el-button>
        <el-button
          type="primary"
          @click="handleBatchUpdate"
          :loading="loading.batchUpdate"
        >
          确认更新
        </el-button>
      </template>
    </el-dialog>

    <!-- 导入历史对话框 -->
    <el-dialog
      v-model="historyDialogVisible"
      title="AI导入历史"
      width="800px"
      destroy-on-close
    >
      <div class="import-history">
        <!-- 统计卡片 -->
        <div class="stats-cards" v-if="statistics">
          <div class="stat-card">
            <div class="stat-number">{{ statistics.overview.total_imports }}</div>
            <div class="stat-label">总导入次数</div>
          </div>
          <div class="stat-card">
            <div class="stat-number">{{ statistics.overview.successful_metrics }}</div>
            <div class="stat-label">成功指标数</div>
          </div>
          <div class="stat-card">
            <div class="stat-number">{{ Math.round(statistics.overview.success_rate || 0) }}%</div>
            <div class="stat-label">成功率</div>
          </div>
        </div>

        <!-- 时间线 -->
        <el-timeline>
          <el-timeline-item
            v-for="history in importHistories.histories"
            :key="history.id"
            :timestamp="formatDate(history.created_at)"
            :type="getStatusType(history.status)"
            hollow
          >
            <div class="timeline-content">
              <h4>{{ history.operator_name }} · {{ formatDate(history.created_at, 'HH:mm') }}</h4>
              <p class="summary">
                {{ history.categories_count }}个分类 · {{ history.metrics_count }}条指标
                (成功: {{ history.success_metrics }} | 失败: {{ history.failed_metrics }})
              </p>

              <div class="timeline-actions">
                <el-button
                  size="small"
                  @click="viewHistoryDetails(history)"
                >
                  查看详情
                </el-button>

                <el-tag :type="getStatusTagType(history.status)">
                  {{ getStatusText(history.status) }}
                </el-tag>
              </div>
            </div>
          </el-timeline-item>
        </el-timeline>

        <!-- 分页 -->
        <div class="pagination" v-if="importHistories.pages > 1">
          <el-pagination
            v-model:current-page="currentPage"
            :page-size="limit"
            :total="importHistories.total"
            layout="prev, pager, next"
            @current-change="loadImportHistories"
          />
        </div>
      </div>
    </el-dialog>

    <el-dialog v-model="historyDetailVisible" title="导入详情" width="560px" destroy-on-close>
      <div v-if="historyDetail" class="history-detail">
        <p><strong>操作人：</strong>{{ historyDetail.operator_name }}</p>
        <p><strong>时间：</strong>{{ formatDate(historyDetail.created_at, 'YYYY-MM-DD HH:mm') }}</p>
        <p><strong>状态：</strong>{{ getStatusText(historyDetail.status) }}</p>
        <p><strong>分类：</strong>{{ historyDetail.categories_count }} 个</p>
        <p><strong>指标：</strong>{{ historyDetail.metrics_count }} 条，成功 {{ historyDetail.success_metrics }} 条，失败 {{ historyDetail.failed_metrics }} 条</p>
        <el-alert v-if="historyDetail.error_message" :title="historyDetail.error_message" type="error" :closable="false" />
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, watch, computed } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage } from 'element-plus'
const API = import.meta.env.VITE_API_URL || '/api'
const ax = createApiClient(API)

const props = defineProps({
  selectedIds: {
    type: Array,
    default: () => []
  },
  onClearSelection: {
    type: Function,
    required: true
  }
})

// 状态管理
const loading = ref({
  batchUpdate: false,
  batchDelete: false,
  batchEnable: false,
  batchDisable: false,
  any: false
})
const loadingAny = computed(() => Object.entries(loading.value).some(([key, value]) => key !== 'any' && value))

const updateDialogVisible = ref(false)
const updateForm = ref({
  name: '',
  description: '',
  score_type: '',
  score_value: null,
  is_deduction: false,
  is_one_time: false,
  requires_proof: false,
  sort_order: null
})

// 导入历史相关
const historyDialogVisible = ref(false)
const historyDetailVisible = ref(false)
const historyDetail = ref(null)
const currentPage = ref(1)
const limit = ref(10)
const importHistories = ref({ histories: [], total: 0, page: 1, pages: 1 })
const statistics = ref(null)

// 计算属性
const selectedCount = computed(() => props.selectedIds.length)

// 方法定义

// 批量更新
const handleBatchUpdate = async () => {
  if (!props.selectedIds.length) return

  // 过滤掉空值
  const updates = {}
  Object.entries(updateForm.value).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) {
      updates[key] = value
    }
  })

  if (Object.keys(updates).length === 0) {
    ElMessage.warning('请至少选择一个要更新的字段')
    return
  }

  loading.value.batchUpdate = true
  try {
    const response = await ax.post('/metrics/batch-update', {
      ids: props.selectedIds,
      updates
    })

    ElMessage.success(response.data.message || '批量更新成功')
    emit('refresh-data')
    updateDialogVisible.value = false
    clearUpdateForm()
  } catch (error) {
    console.error('批量更新失败:', error)
    ElMessage.error(error.response?.data?.message || '批量更新失败')
  } finally {
    loading.value.batchUpdate = false
  }
}

// 批量启用
const handleBatchEnable = async () => {
  if (!confirm('确定要启用选中的所有指标吗？')) return

  loading.value.batchEnable = true
  try {
        const response = await ax.post('/metrics/batch-enable', {
      ids: props.selectedIds
    })

    ElMessage.success(response.data.message || '批量启用成功')
    emit('refresh-data')
  } catch (error) {
    console.error('批量启用失败:', error)
    ElMessage.error(error.response?.data?.message || '批量启用失败')
  } finally {
    loading.value.batchEnable = false
  }
}

// 批量禁用
const handleBatchDisable = async () => {
  if (!confirm('确定要禁用选中的所有指标吗？')) return

  loading.value.batchDisable = true
  try {
        const response = await ax.post('/metrics/batch-disable', {
      ids: props.selectedIds
    })

    ElMessage.success(response.data.message || '批量禁用成功')
    emit('refresh-data')
  } catch (error) {
    console.error('批量禁用失败:', error)
    ElMessage.error(error.response?.data?.message || '批量禁用失败')
  } finally {
    loading.value.batchDisable = false
  }
}

// 批量删除
const handleBatchDelete = async () => {
  if (!confirm('确定要停用选中的所有指标吗？停用后仍可通过批量启用恢复。')) return

  loading.value.batchDelete = true
  try {
        const response = await ax.post('/metrics/batch-delete', {
      ids: props.selectedIds
    })

    ElMessage.success(response.data.message || '批量删除成功')
    emit('refresh-data')
  } catch (error) {
    console.error('批量删除失败:', error)
    ElMessage.error(error.response?.data?.message || '批量删除失败')
  } finally {
    loading.value.batchDelete = false
  }
}

// 取消选择
const clearSelection = () => {
  props.onClearSelection()
}

// 打开批量更新对话框
const openBatchUpdate = () => {
  updateDialogVisible.value = true
}

// 清除更新表单
const clearUpdateForm = () => {
  Object.keys(updateForm.value).forEach(key => {
    if (key === 'is_deduction' || key === 'is_one_time' || key === 'requires_proof') {
      updateForm.value[key] = false
    } else {
      updateForm.value[key] = ''
    }
  })
}

// 导入历史相关方法

// 加载导入历史
const loadImportHistories = async (page = 1) => {
  try {
        const response = await ax.get('/import-histories', {
      params: {
        page,
        limit: limit.value
      }
    })
    importHistories.value = response.data.data
  } catch (error) {
    console.error('加载导入历史失败:', error)
    ElMessage.error('加载导入历史失败')
  }
}

// 加载统计数据
const loadStatistics = async () => {
  try {
        const response = await ax.get('/import-histories/statistics')
    statistics.value = response.data.data
  } catch (error) {
    console.error('加载统计数据失败:', error)
    ElMessage.error('加载统计数据失败')
  }
}

// 查看历史详情
const viewHistoryDetails = async (history) => {
  try {
        const response = await ax.get(`/import-histories/${history.id}`)
    historyDetail.value = response.data.data
    historyDetailVisible.value = true
  } catch (error) {
    console.error('获取历史详情失败:', error)
    ElMessage.error('获取历史详情失败')
  }
}

// 格式化日期
const formatDate = (dateString, format = 'YYYY-MM-DD') => {
  if (!dateString) return ''
  const date = new Date(dateString)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')

  switch (format) {
    case 'YYYY-MM-DD':
      return `${year}-${month}-${day}`
    case 'HH:mm':
      return `${hours}:${minutes}`
    case 'YYYY-MM-DD HH:mm':
      return `${year}-${month}-${day} ${hours}:${minutes}`
    default:
      return `${year}-${month}-${day}`
  }
}

// 获取状态类型
const getStatusType = (status) => {
  switch (status) {
    case 'completed': return 'success'
    case 'partial': return 'warning'
    case 'failed': return 'danger'
    case 'pending': return 'info'
    default: return ''
  }
}

// 获取状态文本
const getStatusText = (status) => {
  switch (status) {
    case 'completed': return '已完成'
    case 'partial': return '部分完成'
    case 'failed': return '失败'
    case 'pending': return '处理中'
    default: return status
  }
}

// 获取状态标签类型
const getStatusTagType = (status) => {
  switch (status) {
    case 'completed': return 'success'
    case 'partial': return 'warning'
    case 'failed': return 'danger'
    case 'pending': return 'info'
    default: return ''
  }
}

// 打开导入历史对话框
const openImportHistory = async () => {
  historyDialogVisible.value = true
  currentPage.value = 1
  await Promise.all([
    loadImportHistories(1),
    loadStatistics()
  ])
}

// 暴露给父组件的方法
defineExpose({
  openBatchUpdate,
  openImportHistory
})

// 事件定义
const emit = defineEmits(['refresh-data'])
</script>

<style scoped>
.batch-operations {
  position: relative;
}

/* 批量操作工具栏 */
.batch-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
  border: 1px solid #e8eaf6;
  border-radius: 8px;
  margin-bottom: 16px;
  animation: slideDown 0.3s ease-out;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.selection-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.count {
  font-size: 18px;
  font-weight: 700;
  color: #1a237e;
  font-family: 'Playfair Display', serif;
}

.label {
  font-size: 14px;
  color: #546e7a;
}

.action-buttons {
  display: flex;
  gap: 8px;
  align-items: center;
}

/* 批量更新表单 */
.batch-update-form {
  max-height: 400px;
  overflow-y: auto;
  padding-right: 8px;
}

/* 导入历史 */
.import-history {
  min-height: 300px;
}

.stats-cards {
  display: flex;
  gap: 16px;
  margin-bottom: 24px;
  padding: 16px;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
  border-radius: 8px;
  border: 1px solid #e8eaf6;
}

.stat-card {
  text-align: center;
  flex: 1;
}

.stat-number {
  font-size: 24px;
  font-weight: 700;
  color: #1a237e;
  font-family: 'Playfair Display', serif;
}

.stat-label {
  font-size: 12px;
  color: #546e7a;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.timeline-content {
  padding: 8px 0;
}

.timeline-content h4 {
  margin: 0 0 4px 0;
  font-size: 14px;
  color: #1a237e;
  font-weight: 600;
}

.summary {
  margin: 0 0 8px 0;
  font-size: 13px;
  color: #546e7a;
  line-height: 1.4;
}

.timeline-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.pagination {
  display: flex;
  justify-content: center;
  margin-top: 20px;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .batch-toolbar {
    flex-direction: column;
    gap: 12px;
    align-items: stretch;
  }

  .selection-info {
    justify-content: center;
  }

  .action-buttons {
    justify-content: center;
  }

  .stats-cards {
    flex-direction: column;
    gap: 12px;
  }

  .timeline-content {
    padding: 12px 0;
  }

  .timeline-actions {
    justify-content: space-between;
  }
}
</style>
