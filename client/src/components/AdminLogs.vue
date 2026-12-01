<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import {
  CircleCheck,
  CircleClose,
  Connection,
  Document,
  Filter,
  Iphone,
  Monitor,
  Refresh,
  Search,
  WarningFilled,
} from '@element-plus/icons-vue'
import { api } from '../services/apiClient'

const props = defineProps({
  scope: {
    type: String,
    default: 'school',
    validator: value => ['school', 'college'].includes(value),
  },
})

const isSchool = computed(() => props.scope === 'school')
const pageTitle = computed(() => (isSchool.value ? '审计日志' : '个人登录日志'))
const scopeLabel = computed(() => (isSchool.value ? '全校范围' : '个人范围（院级）'))
const scopeHint = computed(() => (
  isSchool.value
    ? '记录全校管理员可见的关键操作、结果与请求信息'
    : '仅展示当前登录账号的登录记录，不代表全院登录汇总'
))
const endpoint = computed(() => (isSchool.value ? '/audit-events' : '/auth/login-logs'))

const rows = ref([])
const pagination = ref({ page: 1, page_size: 50, total: 0 })
const loading = ref(false)
const errorMessage = ref('')
const filters = ref({ eventType: '', outcome: '', dates: [] })
const requestSerial = ref(0)

const outcomeOptions = [
  { value: 'success', label: '成功', tone: 'success' },
  { value: 'denied', label: '拒绝', tone: 'warning' },
  { value: 'failure', label: '失败', tone: 'danger' },
]

const knownEventTypes = [
  'login',
  'logout',
  'application_submit',
  'application_review',
  'workflow_transition',
  'user_create',
  'user_update',
  'user_delete',
  'announcement_create',
  'announcement_update',
  'announcement_delete',
]

const eventOptions = computed(() => {
  const values = new Set(knownEventTypes)
  rows.value.forEach(row => row?.event_type && values.add(String(row.event_type)))
  return Array.from(values).map(value => ({ value, label: eventLabel(value) }))
})

const visibleRows = computed(() => {
  if (isSchool.value || !filters.value.dates?.length) return rows.value
  const [from, to] = filters.value.dates
  const start = from ? new Date(`${from}T00:00:00`).getTime() : Number.NEGATIVE_INFINITY
  const end = to ? new Date(`${to}T23:59:59.999`).getTime() : Number.POSITIVE_INFINITY
  return rows.value.filter(row => {
    const value = new Date(row?.created_at || 0).getTime()
    return Number.isFinite(value) && value >= start && value <= end
  })
})

function eventLabel(value) {
  const labels = {
    login: '登录',
    logout: '退出登录',
    login_success: '登录成功',
    login_failed: '登录失败',
    'auth.login': '登录',
    'auth.logout': '退出登录',
    'auth.denied': '认证拒绝',
    'auth.error': '认证错误',
    'authz.denied': '权限拒绝',
    'http.request': '接口请求',
    application_submit: '提交申请',
    application_review: '审核申请',
    'application.created': '提交申请',
    'application.reviewed': '审核申请',
    'application.withdrawn': '撤回申请',
    'appeal.created': '提交申诉',
    'appeal.handled': '处理申诉',
    workflow_transition: '流程流转',
    'workflow.transitioned': '流程流转',
    'workflow.returned': '流程退回',
    'workflow.denied': '流程拒绝',
    user_create: '创建用户',
    user_update: '更新用户',
    user_delete: '删除用户',
    'user.created': '创建用户',
    'user.updated': '更新用户',
    'user.deleted': '删除用户',
    announcement_create: '发布公告',
    announcement_update: '更新公告',
    announcement_delete: '删除公告',
    ANNOUNCEMENT_CREATED: '发布公告',
    ANNOUNCEMENT_WITHDRAWN: '撤回公告',
    'attachment.uploaded': '上传附件',
    'attachment.failed': '附件处理失败',
    'attachment.rejected': '附件被拒绝',
    'metric.created': '创建指标',
    'metric.updated': '更新指标',
    'metric.deleted': '删除指标',
    'metrics.batch_updated': '批量更新指标',
    'metrics.batch_deleted': '批量删除指标',
    'metrics.batch_enabled': '批量启用指标',
    'metrics.batch_disabled': '批量停用指标',
    'metrics_import.parsed': '解析指标导入',
    'metrics_import.confirmed': '确认指标导入',
    'metrics_import.failed': '指标导入失败',
    'metrics_import.rolled_back': '回滚指标导入',
    'metrics_import.rejected': '指标导入被拒绝',
    'semester.created': '创建学期',
    'semester.updated': '更新学期',
    'semester.archived': '归档学期',
    'semester.locked': '锁定学期',
  }
  return labels[value] || String(value || '未知事件').replace(/[._-]+/g, ' ')
}

