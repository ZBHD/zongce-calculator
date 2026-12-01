<script setup>
import { ref, onMounted, computed } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage, ElMessageBox } from 'element-plus'
import ExportJobsPanel from '../components/ExportJobsPanel.vue'
import { useExportJobs } from '../composables/useExportJobs'

const API = import.meta.env.VITE_API_URL || '/api'
const ax = createApiClient(API)
const token = () => localStorage.getItem('token')
// 佐证材料 ZIP 走异步任务：几个学期累计的附件可以到几百兆，同步下载必然超时
const exportJobs = useExportJobs(API, token)
const jobsPanel = ref(null)
const lastCreatedId = ref('')

const list = ref([])
const loading = ref(false)
const dialogVisible = ref(false)
const dialogMode = ref('add')
const form = ref({ id: null, name: '', start_date: '', end_date: '', submit_deadline: '' })
const saving = ref(false)

const activeSemester = computed(() => list.value.find(s => s.is_active))
const archivedCount = computed(() => list.value.filter(s => s.is_archived).length)
const normalCount = computed(() => list.value.filter(s => !s.is_active && !s.is_archived).length)
const expiredCount = computed(() => list.value.filter(s => !s.is_active && !s.is_archived && s.end_date && new Date(s.end_date) < new Date()).length)

function getStatus(row) {
  if (row.is_active) return 'active'
  if (row.is_archived) return 'archived'
  if (row.end_date && new Date(row.end_date) < new Date()) return 'expired'
  return 'normal'
}

async function fetchList() {
  loading.value = true
  try {
    const res = await ax.get('/semesters')
    list.value = res.data.data || res.data || []
  } catch { ElMessage.error('加载学期列表失败') }
  finally { loading.value = false }
}

onMounted(fetchList)

function formatDateOnly(val) {
  if (!val) return ''
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) return val
  const parsed = new Date(val)
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear()
    const m = String(parsed.getMonth() + 1).padStart(2, '0')
    const d = String(parsed.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  return String(val).slice(0, 10)
}

function openAdd() {
  form.value = { id: null, name: '', start_date: '', end_date: '', submit_deadline: '' }
  dialogMode.value = 'add'
  dialogVisible.value = true
}

function openEdit(row) {
  form.value = {
    id: row.id,
    name: row.name,
    start_date: formatDateOnly(row.start_date),
    end_date: formatDateOnly(row.end_date),
    submit_deadline: formatDateOnly(row.submit_deadline)
  }
  dialogMode.value = 'edit'
  dialogVisible.value = true
}

async function saveSemester() {
  if (!form.value.name) return ElMessage.warning('学期名称不能为空')
  saving.value = true
  try {
    if (dialogMode.value === 'add') {
      await ax.post('/semesters', form.value)
    } else {
      await ax.put(`/semesters/${form.value.id}`, form.value)
    }
    ElMessage.success(dialogMode.value === 'add' ? '新增成功' : '更新成功')
    dialogVisible.value = false
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '操作失败') }
  finally { saving.value = false }
}

async function deleteSemester(row) {
  await ElMessageBox.confirm(`确定删除「${row.name}」吗？此操作不可撤销。`, '删除确认', {
    confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning'
  })
  try {
    await ax.delete(`/semesters/${row.id}`)
    ElMessage.success('已删除')
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '删除失败') }
}

const downloadMenuRow = ref(null)

async function downloadFile(type, row) {
  downloadMenuRow.value = null
  // materials 是 ZIP，体量大、打包慢 —— 走异步任务，完成后在下方面板下载
  if (type === 'materials') {
    const job = await exportJobs.create({ kind: 'materials', semester_id: row.id })
    if (job) {
      lastCreatedId.value = job.id
      jobsPanel.value?.refresh()
      ElMessage.success(`「${row.name}」佐证材料已加入导出队列`)
    } else {
      ElMessage.error(exportJobs.error.value || '导出失败')
    }
    return
  }
  try {
    const res = await ax.get(`/export/${type}/${row.id}`, { responseType: 'blob' })
    const urlObj = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = urlObj
    const nameMap = { ranking: `综测排名_${row.name}.xlsx`, academic: `学习成绩排名_${row.name}.xlsx`, materials: `佐证材料_${row.name}.zip` }
    a.download = nameMap[type] || `${type}_${row.id}`
    a.click()
    URL.revokeObjectURL(urlObj)
  } catch (e) { ElMessage.error('下载失败：' + (e.response?.data?.message || e.message)) }
}

