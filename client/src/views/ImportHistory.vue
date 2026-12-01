<template>
  <div class="import-history-page">
    <!-- 页面头部 -->
    <div class="page-head">
      <div class="page-title">
        AI导入历史
        <span class="soon-badge">
          <span class="soon-badge__dot" aria-hidden="true"></span>敬请期待
        </span>
      </div>
      <div class="head-actions">
        <el-button
          type="primary"
          @click="loadStatistics"
          :loading="statisticsLoading"
        >
          刷新统计
        </el-button>
      </div>
    </div>

    <!-- AI 指标识别已封存：本页暂无数据来源。先说清楚，而不是让管理员对着 0 条记录猜。 -->
    <div class="soon-strip">
      <span>AI 指标识别已暂时封存，导入历史将在功能恢复后重新累积；当前没有记录属正常状态。</span>
    </div>

    <!-- 统计卡片 -->
    <div class="stats-section" v-if="statistics">
      <div class="stats-grid">
        <div class="stat-card primary">
          <div class="stat-icon">
            <el-icon><Document /></el-icon>
          </div>
          <div class="stat-content">
            <div class="stat-number">{{ statistics.overview.total_imports }}</div>
            <div class="stat-label">总导入次数</div>
          </div>
        </div>

        <div class="stat-card success">
          <div class="stat-icon">
            <el-icon><TrendCharts /></el-icon>
          </div>
          <div class="stat-content">
            <div class="stat-number">{{ statistics.overview.successful_metrics }}</div>
            <div class="stat-label">成功指标数</div>
          </div>
        </div>

        <div class="stat-card warning">
          <div class="stat-icon">
            <el-icon><DataAnalysis /></el-icon>
          </div>
          <div class="stat-content">
            <div class="stat-number">{{ Math.round(statistics.overview.success_rate || 0) }}%</div>
            <div class="stat-label">成功率</div>
          </div>
        </div>

        <div class="stat-card info">
          <div class="stat-icon">
            <el-icon><Calendar /></el-icon>
          </div>
          <div class="stat-content">
            <div class="stat-number">{{ todayImportCount }}</div>
            <div class="stat-label">今日导入指标</div>
          </div>
        </div>
      </div>

      <!-- 最近7天趋势图 -->
      <div class="chart-section">
        <h3>最近7天导入趋势</h3>
        <div class="daily-stats">
          <div
            v-for="day in last7Days"
            :key="day.date"
            class="day-stat"
            :class="{ active: day.hasData }"
          >
            <div class="day-bar" :style="{ height: `${day.metrics * 2}px` }"></div>
            <div class="day-label">{{ day.label }}</div>
            <div class="day-count" v-if="day.hasData">{{ day.metrics }}</div>
          </div>
        </div>
      </div>
    </div>

    <!-- 过滤器 -->
    <div class="filters-section">
      <el-form :model="filters" inline>
        <el-form-item label="状态">
          <el-select v-model="filters.status" placeholder="全部状态" clearable>
            <el-option value="completed" label="已完成" />
            <el-option value="partial" label="部分完成" />
            <el-option value="failed" label="失败" />
            <el-option value="pending" label="处理中" />
          </el-select>
        </el-form-item>

        <el-form-item label="开始日期">
          <el-date-picker
            v-model="filters.startDate"
            type="date"
            placeholder="选择开始日期"
            value-format="YYYY-MM-DD"
          />
        </el-form-item>

        <el-form-item label="结束日期">
          <el-date-picker
            v-model="filters.endDate"
            type="date"
            placeholder="选择结束日期"
            value-format="YYYY-MM-DD"
          />
        </el-form-item>

        <el-form-item>
          <el-button type="primary" @click="applyFilters">筛选</el-button>
          <el-button @click="resetFilters">重置</el-button>
        </el-form-item>
      </el-form>
    </div>

    <!-- 导入历史列表 -->
    <div class="history-list-section">
      <div class="list-header">
        <h3>导入记录</h3>
        <span class="total-count">共 {{ importHistories.total }} 条记录</span>
      </div>

      <div class="history-table">
        <el-table
          :data="importHistories.histories"
          style="width: 100%"
          :loading="loading"
          @sort-change="handleSortChange"
        >
          <el-table-column prop="created_at" label="导入时间" width="160" sortable="custom">
            <template #default="{ row }">
              <div class="time-cell">
                <div class="date">{{ formatDate(row.created_at, 'MM-DD') }}</div>
                <div class="time">{{ formatDate(row.created_at, 'HH:mm') }}</div>
              </div>
            </template>
          </el-table-column>

          <el-table-column prop="operator_name" label="操作人" width="120" />

          <el-table-column prop="categories_count" label="分类数" width="80" />

          <el-table-column prop="metrics_count" label="指标数" width="80" />

          <el-table-column prop="success_metrics" label="成功数" width="80" />

          <el-table-column prop="failed_metrics" label="失败数" width="80" />

          <el-table-column prop="status" label="状态" width="100">
            <template #default="{ row }">
              <el-tag :type="getStatusType(row.status)">
                {{ getStatusText(row.status) }}
              </el-tag>
            </template>
          </el-table-column>

          <el-table-column label="操作" width="150" fixed="right">
            <template #default="{ row }">
              <el-button
                size="small"
                @click="viewDetails(row)"
                :disabled="row.status === 'pending'"
              >
                详情
              </el-button>

              <el-button
                size="small"
                type="success"
                v-if="canRollback(row)"
                @click="rollbackPartial(row)"
              >
                回滚本次导入
              </el-button>
            </template>
          </el-table-column>
        </el-table>

        <!-- 分页 -->
        <div class="pagination-section" v-if="importHistories.pages > 1">
          <el-pagination
            v-model:current-page="currentPage"
            v-model:page-size="pageSize"
            :page-sizes="[10, 20, 50, 100]"
            :total="importHistories.total"
            layout="total, sizes, prev, pager, next, jumper"
            @size-change="handleSizeChange"
            @current-change="loadImportHistories"
          />
        </div>
      </div>
    </div>

    <!-- 详情对话框 -->
    <el-dialog
      v-model="detailDialogVisible"
      title="导入详情"
      width="700px"
      destroy-on-close
    >
      <div class="detail-content" v-if="selectedHistory">
        <div class="detail-header">
          <h4>{{ selectedHistory.operator_name }} - {{ formatDate(selectedHistory.created_at) }}</h4>
          <el-tag :type="getStatusType(selectedHistory.status)">
            {{ getStatusText(selectedHistory.status) }}
          </el-tag>
        </div>

        <div class="detail-stats">
          <div class="stat-item">
            <span class="label">分类数量:</span>
            <span class="value">{{ selectedHistory.categories_count }}</span>
          </div>
          <div class="stat-item">
            <span class="label">指标总数:</span>
            <span class="value">{{ selectedHistory.metrics_count }}</span>
          </div>
          <div class="stat-item">
            <span class="label">成功指标:</span>
            <span class="value success">{{ selectedHistory.success_metrics }}</span>
          </div>
          <div class="stat-item">
            <span class="label">失败指标:</span>
            <span class="value danger">{{ selectedHistory.failed_metrics }}</span>
          </div>
        </div>

        <div class="detail-error" v-if="selectedHistory.error_message">
          <h5>错误信息:</h5>
          <el-alert
            :title="selectedHistory.error_message"
            type="error"
            show-icon
            :closable="false"
          />
        </div>

        <div class="detail-actions">
          <el-button @click="detailDialogVisible = false">关闭</el-button>
          <el-button
            type="primary"
            v-if="canRollback(selectedHistory)"
            @click="rollbackPartial(selectedHistory)"
          >
            回滚本次导入
          </el-button>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, computed } from 'vue'