function outcomeLabel(value) {
  return outcomeOptions.find(option => option.value === value)?.label || String(value || '未知')
}

function outcomeTone(value) {
  return outcomeOptions.find(option => option.value === value)?.tone || 'info'
}

function roleLabel(value) {
  const labels = {
    school_admin: '校级管理员',
    college_admin: '院级管理员',
    counselor: '辅导员',
    class_committee: '班委',
    student: '学生',
  }
  return labels[value] || value || '系统'
}

function formatDateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function formatDevice(userAgent) {
  if (!userAgent) return '未知设备'
  if (/iPhone|Android.*Mobile|Mobile/i.test(userAgent)) return '移动设备'
  if (/iPad|Android/i.test(userAgent)) return '平板设备'
  return '桌面设备'
}

function deviceIcon(userAgent) {
  if (!userAgent) return Connection
  if (/iPhone|Android.*Mobile|Mobile/i.test(userAgent)) return Iphone
  return Monitor
}

function shortText(value, fallback = '—') {
  if (value === null || value === undefined || value === '') return fallback
  return String(value)
}

function queryParams() {
  if (!isSchool.value) return {}
  const [from, to] = filters.value.dates || []
  return {
    page: pagination.value.page,
    page_size: 50,
    ...(filters.value.eventType ? { event_type: filters.value.eventType } : {}),
    ...(filters.value.outcome ? { outcome: filters.value.outcome } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to: `${to} 23:59:59` } : {}),
  }
}

async function fetchLogs() {
  const serial = ++requestSerial.value
  loading.value = true
  errorMessage.value = ''
  try {
    const response = await api.get(endpoint.value, { params: queryParams() })
    if (serial !== requestSerial.value) return
    const payload = response?.data || {}
    rows.value = Array.isArray(payload.data) ? payload.data : []
    pagination.value = {
      page: Number(payload.pagination?.page || 1),
      page_size: Number(payload.pagination?.page_size || 50),
      total: Number(payload.pagination?.total ?? rows.value.length),
    }
  } catch (error) {
    if (serial !== requestSerial.value) return
    errorMessage.value = error?.response?.data?.message || '日志加载失败，请稍后重试'
  } finally {
    if (serial === requestSerial.value) loading.value = false
  }
}

function applyFilters() {
  pagination.value.page = 1
  fetchLogs()
}

function resetFilters() {
  filters.value = { eventType: '', outcome: '', dates: [] }
  pagination.value.page = 1
  fetchLogs()
}

function retry() {
  fetchLogs()
}

function handlePageChange(page) {
  pagination.value.page = page
  fetchLogs()
}

watch(() => props.scope, () => {
  filters.value = { eventType: '', outcome: '', dates: [] }
  pagination.value = { page: 1, page_size: 50, total: 0 }
  rows.value = []
  fetchLogs()
})

onMounted(fetchLogs)
</script>

