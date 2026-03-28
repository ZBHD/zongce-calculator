<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const ax = axios.create({ baseURL: API })
ax.interceptors.request.use(cfg => {
  cfg.headers.Authorization = `Bearer ${token()}`
  return cfg
})

const colleges = ref([])
const activeSemester = ref(null)
const workflowMap = ref({}) // college_name -> { submitted_classes, total_classes }
const loading = ref(false)
const downloading = ref({})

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
      // Group by college via users — use workflow stage to determine submission status
      // college_submitted or finalized means the college has submitted to school
      const map = {}
      for (const col of colleges.value) {
        map[col.id] = { total: 0, submitted: 0 }
      }
      // Get users to map class_name -> college_id
      const usersRes = await ax.get('/users?pageSize=9999').catch(() => ({ data: { data: [] } }))
      const classCollegeMap = {}
      for (const u of (usersRes.data.data || [])) {
        if (u.class_name && u.college_id) classCollegeMap[u.class_name] = u.college_id
      }
      for (const wf of wfData) {
        const colId = classCollegeMap[wf.class_name]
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
    } else if (type === 'package') {
      url = `${API}/export/college-package/${semId}?college_id=${college.id}`
      filename = `${college.name}_综测材料包.zip`
    } else {
      url = `${API}/export/materials/${semId}`
      filename = `${college.name}_佐证材料.zip`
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
          <div class="sa-badge" :class="workflowMap[col.id]?.submitted > 0 ? 'sa-badge-ok' : 'sa-badge-wait'">
            {{ workflowMap[col.id]?.submitted > 0 ? '已提交' : '待提交' }}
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
              :style="{ width: workflowMap[col.id]?.total ? Math.round(workflowMap[col.id].submitted / workflowMap[col.id].total * 100) + '%' : '0%' }"
            ></div>
          </div>
        </div>

        <div class="sa-divider"></div>

        <div class="sa-pkg-row">
          <button
            class="sa-pkg-btn"
            :disabled="!activeSemester || downloading[`package-${col.id}`]"
            @click="download('package', col)"
          >
            <svg v-if="!downloading[`package-${col.id}`]" class="sa-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            {{ downloading[`package-${col.id}`] ? '打包中…' : '一键下载材料包' }}
          </button>
        </div>

        <div class="sa-files">
          <div class="sa-file-row">
            <div class="sa-file-info">
              <span class="sa-file-icon">📊</span>
              <span class="sa-file-label">综测排名</span>
              <span class="sa-file-ext">.xlsx</span>
            </div>
            <button
              class="sa-dl-btn"
              :disabled="!activeSemester || downloading[`ranking-${col.id}`]"
              @click="download('ranking', col)"
            >
              <svg v-if="!downloading[`ranking-${col.id}`]" class="sa-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              {{ downloading[`ranking-${col.id}`] ? '下载中…' : '下载' }}
            </button>
          </div>

          <div class="sa-file-row">
            <div class="sa-file-info">
              <span class="sa-file-icon">📋</span>
              <span class="sa-file-label">学习成绩排名</span>
              <span class="sa-file-ext">.xlsx</span>
            </div>
            <button
              class="sa-dl-btn"
              :disabled="!activeSemester || downloading[`academic-${col.id}`]"
              @click="download('academic', col)"
            >
              <svg v-if="!downloading[`academic-${col.id}`]" class="sa-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              {{ downloading[`academic-${col.id}`] ? '下载中…' : '下载' }}
            </button>
          </div>

          <div class="sa-file-row">
            <div class="sa-file-info">
              <span class="sa-file-icon">📁</span>
              <span class="sa-file-label">佐证材料</span>
              <span class="sa-file-ext">.zip</span>
            </div>
            <button
              class="sa-dl-btn"
              :disabled="!activeSemester || downloading[`materials-${col.id}`]"
              @click="download('materials', col)"
            >
              <svg v-if="!downloading[`materials-${col.id}`]" class="sa-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
              {{ downloading[`materials-${col.id}`] ? '下载中…' : '下载' }}
            </button>
          </div>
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
  transition: width 0.4s ease;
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
  padding: 7px 0;
  font-size: 12px;
  letter-spacing: 0.8px;
  background: transparent;
  color: var(--text-muted, #666);
  border: 1px solid var(--border);
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  line-height: 1;
}
.sa-pkg-btn:hover:not(:disabled) {
  background: var(--bg-sub, #f5f5f5);
  color: var(--text-1);
  border-color: var(--text-muted, #888);
}
.sa-pkg-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.sa-dl-btn {
  font-size: 12px;
  padding: 4px 12px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--card-bg);
  color: var(--text-1);
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  line-height: 1;
}
.sa-dl-icon {
  width: 11px;
  height: 11px;
  flex-shrink: 0;
  display: block;
}

.sa-dl-btn:hover:not(:disabled) {
  background: var(--accent, #C8392B);
  border-color: var(--accent, #C8392B);
  color: #fff;
}

.sa-dl-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