async function downloadAll(row) {
  ElMessage.info('正在下载两个排名表并提交佐证材料打包任务…')
  for (const type of ['ranking', 'academic']) {
    await downloadFile(type, row)
    await new Promise(r => setTimeout(r, 400))
  }
  // 佐证材料是大 ZIP，只能入队列；完成后在下方「导出任务」下载
  await downloadFile('materials', row)
}

async function activateSemester(row) {
  try {
    await ax.put(`/semesters/${row.id}`, {
      name: row.name,
      start_date: formatDateOnly(row.start_date) || null,
      end_date: formatDateOnly(row.end_date) || null,
      submit_deadline: formatDateOnly(row.submit_deadline) || null,
      is_active: 1
    })
    ElMessage.success(`「${row.name}」已激活`)
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '激活失败') }
}

async function archiveSemester(row) {
  await ElMessageBox.confirm(`确定归档「${row.name}」吗？归档后不可提交。`, '归档确认', {
    confirmButtonText: '归档', cancelButtonText: '取消', type: 'warning'
  })
  try {
    await ax.post(`/semesters/${row.id}/archive`)
    ElMessage.success('已归档')
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '归档失败') }
}
</script>

<template>
  <div class="sm-page">
    <!-- 页头 -->
    <div class="sm-head">
      <div class="sm-head-left">
        <div class="sm-title">学期管理</div>
        <div class="sm-subtitle">管理教学学期周期与填报时间窗口</div>
      </div>
      <button class="sm-btn-add" @click="openAdd">
        <span class="sm-btn-icon">＋</span>
        新增学期
      </button>
    </div>

    <!-- 统计概览 -->
    <div class="sm-stats">
      <div class="sm-stat-card stat-active">
        <div class="sm-stat-label">当前活跃</div>
        <div class="sm-stat-value">{{ activeSemester ? activeSemester.name : '—' }}</div>
        <div class="sm-stat-dot"></div>
      </div>
      <div class="sm-stat-card stat-total">
        <div class="sm-stat-label">学期总数</div>
        <div class="sm-stat-value">{{ list.length }}</div>
      </div>
      <div class="sm-stat-card stat-archived">
        <div class="sm-stat-label">已归档</div>
        <div class="sm-stat-value">{{ archivedCount }}</div>
      </div>
      <div class="sm-stat-card stat-normal">
        <div class="sm-stat-label">已过期</div>
        <div class="sm-stat-value">{{ expiredCount }}</div>
      </div>
    </div>

    <!-- 加载中 -->
    <div v-if="loading" class="sm-loading">
      <div class="sm-spinner"></div>
      <span>加载中…</span>
    </div>

    <!-- 学期卡片列表 -->
    <div v-else class="sm-list">
      <div v-if="list.length === 0" class="sm-empty">暂无学期数据，点击右上角新增</div>
      <div
        v-for="(row, i) in list"
        :key="row.id"
        class="sm-card"
        :class="'sm-card--' + getStatus(row)"
        :style="{ animationDelay: (0.05 + i * 0.07) + 's' }"
      >
        <!-- 左侧状态条 -->
        <div class="sm-card-bar"></div>

        <!-- 主体信息 -->
        <div class="sm-card-body">
          <div class="sm-card-top">
            <div class="sm-card-name">{{ row.name }}</div>
            <span class="sm-badge" :class="'badge-' + getStatus(row)">
              {{ getStatus(row) === 'active' ? '活跃中' : getStatus(row) === 'archived' ? '已归档' : getStatus(row) === 'expired' ? '已过期' : '待激活' }}
            </span>
          </div>
          <div class="sm-card-dates">
            <div class="sm-date-item">
              <span class="sm-date-icon">▷</span>
              <span class="sm-date-label">开始</span>
              <span class="sm-date-val">{{ formatDateOnly(row.start_date) || '—' }}</span>
            </div>
            <div class="sm-date-sep">·</div>
            <div class="sm-date-item">
              <span class="sm-date-icon">◁</span>
              <span class="sm-date-label">结束</span>
              <span class="sm-date-val">{{ formatDateOnly(row.end_date) || '—' }}</span>
            </div>
            <div class="sm-date-sep">·</div>
            <div class="sm-date-item">
              <span class="sm-date-icon">⊘</span>
              <span class="sm-date-label">截止</span>
              <span class="sm-date-val">{{ formatDateOnly(row.submit_deadline) || '—' }}</span>
            </div>
          </div>
        </div>

        <!-- 操作按钮 -->
        <div class="sm-card-actions">
          <template v-if="getStatus(row) === 'archived'">
            <button class="sm-act-btn act-download" @click="downloadAll(row)" title="下载">下载</button>
          </template>
          <template v-else>
            <button class="sm-act-btn" @click="openEdit(row)" title="编辑">编辑</button>
          </template>
          <button
            v-if="getStatus(row) === 'normal'"
            class="sm-act-btn act-activate"
            @click="activateSemester(row)"
            title="激活"
          >激活</button>
          <button
            v-if="getStatus(row) === 'active'"
            class="sm-act-btn act-archive"
            @click="archiveSemester(row)"
            title="归档"
          >归档</button>
          <button class="sm-act-btn act-delete" @click="deleteSemester(row)" title="删除">删除</button>
        </div>
      </div>
    </div>

    <!-- 新增/编辑弹窗 -->
    <div v-if="dialogVisible" class="sm-overlay" @click.self="dialogVisible = false">
      <div class="sm-modal">
        <div class="sm-modal-head">
          <span>{{ dialogMode === 'add' ? '新增学期' : '编辑学期' }}</span>
          <button class="sm-modal-close" @click="dialogVisible = false">✕</button>
        </div>
        <div class="sm-modal-body">
          <div class="sm-field">
            <label>学期名称 <span class="req">*</span></label>
            <input class="sm-input" v-model="form.name" placeholder="如：2024-2025 第一学期" />
          </div>
          <div class="sm-field">
            <label>开始日期</label>
            <input class="sm-input" type="date" v-model="form.start_date" />
          </div>
          <div class="sm-field">
            <label>结束日期</label>
            <input class="sm-input" type="date" v-model="form.end_date" />
          </div>
          <div class="sm-field">
            <label>提交截止日</label>
            <input class="sm-input" type="date" v-model="form.submit_deadline" />
          </div>
        </div>
        <div class="sm-modal-foot">
          <button class="sm-foot-cancel" @click="dialogVisible = false">取消</button>
          <button class="sm-foot-save" @click="saveSemester" :disabled="saving">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 导出任务：佐证材料 ZIP 是分钟级打包，完成后在这里下载 -->
    <ExportJobsPanel
      ref="jobsPanel"
      class="sm-jobs"
      :api-base="API"
      :token="token"
      :last-created-id="lastCreatedId"
    />
  </div>