import {
  Document,
  TrendCharts,
  DataAnalysis,
  Calendar,
  Search,
  Refresh
} from '@element-plus/icons-vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage } from 'element-plus'
const API = import.meta.env.VITE_API_URL || '/api'
const ax = createApiClient(API)

// 响应式数据
const loading = ref(false)
const statistics = ref(null)
const statisticsLoading = ref(false)
const importHistories = ref({ histories: [], total: 0, page: 1, pages: 1 })
const currentPage = ref(1)
const pageSize = ref(20)

// 过滤器和排序
const filters = reactive({
  status: '',
  startDate: '',
  endDate: '',
  sortBy: 'created_at',
  sortOrder: 'descending'
})

// 详情相关
const detailDialogVisible = ref(false)
const selectedHistory = ref(null)

const todayImportCount = computed(() => {
  const today = new Date().toISOString().slice(0, 10)
  return (statistics.value?.daily_stats || [])
    .filter(day => String(day.date).slice(0, 10) === today)
    .reduce((sum, day) => sum + Number(day.metrics_added || 0), 0)
})

const canRollback = (history) => {
  const ids = history?.metadata?.created_metric_ids
  return ['completed', 'partial'].includes(history?.status)
    && Array.isArray(ids) && ids.length > 0 && !history?.metadata?.rolled_back_at
}

