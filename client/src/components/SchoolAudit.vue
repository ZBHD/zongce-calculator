<script setup>
import { ref, onMounted } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage } from 'element-plus'
import ExportJobsPanel from './ExportJobsPanel.vue'
import { useExportJobs } from '../composables/useExportJobs'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const ax = createApiClient(API)

const colleges = ref([])
const activeSemester = ref(null)
const workflowMap = ref({}) // college_id -> { submitted, total }
const loading = ref(false)
const downloading = ref({})
// 大包 ZIP 走异步任务（校级要导全院，体量更大），小 xlsx 仍走同步接口
const exportJobs = useExportJobs(API, token)
const jobsPanel = ref(null)
const lastCreatedId = ref('')

async function startZipJob(kind, collegeId) {
  if (!activeSemester.value) { ElMessage.warning('未找到活跃学期'); return }
  const job = await exportJobs.create({
    kind, semester_id: activeSemester.value.id, college_id: collegeId || undefined,
  })
  if (job) { lastCreatedId.value = job.id; jobsPanel.value?.refresh() }
  else if (exportJobs.error.value) ElMessage.error(exportJobs.error.value)
}

async function fetchData() {
  loading.value = true
  try {
    const [semRes, colRes] = await Promise.all([
      ax.get('/semesters/active').catch(() => ({ data: {} })),
      ax.get('/colleges').catch(() => ({ data: { data: [] } })),
    ])
    activeSemester.value = semRes.data?.data || null
    colleges.value = colRes.data.data || []

    if (activeSemester.value?.id) {
      const wfRes = await ax.get(`/workflow/overview?semester_id=${activeSemester.value.id}`).catch(() => ({ data: { data: [] } }))
      const wfData = wfRes.data.data || []
      // workflow/overview already returns the authoritative college_id for each
      // class. Do not re-map by class_name through /users: that endpoint caps
      // pageSize at 100 and class names may be reused across colleges.
      const map = {}
      for (const col of colleges.value) {
        map[col.id] = { total: 0, submitted: 0 }
      }
      for (const wf of wfData) {
        const colId = wf.college_id
        if (!colId || !map[colId]) continue
        map[colId].total++
        if (['college_submitted', 'finalized'].includes(wf.stage)) map[colId].submitted++
      }
      workflowMap.value = map
    }
  } catch (e) {
    ElMessage.error('加载数据失败')
  } finally {
    loading.value = false
  }
}

async function download(type, college) {
  if (!activeSemester.value?.id) { ElMessage.warning('未找到活跃学期'); return }
  const key = `${type}-${college.id}`
  downloading.value = { ...downloading.value, [key]: true }
  try {
    let url, filename
    const semId = activeSemester.value.id
    if (type === 'ranking') {
      url = `${API}/export/ranking/${semId}`
      filename = `${college.name}_综测排名.xlsx`
    } else if (type === 'academic') {
      url = `${API}/export/academic/${semId}`
      filename = `${college.name}_学习成绩排名.xlsx`
    } else {
      // 全院材料包 / 全院佐证材料都是几十到上百兆，同步下载必然撞 20 秒超时
      await startZipJob(type === 'package' ? 'college-package' : 'materials', college.id)
      return
    }
    const res = await ax.get(url, { responseType: 'blob' })
    const blob = new Blob([res.data])
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = filename
    link.click()
    URL.revokeObjectURL(link.href)
  } catch {
    ElMessage.error('下载失败')
  } finally {
    downloading.value = { ...downloading.value, [key]: false }
  }
}

onMounted(fetchData)
</script>

