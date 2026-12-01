<script setup>
import { ref, computed, onMounted } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage, ElMessageBox } from 'element-plus'
import ExportJobsPanel from './ExportJobsPanel.vue'
import { useExportJobs } from '../composables/useExportJobs'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const ax = createApiClient(API)

// 大包 ZIP 走异步任务（打包分钟级、下载百兆），小 xlsx 仍走同步接口
const exportJobs = useExportJobs(API, token)
const jobsPanel = ref(null)
const lastCreatedId = ref('')

/** 建一个导出任务并刷新面板；无活跃学期时拒绝。 */
async function startZipJob(kind, className) {
  if (!activeSemester.value) { ElMessage.warning('未找到活跃学期'); return }
  const job = await exportJobs.create({
    kind,
    semester_id: activeSemester.value.id,
    class_name: className || undefined,
  })
  if (job) {
    lastCreatedId.value = job.id
    jobsPanel.value?.refresh()
  } else if (exportJobs.error.value) {
    ElMessage.error(exportJobs.error.value)
  }
}

const activeSemester = ref(null)
const classList = ref([])
const workflowMap = ref({})
const loading = ref(false)
const errorMessage = ref('')
const acting = ref({})
const downloading = ref({})

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '班委已提交',
  counselor_confirmed: '辅导员已确认',
  college_submitted: '已提交校学工办',
  finalized: '已完成',
}

const stageOrder = ['student_filling', 'class_submitted', 'counselor_confirmed', 'college_submitted', 'finalized']

function stagePercent(stage) {
  const idx = stageOrder.indexOf(stage)
  return Math.round(((idx < 0 ? 0 : idx) / (stageOrder.length - 1)) * 100)
}

// 可审核的班级：辅导员已确认阶段
const auditableClasses = computed(() =>
  classList.value.filter(cls => {
    const wf = workflowMap.value[cls]
    return wf?.stage === 'counselor_confirmed'
  })
)

// 所有班级都已提交或已完成时，才能提交全院
const allSubmitted = computed(() =>
  classList.value.length > 0 &&
  classList.value.every(cls => {
    const stage = workflowMap.value[cls]?.stage
    return stage === 'college_submitted' || stage === 'finalized'
  })
)