// 最近7天数据计算属性
const last7Days = computed(() => {
  if (!statistics.value?.daily_stats) return []

  const days = []
  const today = new Date()
  const dayLabels = ['今天', '昨天', '前天', '3天前', '4天前', '5天前', '6天前']

  for (let i = 6; i >= 0; i--) {
    const date = new Date(today)
    date.setDate(date.getDate() - i)
    const dateStr = date.toISOString().split('T')[0]

    const dayData = statistics.value.daily_stats.find(d => d.date === dateStr)

    days.push({
      date: dateStr,
      label: dayLabels[i],
      metrics: dayData ? dayData.metrics_added : 0,
      hasData: !!dayData
    })
  }

  return days.reverse()
})

// 方法定义

// 加载统计数据
const loadStatistics = async () => {
  statisticsLoading.value = true
  try {
    const response = await ax.get('/import-histories/statistics')
    statistics.value = response.data.data
  } catch (error) {
    console.error('加载统计数据失败:', error)
    ElMessage.error('加载统计数据失败')
  } finally {
    statisticsLoading.value = false
  }
}

// 加载导入历史
const loadImportHistories = async (page = 1) => {
  loading.value = true
  currentPage.value = page

  try {
    const params = {
      page,
      limit: pageSize.value,
      ...Object.fromEntries(
        Object.entries(filters).filter(([_, value]) => value !== '')
      )
    }

    const response = await ax.get('/import-histories', { params })
    importHistories.value = response.data.data
  } catch (error) {
    console.error('加载导入历史失败:', error)
    ElMessage.error('加载导入历史失败')
  } finally {
    loading.value = false
  }
}

// 应用过滤器
const applyFilters = () => {
  currentPage.value = 1
  loadImportHistories(1)
}

// 重置过滤器
const resetFilters = () => {
  Object.keys(filters).forEach(key => {
    filters[key] = ''
  })
  applyFilters()
}

// 处理排序变化
const handleSortChange = ({ prop, order }) => {
  filters.sortBy = prop
  filters.sortOrder = order
  loadImportHistories(currentPage.value)
}

// 处理分页大小变化
const handleSizeChange = (newSize) => {
  pageSize.value = newSize
  loadImportHistories(1)
}

// 查看详情
const viewDetails = async (history) => {
  try {
    const response = await ax.get(`/import-histories/${history.id}`)
    selectedHistory.value = response.data.data
    detailDialogVisible.value = true
  } catch (error) {
    console.error('获取历史详情失败:', error)
    ElMessage.error('获取历史详情失败')
  }
}

// 部分回滚
const rollbackPartial = async (history) => {
  if (!canRollback(history)) return
  if (!window.confirm(`确认回滚本次导入的 ${history.metadata.created_metric_ids.length} 条指标吗？`)) return
  try {
    const response = await ax.post(`/import-histories/${history.id}/rollback`)
    ElMessage.success(response.data.message || '回滚成功')
    await Promise.all([loadStatistics(), loadImportHistories(currentPage.value)])
    if (selectedHistory.value?.id === history.id) {
      selectedHistory.value = (await ax.get(`/import-histories/${history.id}`)).data.data
    }
  } catch (error) {
    ElMessage.error(error.response?.data?.message || '回滚失败')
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
    case 'MM-DD':
      return `${month}-${day}`
    case 'HH:mm':
      return `${hours}:${minutes}`
    case 'YYYY-MM-DD':
      return `${year}-${month}-${day}`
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

// 生命周期钩子
onMounted(async () => {
  await Promise.all([
    loadStatistics(),
    loadImportHistories()
  ])
})
</script>

<style scoped>
.import-history-page {
  padding: 40px 48px;
  background: var(--bg, #FAFAF8);
  min-height: 100vh;
}

/* 全局 style.css 的 .page-head 引用了 pageFadeUp，但 keyframes 只存在于各组件的
   scoped 块内，scoped 会被 Vue 重命名而无法供全局规则使用。就近声明一次。 */
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* 页面头部 */
.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 28px;
  animation: pageFadeUp 0.38s var(--motion-ease-out) both;
}

.page-title {
  display: flex;
  align-items: center;
  gap: 10px;
  font-family: 'Noto Serif SC', serif;
  font-size: 22px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
}

.head-actions {
  display: flex;
  gap: 12px;
}

/* 统计卡片 */
.stats-section {
  margin-bottom: 32px;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}

.stat-card {
  display: flex;
  align-items: center;
  padding: 20px;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
  border-radius: 12px;
  border: 1px solid #e8eaf6;
  transition: all 0.3s ease;
}

.stat-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.1);
}