</template>

<style scoped>
.sm-jobs { margin-top: 22px; }

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.sm-page {
  padding: 32px 36px;
  min-height: 100%;
  background: var(--bg, #FAFAF8);
  color: var(--text, #1A1A1A);
}

/* ── 页头 ── */
.sm-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 28px;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.sm-title {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.3px;
  color: var(--text, #1A1A1A);
}
.sm-subtitle {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-muted, #999);
  letter-spacing: 0.2px;
}
.sm-btn-add {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 9px 20px;
  background: var(--text, #1A1A1A);
  color: var(--bg, #FAFAF8);
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  letter-spacing: 0.3px;
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.sm-btn-add:hover { opacity: 0.82; transform: translateY(-1px); }
.sm-btn-icon { font-size: 16px; line-height: 1; }

/* ── 统计卡片 ── */
.sm-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
  margin-bottom: 28px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.06s both;
}
.sm-stat-card {
  position: relative;
  padding: 18px 20px;
  border: 1px solid var(--border, #E0DED8);
  background: var(--bg, #FAFAF8);
  overflow: hidden;
}
.sm-stat-label {
  font-size: 11px;
  color: var(--text-muted, #999);
  letter-spacing: 0.5px;
  margin-bottom: 8px;
}
.sm-stat-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stat-active .sm-stat-value { color: #2E7D32; }
.sm-stat-dot {
  position: absolute;
  top: 16px; right: 16px;
  width: 8px; height: 8px;
  border-radius: 50%;
  background: #2E7D32;
  animation: pulse 2s infinite;
}
@keyframes pulse {
  0%,100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.5; transform: scale(1.3); }
}

/* ── 加载 ── */
.sm-loading {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 60px 0;
  justify-content: center;
  color: var(--text-muted, #999);
  font-size: 13px;
}
.sm-spinner {
  width: 18px; height: 18px;
  border: 2px solid var(--border, #E0DED8);
  border-top-color: var(--text, #1A1A1A);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

/* ── 卡片列表 ── */
.sm-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sm-empty {
  padding: 60px 0;
  text-align: center;
  color: var(--text-muted, #999);
  font-size: 13px;
}
.sm-card {
  display: flex;
  align-items: stretch;
  border: 1px solid var(--border, #E0DED8);
  background: var(--bg, #FAFAF8);
  overflow: hidden;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
  transition: box-shadow 0.15s ease, transform 0.15s ease;
}
.sm-card:hover {
  box-shadow: 0 4px 16px rgba(0,0,0,0.07);
  transform: translateY(-1px);
}
.sm-card-bar {
  width: 4px;
  flex-shrink: 0;
  background: var(--border, #E0DED8);
}
.sm-card--active .sm-card-bar { background: #2E7D32; }
.sm-card--archived .sm-card-bar { background: #9E9E9E; }
.sm-card--expired .sm-card-bar { background: #E65100; }
.sm-card--normal .sm-card-bar { background: #1565C0; }

.sm-card-body {
  flex: 1;
  padding: 18px 20px;
}
.sm-card-top {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.sm-card-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
}
.sm-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 2px 8px;
  letter-spacing: 0.5px;
}
.badge-active  { background: #E8F5E9; color: #2E7D32; }
.badge-archived{ background: #F5F5F5; color: #757575; }
.badge-expired { background: #FFF3E0; color: #E65100; }
.badge-normal  { background: #E3F2FD; color: #1565C0; }

.sm-card-dates {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sm-date-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--text, #444);
}
.sm-date-icon { font-size: 10px; opacity: 0.75; }
.sm-date-label { opacity: 0.85; font-weight: 500; }
.sm-date-val { color: var(--text, #1A1A1A); font-weight: 600; }
.sm-date-sep { color: var(--border, #ccc); }

/* ── 操作按钮 ── */
.sm-card-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px 16px;
  justify-content: center;
  border-left: 1px solid var(--border, #E0DED8);
  background: var(--bg-subtle, #F5F4F0);
}
.sm-act-btn {
  padding: 5px 14px;
  font-size: 12px;
  font-weight: 500;
  border: 1px solid var(--border, #E0DED8);
  background: transparent;
  color: var(--text, #1A1A1A);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}
.sm-act-btn:hover { background: var(--text, #1A1A1A); color: var(--bg, #FAFAF8); }
.act-activate { border-color: #1565C0; color: #1565C0; }
.act-activate:hover { background: #1565C0; color: #fff; }
.act-archive { border-color: #757575; color: #757575; }
.act-archive:hover { background: #757575; color: #fff; }
.act-delete { border-color: #C62828; color: #C62828; }
.act-delete:hover { background: #C62828; color: #fff; }
.act-download { border-color: #2E7D52; color: #2E7D52; }
.act-download:hover { background: #2E7D52; color: #fff; }
.sm-download-wrap { position: relative; }
.sm-download-menu {
  position: absolute;
  right: 0; top: calc(100% + 4px);
  background: var(--bg, #FAFAF8);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0,0,0,0.12);
  z-index: 100;
  min-width: 120px;
  overflow: hidden;
}
.sm-download-menu button {
  display: block; width: 100%;
  padding: 9px 16px;
  text-align: left;
  font-size: 13px;
  background: none; border: none;
  color: var(--text, #1A1A1A);
  cursor: pointer;
  transition: background 0.1s;
}
.sm-download-menu button:hover { background: var(--bg-subtle, #F5F4F0); }

/* ── 弹窗 ── */
.sm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(4px);
  animation: pageFadeUp 0.2s cubic-bezier(0.22,1,0.36,1) both;
}
.sm-modal {
  background: var(--bg, #FAFAF8);
  width: 460px;
  border: 1px solid var(--border, #E0DED8);
  box-shadow: 0 20px 60px rgba(0,0,0,0.18);
  animation: pageFadeUp 0.28s cubic-bezier(0.22,1,0.36,1) 0.04s both;
}
.sm-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px 16px;
  border-bottom: 1px solid var(--border, #E0DED8);
  font-size: 15px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
}
.sm-modal-close {
  background: none;
  border: none;
  font-size: 14px;
  color: var(--text-muted, #999);
  cursor: pointer;
  padding: 2px 6px;
  transition: color 0.12s;
}
.sm-modal-close:hover { color: var(--text, #1A1A1A); }
.sm-modal-body {
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.sm-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sm-field label {
  font-size: 11px;
  color: var(--text-muted, #888);
  letter-spacing: 0.5px;
  font-weight: 500;
}
.req { color: #C62828; }
.sm-input {
  padding: 9px 12px;
  border: 1px solid var(--border, #E0DED8);
  background: var(--bg, #FAFAF8);
  color: var(--text, #1A1A1A);
  font-size: 13px;
  outline: none;
  transition: border-color 0.15s;
  width: 100%;
  box-sizing: border-box;
}
.sm-input:focus { border-color: var(--text, #1A1A1A); }
.sm-modal-foot {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  padding: 14px 24px 20px;
  border-top: 1px solid var(--border, #E0DED8);
}
.sm-foot-cancel {
  padding: 8px 20px;
  background: none;
  border: 1px solid var(--border, #E0DED8);
  color: var(--text-muted, #888);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.12s, color 0.12s;
}
.sm-foot-cancel:hover { border-color: var(--text, #1A1A1A); color: var(--text, #1A1A1A); }
.sm-foot-save {
  padding: 8px 24px;
  background: var(--text, #1A1A1A);
  color: var(--bg, #FAFAF8);
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
}
.sm-foot-save:disabled { opacity: 0.5; cursor: not-allowed; }
.sm-foot-save:not(:disabled):hover { opacity: 0.82; }

/* dark mode */
:root.dark .sm-page { --bg-subtle: #1e1e1c; }
:root.dark .badge-active  { background: rgba(46,125,50,0.25); color: #66bb6a; }
:root.dark .badge-archived { background: rgba(158,158,158,0.15); color: #9E9E9E; }
:root.dark .badge-expired  { background: rgba(230,81,0,0.2); color: #ff8a65; }
:root.dark .badge-normal   { background: rgba(21,101,192,0.2); color: #64b5f6; }
:root.dark .sm-stat-card   { background: var(--bg-sub, #1e1e1c); border-color: var(--border, #2a2a28); }
</style>