async function fetchData() {
  loading.value = true
  errorMessage.value = ''
  try {
    const semRes = await ax.get('/semesters/active')
    activeSemester.value = semRes.data?.data || null
    if (!activeSemester.value?.id) {
      errorMessage.value = '暂无可用学期，请先启用学期后再进行审核'
      return
    }
    const [classRes, wfRes] = await Promise.all([
      ax.get('/users/classes'),
      ax.get(`/workflow/overview?semester_id=${activeSemester.value.id}`)
    ])
    classList.value = Array.isArray(classRes.data?.data) ? classRes.data.data : []
    const map = {}
    for (const row of (Array.isArray(wfRes.data?.data) ? wfRes.data.data : [])) {
      if (row.class_name && row.class_name.trim()) map[row.class_name] = row
    }
    workflowMap.value = map
  } catch (error) {
    errorMessage.value = error?.response?.data?.message || '加载审核数据失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

async function approve(className) {
  if (!activeSemester.value?.id) return
  acting.value = { ...acting.value, [`approve-${className}`]: true }
  try {
    await ax.post('/workflow/college-submit', { semester_id: activeSemester.value.id, class_name: className })
    ElMessage.success(`${className} 审核通过，已提交至校学工办`)
    await fetchData()
  } catch (e) {
    ElMessage.error(e?.response?.data?.message || '操作失败')
  } finally {
    acting.value = { ...acting.value, [`approve-${className}`]: false }
  }
}

async function reject(className) {
  if (!activeSemester.value?.id) return
  try {
    const { value: reason } = await ElMessageBox.prompt('请填写驳回原因', `驳回 ${className}`, {
      confirmButtonText: '确认驳回',
      cancelButtonText: '取消',
      inputPlaceholder: '驳回原因（必填）',
      inputValidator: v => v && v.trim() ? true : '请填写驳回原因',
    })
    acting.value = { ...acting.value, [`reject-${className}`]: true }
    await ax.post('/workflow/return', { semester_id: activeSemester.value.id, class_name: className, return_reason: reason })
    ElMessage.success(`${className} 已驳回，退回给辅导员`)
    await fetchData()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e?.response?.data?.message || '操作失败')
  } finally {
    acting.value = { ...acting.value, [`reject-${className}`]: false }
  }
}

async function downloadSingle(type, className) {
  if (!activeSemester.value?.id) { ElMessage.warning('未找到活跃学期'); return }

  // 两个 ZIP（材料包／佐证材料）是几十到上百兆，同步下载必然撞上前端 20 秒全局
  // 超时（真实故障：班委导出报 timeout of 20000ms exceeded）。改走异步任务，
  // 完成后在下方「导出任务」面板里下载。
  if (type === 'package' || type === 'materials') {
    await startZipJob(type === 'package' ? 'college-class-package' : 'materials', className)
    return
  }

  const key = `${type}-${className}`
  downloading.value = { ...downloading.value, [key]: true }
  try {
    const semId = activeSemester.value.id
    const url = type === 'ranking'
      ? `/export/ranking/${semId}?class_name=${encodeURIComponent(className)}`
      : `/export/academic/${semId}?class_name=${encodeURIComponent(className)}`
    const filename = `${className}_${type === 'ranking' ? '综测排名' : '学习成绩排名'}.xlsx`
    const res = await ax.get(url, { responseType: 'blob' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([res.data]))
    link.download = filename
    link.click()
    URL.revokeObjectURL(link.href)
  } catch {
    ElMessage.error('下载失败')
  } finally {
    downloading.value = { ...downloading.value, [key]: false }
  }
}

async function downloadCollegePackage() {
  if (!activeSemester.value?.id) { ElMessage.warning('未找到活跃学期'); return }
  // 全院包是本系统里最大的产物（本院所有班级的排名 + 学习成绩 + 全部佐证），
  // 必须异步。
  await startZipJob('college-package', '')
}

onMounted(fetchData)
</script>

<template>
  <div class="ca-page">
    <div class="ca-head">
      <div class="ca-eyebrow">COLLEGE ADMIN · AUDIT & PROGRESS</div>
      <h1 class="ca-title">本学院班级审核管理</h1>
      <div class="ca-semester" v-if="activeSemester">
        当前学期：<strong>{{ activeSemester.name }}</strong>
      </div>
      <div class="ca-semester ca-no-sem" v-else>暂无活跃学期</div>
    </div>

    <!-- 全院打包提交按钮 -->
    <div class="ca-package-bar" v-if="classList.length">
      <div class="ca-package-info">
        <span class="ca-package-label">全院材料打包</span>
        <span class="ca-package-hint">包含各班综测排名、学习成绩、佐证材料，按学院/年级/班级分层归档</span>
      </div>
      <button
        class="ca-package-btn"
        :disabled="exportJobs.creating.value || !activeSemester"
        @click="downloadCollegePackage"
      >
        <svg v-if="!exportJobs.creating.value" class="ca-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        {{ exportJobs.creating.value ? '提交中…' : '下载全院材料包' }}
      </button>
    </div>

    <!-- 导出任务面板：ZIP 打包是分钟级的，完成后在这里下载 -->
    <ExportJobsPanel
      ref="jobsPanel"
      class="ca-jobs"
      :api-base="API"
      :token="token"
      :last-created-id="lastCreatedId"
    />

    <div v-if="loading" class="ca-loading">加载中…</div>

    <div v-else-if="errorMessage" class="ca-error" role="alert">
      <div>{{ errorMessage }}</div>
      <button class="ca-btn ca-btn-approve" type="button" @click="fetchData">重试</button>
    </div>

    <div v-else-if="!classList.length" class="ca-empty">
      <div class="ca-empty-icon">◎</div>
      <div>本学院暂无班级数据</div>
    </div>

    <div v-else class="ca-list">
      <div
        v-for="(cls, i) in classList"
        :key="cls"
        class="ca-row"
        :style="{ animationDelay: (0.04 + i * 0.04) + 's' }"
      >
        <div class="ca-row-main">
          <div class="ca-row-left">
            <div class="ca-class-name">{{ cls }}</div>
            <div
              class="ca-stage"
              :class="'stage-' + (workflowMap[cls]?.stage || 'student_filling')"
            >{{ stageLabel[workflowMap[cls]?.stage] || '填报中' }}</div>
            <div class="ca-progress-text" v-if="workflowMap[cls]">
              {{ workflowMap[cls].submitted_students }}/{{ workflowMap[cls].total_students }} 人已填报
            </div>
          </div>

          <!-- 审核操作按钮（仅辅导员已确认阶段显示） -->
          <div class="ca-audit-actions" v-if="workflowMap[cls]?.stage === 'counselor_confirmed'">
            <button
              class="ca-btn ca-btn-approve"
              :disabled="acting[`approve-${cls}`]"
              @click="approve(cls)"
            >{{ acting[`approve-${cls}`] ? '处理中…' : '审核通过' }}</button>
            <button
              class="ca-btn ca-btn-reject"
              :disabled="acting[`reject-${cls}`]"
              @click="reject(cls)"
            >{{ acting[`reject-${cls}`] ? '处理中…' : '驳回' }}</button>
          </div>
        </div>

        <!-- 进度条（来自 WorkflowProgress） -->
        <div class="ca-bar-wrap" v-if="workflowMap[cls]">
          <div class="ca-bar-track">
            <div class="ca-bar-fill" :style="{ '--progress': stagePercent(workflowMap[cls]?.stage) + '%' }"></div>
          </div>
          <div class="ca-bar-steps">
            <span
              v-for="(s, si) in stageOrder"
              :key="s"
              class="ca-step"
              :class="{ active: stageOrder.indexOf(workflowMap[cls]?.stage || 'student_filling') >= si }"
            >{{ stageLabel[s] }}</span>
          </div>
        </div>

        <!-- 下载按钮 -->
        <div class="ca-row-actions">
          <button
            class="ca-btn ca-btn-pkg"
            :disabled="!activeSemester || exportJobs.creating.value"
            @click="downloadSingle('package', cls)"
          >
            <svg v-if="!exportJobs.creating.value" class="ca-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {{ exportJobs.creating.value ? '提交中…' : '一键下载' }}
          </button>
          <button
            class="ca-btn"
            :disabled="!activeSemester || downloading[`ranking-${cls}`]"
            @click="downloadSingle('ranking', cls)"
          >
            <svg v-if="!downloading[`ranking-${cls}`]" class="ca-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {{ downloading[`ranking-${cls}`] ? '…' : '综测排名' }}
          </button>
          <button
            class="ca-btn"
            :disabled="!activeSemester || downloading[`academic-${cls}`]"
            @click="downloadSingle('academic', cls)"
          >
            <svg v-if="!downloading[`academic-${cls}`]" class="ca-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {{ downloading[`academic-${cls}`] ? '…' : '学习成绩' }}
          </button>
          <button
            class="ca-btn ca-btn-zip"
            :disabled="!activeSemester || exportJobs.creating.value"
            @click="downloadSingle('materials', cls)"
          >
            <svg v-if="!exportJobs.creating.value" class="ca-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {{ exportJobs.creating.value ? '…' : '佐证材料' }}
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
.ca-page { padding: 32px; max-width: 960px; }
.ca-head { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; margin-bottom: 24px; }
.ca-eyebrow { font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase; color: var(--text-3); margin-bottom: 6px; }
.ca-title { font-size: 26px; font-weight: 700; color: var(--text-1); margin: 0 0 10px; }
.ca-semester { font-size: 13px; color: var(--text-3); }
.ca-semester strong { color: var(--text-1); }
.ca-no-sem { color: #ef4444; }

/* 导出任务面板：没有任务时不占视觉重量（内部自带「暂无导出任务」占位） */
.ca-jobs { margin-bottom: 20px; }

.ca-package-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--card-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 20px;
  margin-bottom: 20px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.05s both;
  gap: 16px;
  flex-wrap: wrap;
}
.ca-package-label { font-size: 14px; font-weight: 600; color: var(--text-1); }
.ca-package-hint { font-size: 12px; color: var(--text-3); margin-top: 2px; }
.ca-package-info { display: flex; flex-direction: column; }
.ca-package-btn {
  padding: 8px 20px;
  background: var(--accent, #C8392B);
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: opacity 0.15s;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  line-height: 1;
}
.ca-dl-icon {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  display: block;
}
.ca-package-btn:hover:not(:disabled) { opacity: 0.85; }
.ca-package-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.ca-loading, .ca-empty, .ca-error { color: var(--text-2); padding: 40px 0; text-align: center; font-size: 14px; }
.ca-error { color: #b42318; }
.ca-error .ca-btn { margin-top: 14px; }
.ca-empty-icon { font-size: 28px; margin-bottom: 10px; }

.ca-list { display: flex; flex-direction: column; gap: 10px; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.ca-row {
  background: var(--card-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 14px 18px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
  transition: box-shadow 0.15s;
}
.ca-row:hover { box-shadow: 0 2px 10px rgba(0,0,0,0.06); }

.ca-row-main { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; flex-wrap: wrap; gap: 10px; }
.ca-row-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; flex-wrap: wrap; }
.ca-class-name { font-size: 14px; font-weight: 700; color: var(--text-1); white-space: nowrap; }

.ca-stage { font-size: 11px; padding: 2px 8px; border-radius: 20px; background: var(--border); color: var(--text-3); white-space: nowrap; font-weight: 600; }
.stage-class_submitted { background: #FEF3C7; color: #92400E; }
.stage-counselor_confirmed { background: #DBEAFE; color: #1E40AF; }
.stage-college_submitted, .stage-finalized { background: #D1FAE5; color: #065F46; }

.ca-progress-text { font-size: 12px; color: var(--text-3); }

.ca-audit-actions { display: flex; gap: 8px; }

/* 进度条样式（来自 WorkflowProgress） */
.ca-bar-wrap { margin-bottom: 12px; }
.ca-bar-track { height: 4px; background: var(--border); border-radius: 2px; overflow: hidden; margin-bottom: 8px; }
.ca-bar-fill { width: 100%; height: 100%; background: var(--accent, #C8392B); border-radius: 2px; transform: scaleX(var(--progress, 0%)); transform-origin: left center; transition: transform 0.5s cubic-bezier(0.22,1,0.36,1); will-change: transform; }
.ca-bar-steps { display: flex; justify-content: space-between; }
.ca-step { font-size: 10px; color: var(--text-3); transition: color 0.2s; }
.ca-step.active { color: var(--text-1); font-weight: 600; }

/* 下载按钮 */
.ca-row-actions { display: flex; gap: 8px; flex-wrap: wrap; }

.ca-btn {
  font-size: 12px;
  padding: 5px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--card-bg);
  color: var(--text-1);
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  line-height: 1;
}
.ca-btn:hover:not(:disabled) { background: var(--accent, #C8392B); border-color: var(--accent, #C8392B); color: #fff; }
.ca-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.ca-btn-approve { background: var(--accent, #C8392B); border-color: var(--accent, #C8392B); color: #fff; font-weight: 600; }
.ca-btn-approve:hover:not(:disabled) { opacity: 0.85; }
.ca-btn-reject { border-color: #ef4444; color: #ef4444; }
.ca-btn-reject:hover:not(:disabled) { background: #ef4444; border-color: #ef4444; color: #fff; }
.ca-btn-pkg { border-color: #2A7D4F66; color: #2A7D4F; font-weight: 500; }
.ca-btn-pkg:hover:not(:disabled) { background: #2A7D4F; border-color: #2A7D4F; color: #fff; }
.ca-btn-zip { border-color: #059669; color: #059669; }
.ca-btn-zip:hover:not(:disabled) { background: #059669; border-color: #059669; color: #fff; }
</style>