.stat-card.primary .stat-icon { color: #1a237e; }
.stat-card.success .stat-icon { color: #2e7d32; }
.stat-card.warning .stat-icon { color: #f57c00; }
.stat-card.info .stat-icon { color: #0288d1; }

.stat-icon {
  font-size: 32px;
  margin-right: 16px;
}

.stat-content {
  flex: 1;
}

.stat-number {
  font-size: 24px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
  font-family: 'Playfair Display', serif;
  line-height: 1.2;
}

.stat-label {
  font-size: 13px;
  color: #546e7a;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  margin-top: 4px;
}

/* 图表区域 */
.chart-section {
  padding: 20px;
  background: white;
  border-radius: 12px;
  border: 1px solid #e8eaf6;
}

.chart-section h3 {
  margin: 0 0 20px 0;
  font-size: 16px;
  color: #1a237e;
  font-weight: 600;
}

.daily-stats {
  display: flex;
  justify-content: space-between;
  align-items: end;
  height: 120px;
  padding: 0 10px;
}

.day-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  flex: 1;
  max-width: 40px;
}

.day-bar {
  width: 20px;
  background: linear-gradient(to top, #e8eaf6, #1a237e);
  border-radius: 10px 10px 0 0;
  min-height: 4px;
  transition: all 0.3s ease;
}

.day-bar.active {
  background: linear-gradient(to top, #c5cae9, #1a237e);
}

.day-label {
  font-size: 11px;
  color: #546e7a;
  text-align: center;
}

.day-count {
  font-size: 10px;
  color: #1a237e;
  font-weight: 600;
}

/* 过滤器区域 */
.filters-section {
  background: white;
  padding: 20px;
  border-radius: 12px;
  border: 1px solid #e8eaf6;
  margin-bottom: 24px;
}

/* 历史列表 */
.history-list-section {
  background: white;
  border-radius: 12px;
  border: 1px solid #e8eaf6;
  overflow: hidden;
}

.list-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px;
  border-bottom: 1px solid #e8eaf6;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
}

.list-header h3 {
  margin: 0;
  font-size: 16px;
  color: #1a237e;
  font-weight: 600;
}

.total-count {
  font-size: 13px;
  color: #546e7a;
}

.pagination-section {
  padding: 16px 24px;
  border-top: 1px solid #e8eaf6;
  background: #fafafa;
}

/* 时间单元格样式 */
.time-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.time-cell .date {
  font-size: 13px;
  color: #1a237e;
  font-weight: 600;
}

.time-cell .time {
  font-size: 11px;
  color: #546e7a;
}

/* 详情对话框 */
.detail-content {
  padding: 20px 0;
}

.detail-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid #e8eaf6;
}

.detail-header h4 {
  margin: 0;
  font-size: 16px;
  color: #1a237e;
  font-weight: 600;
}

.detail-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 16px;
  margin-bottom: 20px;
}

.stat-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: #f8f9ff;
  border-radius: 8px;
}

.stat-item .label {
  font-size: 13px;
  color: #546e7a;
}

.stat-item .value {
  font-size: 14px;
  font-weight: 600;
  color: #1a237e;
}

.stat-item .value.success {
  color: #2e7d32;
}

.stat-item .value.danger {
  color: #d32f2f;
}

.detail-error {
  margin-bottom: 20px;
}

.detail-error h5 {
  margin: 0 0 12px 0;
  font-size: 14px;
  color: #1a237e;
  font-weight: 600;
}

.detail-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 20px;
  border-top: 1px solid #e8eaf6;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .import-history-page {
    padding: 20px 16px;
  }

  .stats-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .daily-stats {
    height: 80px;
  }

  .day-stat {
    max-width: 30px;
  }

  .day-bar {
    width: 16px;
  }

  .filters-section .el-form {
    flex-direction: column;
    align-items: stretch;
  }

  .filters-section .el-form-item {
    margin-bottom: 12px;
  }

  .list-header {
    flex-direction: column;
    gap: 12px;
    align-items: stretch;
  }
}
</style>