<template>
  <main class="admin-logs" :class="`admin-logs--${scope}`" aria-labelledby="admin-logs-title">
    <header class="logs-header">
      <div>
        <div class="logs-eyebrow">SECURITY · {{ isSchool ? 'AUDIT TRAIL' : 'ACCOUNT ACTIVITY' }}</div>
        <div class="logs-title-row">
          <h1 id="admin-logs-title">{{ pageTitle }}</h1>
          <span class="scope-badge"><span class="scope-dot" aria-hidden="true"></span>{{ scopeLabel }}</span>
        </div>
        <p class="logs-hint">{{ scopeHint }}</p>
      </div>
      <button class="icon-button" type="button" :disabled="loading" aria-label="刷新日志" title="刷新日志" @click="retry">
        <Refresh :class="{ spinning: loading }" aria-hidden="true" />
      </button>
    </header>

    <section class="logs-toolbar" aria-label="日志筛选">
      <div v-if="isSchool" class="filter-field filter-field-event">
        <label for="log-event">事件</label>
        <el-select id="log-event" v-model="filters.eventType" :teleported="false" clearable filterable allow-create default-first-option placeholder="全部事件" class="filter-control">
          <el-option v-for="option in eventOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </div>
      <div v-if="isSchool" class="filter-field filter-field-outcome">
        <label for="log-outcome">结果</label>
        <el-select id="log-outcome" v-model="filters.outcome" :teleported="false" clearable placeholder="全部结果" class="filter-control">
          <el-option v-for="option in outcomeOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </div>
      <div class="filter-field filter-field-date">
        <label for="log-date">日期</label>
        <el-date-picker
          id="log-date"
          v-model="filters.dates"
          type="daterange"
          value-format="YYYY-MM-DD"
          range-separator="至"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          clearable
          :teleported="false"
          class="filter-control"
        />
      </div>
      <div class="toolbar-actions">
        <el-button type="primary" :loading="loading" @click="applyFilters">
          <Search aria-hidden="true" />
          查询
        </el-button>
        <el-button plain :disabled="loading" @click="resetFilters">
          <Filter aria-hidden="true" />
          重置
        </el-button>
      </div>
    </section>

    <div v-if="errorMessage && visibleRows.length" class="logs-inline-error" role="status">
      <WarningFilled aria-hidden="true" />
      <span>{{ errorMessage }}</span>
      <button type="button" class="text-button" @click="retry">重试</button>
    </div>

    <section class="logs-panel" aria-live="polite">
      <div v-if="loading" class="logs-state logs-state-loading">
        <el-skeleton :rows="5" animated />
      </div>

      <div v-else-if="errorMessage && !visibleRows.length" class="logs-state logs-state-error" role="alert">
        <WarningFilled aria-hidden="true" />
        <strong>日志暂时无法加载</strong>
        <span>{{ errorMessage }}</span>
        <el-button type="primary" plain @click="retry">
          <Refresh aria-hidden="true" />
          重试
        </el-button>
      </div>

      <div v-else-if="!visibleRows.length" class="logs-state logs-state-empty">
        <Document aria-hidden="true" />
        <strong>{{ isSchool ? '暂无审计日志' : '暂无个人登录记录' }}</strong>
        <span>{{ isSchool ? '调整筛选条件后再试' : '当前账号还没有可展示的登录记录' }}</span>
      </div>

      <template v-else>
        <div class="table-meta">
          <span>{{ isSchool ? '审计事件' : '登录记录' }}</span>
          <span class="table-count">共 {{ isSchool ? pagination.total : visibleRows.length }} 条</span>
        </div>

        <div class="table-scroll">
          <el-table v-if="isSchool" :data="visibleRows" row-key="id" class="logs-table" table-layout="fixed">
            <el-table-column label="时间" min-width="176">
              <template #default="{ row }"><time :datetime="row.created_at">{{ formatDateTime(row.created_at) }}</time></template>
            </el-table-column>
            <el-table-column label="事件" min-width="154" show-overflow-tooltip>
              <template #default="{ row }"><span class="event-name">{{ eventLabel(row.event_type) }}</span></template>
            </el-table-column>
            <el-table-column label="结果" width="96">
              <template #default="{ row }">
                <el-tag size="small" effect="light" :type="outcomeTone(row.outcome)">
                  <CircleCheck v-if="row.outcome === 'success'" aria-hidden="true" />
                  <CircleClose v-else-if="row.outcome === 'failure' || row.outcome === 'denied'" aria-hidden="true" />
                  {{ outcomeLabel(row.outcome) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作者" min-width="134" show-overflow-tooltip>
              <template #default="{ row }">{{ roleLabel(row.actor_role) }}<span v-if="row.actor_id" class="subtle-id"> #{{ row.actor_id }}</span></template>
            </el-table-column>
            <el-table-column label="目标" min-width="146" show-overflow-tooltip>
              <template #default="{ row }">{{ shortText(row.target_type || row.target_id) }}</template>
            </el-table-column>
            <el-table-column label="IP 地址" width="136">
              <template #default="{ row }"><code>{{ shortText(row.ip) }}</code></template>
            </el-table-column>
            <el-table-column label="请求 ID" min-width="160" show-overflow-tooltip>
              <template #default="{ row }"><code>{{ shortText(row.request_id) }}</code></template>
            </el-table-column>
          </el-table>

          <el-table v-else :data="visibleRows" row-key="created_at" class="logs-table logs-table-login" table-layout="fixed">
            <el-table-column label="登录时间" min-width="190">
              <template #default="{ row }"><time :datetime="row.created_at">{{ formatDateTime(row.created_at) }}</time></template>
            </el-table-column>
            <el-table-column label="设备" min-width="180">
              <template #default="{ row }">
                <span class="device-name"><component :is="deviceIcon(row.user_agent)" aria-hidden="true" />{{ formatDevice(row.user_agent) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="IP 地址" width="168">
              <template #default="{ row }"><code>{{ shortText(row.ip) }}</code></template>
            </el-table-column>
            <el-table-column label="结果" width="110">
              <template #default><el-tag size="small" type="success" effect="light"><CircleCheck aria-hidden="true" />成功</el-tag></template>
            </el-table-column>
            <el-table-column label="浏览器信息" min-width="300" show-overflow-tooltip>
              <template #default="{ row }">{{ shortText(row.user_agent, '未知浏览器') }}</template>
            </el-table-column>
          </el-table>
        </div>

        <div v-if="isSchool && pagination.total > pagination.page_size" class="logs-pagination">
          <el-pagination
            background
            layout="prev, pager, next"
            :current-page="pagination.page"
            :page-size="pagination.page_size"
            :total="pagination.total"
            @current-change="handlePageChange"
          />
        </div>
      </template>
    </section>
  </main>
</template>

<style scoped>
.admin-logs {
  --logs-content: var(--admin-content, #f5f7fa);
  --logs-panel: var(--admin-panel, #fff);
  --logs-text: var(--admin-text, #1f2937);
  --logs-muted: var(--admin-muted, #64748b);
  --logs-border: var(--admin-border, #e5e7eb);
  --logs-primary: var(--admin-primary, #1677ff);
  --logs-danger: var(--admin-danger, #d9485f);
  --el-bg-color: var(--logs-panel);
  --el-bg-color-overlay: var(--logs-panel);
  --el-fill-color-blank: var(--logs-panel);
  --el-fill-color-light: color-mix(in srgb, var(--logs-content) 72%, var(--logs-panel));
  --el-fill-color-lighter: color-mix(in srgb, var(--logs-content) 56%, var(--logs-panel));
  --el-fill-color-extra-light: color-mix(in srgb, var(--logs-content) 36%, var(--logs-panel));
  --el-text-color-primary: var(--logs-text);
  --el-text-color-regular: var(--logs-text);
  --el-text-color-secondary: var(--logs-muted);
  --el-text-color-placeholder: var(--logs-muted);
  --el-border-color: var(--logs-border);
  --el-border-color-light: var(--logs-border);
  --el-border-color-lighter: var(--logs-border);
  --el-skeleton-color: color-mix(in srgb, var(--logs-muted) 18%, var(--logs-panel));
  --el-skeleton-to-color: color-mix(in srgb, var(--logs-muted) 8%, var(--logs-panel));
  min-height: 100%;
  padding: 30px 34px 42px;
  background: var(--logs-content);
  color: var(--logs-text);
}

.logs-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin: 0 auto 22px;
  max-width: 1440px;
}

.logs-eyebrow {
  margin-bottom: 6px;
  color: var(--logs-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
}

.logs-title-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.logs-title-row h1 { margin: 0; color: var(--logs-text); font-size: 26px; line-height: 1.25; font-weight: 700; }
.logs-hint { margin: 8px 0 0; color: var(--logs-muted); font-size: 13px; }
.scope-badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border: 1px solid color-mix(in srgb, var(--logs-primary) 28%, transparent); border-radius: 5px; color: var(--logs-primary); background: color-mix(in srgb, var(--logs-primary) 8%, transparent); font-size: 12px; font-weight: 600; }
.scope-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: 1px solid var(--logs-border); border-radius: 6px; color: var(--logs-muted); background: var(--logs-panel); cursor: pointer; transition: border-color 0.18s, color 0.18s, background 0.18s; }
.icon-button:hover:not(:disabled) { border-color: var(--logs-primary); color: var(--logs-primary); background: color-mix(in srgb, var(--logs-primary) 5%, var(--logs-panel)); }
.icon-button:disabled { cursor: wait; opacity: 0.65; }
.icon-button svg { width: 17px; height: 17px; }
.spinning { animation: spin 0.9s linear infinite; }

.logs-toolbar { display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap; max-width: 1440px; margin: 0 auto 16px; padding: 16px; border: 1px solid var(--logs-border); border-radius: 8px; background: var(--logs-panel); }
.filter-field { display: flex; flex-direction: column; gap: 5px; }
.filter-field label { color: var(--logs-muted); font-size: 12px; font-weight: 600; }
.filter-control { width: 190px; }
.filter-field-date .filter-control { width: 270px; }
.logs-toolbar :deep(.el-select__wrapper),
.logs-toolbar :deep(.el-input__wrapper),
.logs-toolbar :deep(.el-range-editor.el-input__wrapper) {
  background: var(--logs-panel);
  box-shadow: 0 0 0 1px var(--logs-border) inset;
}
.logs-toolbar :deep(.el-select__selected-item),
.logs-toolbar :deep(.el-input__inner),
.logs-toolbar :deep(.el-range-input),
.logs-toolbar :deep(.el-range-separator) { color: var(--logs-text); }
.logs-toolbar :deep(.el-select__placeholder),
.logs-toolbar :deep(.el-input__inner::placeholder),
.logs-toolbar :deep(.el-range-input::placeholder) { color: var(--logs-muted); }
.toolbar-actions { display: flex; gap: 8px; margin-left: auto; }
.toolbar-actions :deep(.el-button) { min-width: 84px; }
.toolbar-actions :deep(.el-button.is-plain) { border-color: var(--logs-border); color: var(--logs-text); background: var(--logs-panel); }
.toolbar-actions :deep(.el-button svg), .logs-state :deep(.el-button svg) { width: 15px; height: 15px; margin-right: 4px; vertical-align: -2px; }

.logs-panel { max-width: 1440px; margin: 0 auto; overflow: hidden; border: 1px solid var(--logs-border); border-radius: 8px; background: var(--logs-panel); }
.table-meta { display: flex; align-items: center; justify-content: space-between; padding: 15px 18px; border-bottom: 1px solid var(--logs-border); color: var(--logs-text); font-size: 13px; font-weight: 700; }
.table-count { color: var(--logs-muted); font-weight: 500; }
.table-scroll { overflow-x: auto; }
.logs-table { --el-table-bg-color: var(--logs-panel); --el-table-tr-bg-color: var(--logs-panel); --el-table-border-color: var(--logs-border); --el-table-header-bg-color: color-mix(in srgb, var(--logs-content) 72%, var(--logs-panel)); --el-table-row-hover-bg-color: color-mix(in srgb, var(--logs-primary) 4%, var(--logs-panel)); --el-table-text-color: var(--logs-text); --el-table-header-text-color: var(--logs-muted); min-width: 960px; }
.logs-table :deep(.el-table__inner-wrapper::before) { background-color: var(--logs-border); }
.logs-table-login { min-width: 820px; }
.logs-table :deep(.el-table__cell) { padding: 12px 9px; }
.logs-table :deep(.cell) { line-height: 1.45; }
.logs-table :deep(.el-tag) { display: inline-flex; align-items: center; gap: 4px; border-radius: 4px; font-weight: 600; }
.logs-table :deep(.el-tag svg) { width: 12px; height: 12px; }
.logs-table time { color: var(--logs-text); font-variant-numeric: tabular-nums; }
.logs-table code { color: var(--logs-muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; }
.event-name { font-weight: 600; }
.subtle-id { color: var(--logs-muted); font-size: 12px; }
.device-name { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; }
.device-name svg { width: 16px; height: 16px; color: var(--logs-primary); }
.logs-pagination { display: flex; justify-content: flex-end; padding: 14px 18px; border-top: 1px solid var(--logs-border); }

.logs-state { display: flex; min-height: 300px; align-items: center; justify-content: center; flex-direction: column; gap: 8px; padding: 36px 20px; color: var(--logs-muted); text-align: center; }
.logs-state > svg { width: 26px; height: 26px; margin-bottom: 3px; color: var(--logs-primary); }
.logs-state strong { color: var(--logs-text); font-size: 15px; }
.logs-state span { font-size: 13px; }
.logs-state-error > svg { color: var(--logs-danger); }
.logs-state-error :deep(.el-button) { margin-top: 8px; }
.logs-state-loading { display: block; min-height: 260px; }
.logs-state-loading :deep(.el-skeleton) { max-width: 100%; }
.logs-inline-error { display: flex; align-items: center; gap: 8px; max-width: 1440px; margin: 0 auto 12px; padding: 10px 14px; border: 1px solid color-mix(in srgb, var(--logs-danger) 36%, var(--logs-border)); border-radius: 6px; color: var(--logs-danger); background: color-mix(in srgb, var(--logs-danger) 9%, var(--logs-panel)); font-size: 13px; }
.logs-inline-error svg { width: 15px; height: 15px; flex: 0 0 auto; }
.text-button { margin-left: auto; padding: 0; border: 0; color: var(--logs-primary); background: transparent; cursor: pointer; font: inherit; font-weight: 600; }
.text-button:hover { text-decoration: underline; }

@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 860px) {
  .admin-logs { padding: 22px 18px 32px; }
  .logs-toolbar { align-items: stretch; }
  .filter-field, .filter-control, .filter-field-date .filter-control { width: 100%; }
  .toolbar-actions { width: 100%; margin-left: 0; }
  .toolbar-actions :deep(.el-button) { flex: 1; }
  .logs-title-row h1 { font-size: 23px; }
}

@media (prefers-reduced-motion: reduce) {
  .spinning { animation: none; }
  .icon-button { transition: none; }
}
</style>