<template>
  <div class="sa-page">
    <div class="sa-head">
      <div class="sa-eyebrow">SCHOOL ADMIN · AUDIT</div>
      <h1 class="sa-title">各学院提交材料</h1>
      <div class="sa-semester" v-if="activeSemester">
        当前学期：<strong>{{ activeSemester.name }}</strong>
      </div>
      <div class="sa-semester sa-no-sem" v-else>暂无活跃学期</div>
    </div>

    <!-- 导出任务面板：ZIP 是分钟级打包，完成后在这里下载 -->
    <ExportJobsPanel
      ref="jobsPanel"
      class="sa-jobs"
      :api-base="API"
      :token="token"
      :last-created-id="lastCreatedId"
    />

    <div v-if="loading" class="sa-loading">加载中…</div>

    <div v-else-if="!colleges.length" class="sa-empty">
      <div class="sa-empty-icon">◎</div>
      <div>暂无学院数据，请先在「学院管理」中添加学院</div>
    </div>

    <div v-else class="sa-grid">
      <div
        v-for="(col, i) in colleges"
        :key="col.id"
        class="sa-card"
        :style="{ animationDelay: (0.05 + i * 0.07) + 's' }"
      >
        <div class="sa-card-head">
          <div class="sa-college-name">{{ col.name }}</div>
          <div class="sa-badge" :class="workflowMap[col.id]?.total > 0 && workflowMap[col.id].submitted === workflowMap[col.id].total ? 'sa-badge-ok' : 'sa-badge-wait'">
            {{ workflowMap[col.id]?.total > 0 && workflowMap[col.id].submitted === workflowMap[col.id].total ? '已提交' : '待提交' }}
          </div>
        </div>

        <div class="sa-progress" v-if="activeSemester">
          <div class="sa-progress-text">
            <span>班级提交进度</span>
            <span>{{ workflowMap[col.id]?.submitted || 0 }} / {{ workflowMap[col.id]?.total || 0 }} 个班</span>
          </div>
          <div class="sa-progress-bar">
            <div
              class="sa-progress-fill"
              :style="{ '--progress': workflowMap[col.id]?.total ? Math.round(workflowMap[col.id].submitted / workflowMap[col.id].total * 100) + '%' : '0%' }"
            ></div>
          </div>
        </div>

        <div class="sa-divider"></div>

        <div class="sa-pkg-row">
          <button
            class="sa-pkg-btn sa-pkg-btn-primary"
            :disabled="!activeSemester || downloading[`package-${col.id}`]"
            @click="download('package', col)"
          >
            <svg v-if="!downloading[`package-${col.id}`]" class="sa-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <svg v-else class="sa-spin-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2" stroke-dasharray="31.4" stroke-dashoffset="10"/></svg>
            {{ downloading[`package-${col.id}`] ? '打包中，请稍候…' : '一键下载完整材料包' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* 导出任务面板 */
.sa-jobs { margin-bottom: 20px; }

.sa-page {
  padding: 32px;
  max-width: 960px;
}

.sa-head {
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
  margin-bottom: 36px;
}

.sa-eyebrow {
  font-size: 11px;
  letter-spacing: 2.5px;
  text-transform: uppercase;
  color: var(--text-3);
  margin-bottom: 8px;
}

.sa-title {
  font-size: 28px;
  font-weight: 700;
  color: var(--text-1);
  margin: 0 0 12px;
}

.sa-semester {
  font-size: 13px;
  color: var(--text-3);
}

.sa-semester strong {
  color: var(--text-1);
}

.sa-no-sem {
  color: #C8392B;
}

.sa-loading {
  color: var(--text-3);
  padding: 40px 0;
  text-align: center;
}

.sa-empty {
  text-align: center;
  padding: 60px 0;
  color: var(--text-3);
}

.sa-empty-icon {
  font-size: 32px;
  margin-bottom: 12px;
}

.sa-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 20px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both;
}

.sa-card {
  background: var(--card-bg);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 22px 24px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
  transition: box-shadow 0.15s ease, border-color 0.15s ease;
}

.sa-card:hover {
  box-shadow: 0 4px 16px rgba(0,0,0,0.08);
  border-color: var(--accent, #C8392B);
}

.sa-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.sa-college-name {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-1);
}

.sa-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
  font-weight: 500;
}

.sa-badge-ok {
  background: #D1FAE5;
  color: #065F46;
}

.sa-badge-wait {
  background: #FEF3C7;
  color: #92400E;
}

.sa-progress {
  margin-bottom: 14px;
}

.sa-progress-text {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-3);
  margin-bottom: 6px;
}

.sa-progress-bar {
  height: 4px;
  background: var(--border);
  border-radius: 2px;
  overflow: hidden;
}

.sa-progress-fill {
  height: 100%;
  background: #059669;
  border-radius: 2px;
   width: 100%;
   transform: scaleX(var(--progress, 0%));
   transform-origin: left center;
   transition: transform 0.4s ease;
   will-change: transform;
}

.sa-divider {
  height: 1px;
  background: var(--border);
  margin-bottom: 14px;
}

.sa-files {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sa-file-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sa-file-info {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-2);
}

.sa-file-icon {
  font-size: 15px;
}

.sa-file-ext {
  font-size: 11px;
  color: var(--text-3);
  background: var(--surface, #f5f5f5);
  padding: 1px 5px;
  border-radius: 3px;
  font-family: monospace;
}

.sa-pkg-row {
  margin-bottom: 12px;
}
.sa-pkg-btn {
  width: 100%;
  padding: 13px 20px;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.5px;
  background: var(--text-1, #111);
  color: var(--bg, #fff);
  border: 1.5px solid var(--text-1, #111);
  border-radius: 6px;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.1s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  line-height: 1;
}
.sa-pkg-btn:hover:not(:disabled) {
  opacity: 0.85;
  transform: translateY(-1px);
}
.sa-pkg-btn:active:not(:disabled) {
  transform: translateY(0);
}
.sa-pkg-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.sa-dl-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  display: block;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
}
.sa-spin-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  display: block;
  animation: spin 1s linear infinite;
}
</style>
