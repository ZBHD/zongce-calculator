<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'

const props = defineProps({ isDark: Boolean })
const emit = defineEmits(['toggle-theme'])
const router = useRouter()

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')

function logout() {
  localStorage.removeItem('token')
  localStorage.removeItem('user')
  router.push('/login')
}

// ── 数据 ──────────────────────────────────────────────────
const loading = ref(false)
const wf = ref(null)
const stats = ref({ pending: 0, appealing: 0, approved: 0, rejected: 0, total: 0 })
const announcements = ref([])
const semId = ref(null)
const semName = ref('')

const stageLabel = {
  student_filling:    '填报中',
  class_submitted:    '已提交辅导员',
  counselor_confirmed:'辅导员已确认',
  college_submitted:  '院已提交',
  finalized:          '已完成',
}
const stageStep = {
  student_filling:    0,
  class_submitted:    1,
  counselor_confirmed:2,
  college_submitted:  3,
  finalized:          4,
}
const stageSteps = ['填报', '已提交', '已确认', '院提交', '完成']

const now = new Date()
function greeting() {
  const h = now.getHours()
  if (h < 6)  return '夜深了'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

async function fetchData() {
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` }
    }).catch(() => ({ data: {} }))
    semId.value = semRes.data?.data?.id
    semName.value = semRes.data?.data?.name || `学期${semId.value}`
    if (!semId.value || !user.class_name) return

    const params = new URLSearchParams()
    if (user.role) params.set('role', user.role)
    if (user.class_name) params.set('class', user.class_name)
    if (user.college_id) params.set('college_id', user.college_id)
    if (user.id) params.set('user_id', user.id)
    const [wfRes, appRes, annRes] = await Promise.all([
      axios.get(`${API}/workflow/status?semester_id=${semId.value}&class_name=${encodeURIComponent(user.class_name)}`, {
        headers: { Authorization: `Bearer ${token()}` }
      }),
      axios.get(`${API}/applications?semester_id=${semId.value}`, {
        headers: { Authorization: `Bearer ${token()}` }
      }),
      axios.get(`${API}/announcements?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token()}` }
      }).catch(() => ({ data: { data: [] } }))
    ])

    wf.value = wfRes.data.data
    const apps = appRes.data.data || []
    stats.value = {
      total:     apps.length,
      pending:   apps.filter(a => a.status === 'pending').length,
      appealing: apps.filter(a => a.status === 'appealing').length,
      approved:  apps.filter(a => a.status === 'approved').length,
      rejected:  apps.filter(a => a.status === 'rejected').length,
    }
    announcements.value = (annRes.data.data || []).slice(0, 3)
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  loading.value = false
}

onMounted(fetchData)

// ── 公告详情 sheet ────────────────────────────────────────
const annDetail = ref(null)

// ── 快捷操作卡片（带 auditTab 参数）────────────────────────
const quickActions = computed(() => [
  { label: '待审核', count: stats.value.pending,   color: '#C8392B', bg: 'rgba(200,57,43,0.08)',  auditTab: 'pending' },
  { label: '申诉中', count: stats.value.appealing, color: '#1A6EA8', bg: 'rgba(26,110,168,0.08)', auditTab: 'appealing' },
  { label: '已审核', count: stats.value.approved + stats.value.rejected, color: '#2E7D52', bg: 'rgba(46,125,82,0.08)', auditTab: 'reviewed' },
])

function goAudit(auditTab) {
  router.push({ path: '/m/committee/audit', query: { tab: auditTab } })
}

// ── 下载 ──────────────────────────────────────────────────
const downloading = ref('')
async function download(type) {
  if (!semId.value || downloading.value) return
  downloading.value = type
  try {
    const classParam = user.class_name ? `?class_name=${encodeURIComponent(user.class_name)}` : ''
    const urlMap = {
      ranking:   `/export/ranking/${semId.value}${classParam}`,
      academic:  `/export/academic/${semId.value}${classParam}`,
      materials: `/export/materials/${semId.value}${classParam}`,
    }
    const nameMap = {
      ranking:   `${user.class_name}${semName.value}综合测评成绩排名.xlsx`,
      academic:  `${user.class_name}${semName.value}学习成绩排名.xlsx`,
      materials: `${user.class_name}${semName.value}佐证材料.zip`,
    }
    const res = await axios.get(`${API}${urlMap[type]}`, {
      responseType: 'blob',
      headers: { Authorization: `Bearer ${token()}` }
    })
    // 检查是否返回了错误 JSON
    if (res.data.type === 'application/json') {
      const text = await res.data.text()
      const json = JSON.parse(text)
      throw new Error(json.message || '导出失败')
    }
    const url = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = url; a.download = nameMap[type]; a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    const msg = e.message || (e.response?.status === 403 ? '权限不足' : '导出失败')
    alert(msg)
    console.error('[Download]', e)
  }
  downloading.value = ''
}
</script>

<template>
  <div class="cmh-root">

    <!-- 顶栏 -->
    <header class="cmh-header">
      <div class="cmh-header-top">
        <div class="cmh-header-left">
          <h1 class="cmh-title">
            <span class="cmh-hi">{{ greeting() }}，</span>
            <span class="cmh-name">{{ user.name || '班委' }}</span>
          </h1>
          <div class="cmh-class-tag">{{ user.class_name }}</div>
        </div>
        <div class="cmh-header-actions">
          <button class="cmh-icon-btn" @click="emit('toggle-theme')" :title="isDark ? '切换亮色' : '切换暗色'">
            <svg v-if="isDark" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <circle cx="12" cy="12" r="5"/>
              <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
              <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
              <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
              <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
            </svg>
            <svg v-else width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
              <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>
            </svg>
          </button>
          <button class="cmh-icon-btn" @click="logout">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/>
              <polyline points="16 17 21 12 16 7"/>
              <line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </button>
        </div>
      </div>
    </header>

    <div class="cmh-divider"></div>

    <!-- 退回提示 -->
    <div class="cmh-return" v-if="wf?.returned_to === 'class' && wf?.return_reason">
      <div class="cmh-return-icon">!</div>
      <div>
        <div class="cmh-return-title">审核结果已退回</div>
        <div class="cmh-return-text">{{ wf.return_reason }}</div>
      </div>
    </div>

    <!-- 工作流阶段 -->
    <section class="cmh-section">
      <div class="cmh-section-label">工作流进度</div>
      <div class="cmh-stage-bar">
        <div class="cmh-stage-track"></div>
        <div
          v-for="(s, i) in stageSteps"
          :key="i"
          class="cmh-stage-step"
          :class="{ active: i <= (stageStep[wf?.stage] ?? 0), current: i === (stageStep[wf?.stage] ?? 0) }"
        >
          <div class="cmh-step-dot"></div>
          <div class="cmh-step-label">{{ s }}</div>
        </div>
      </div>
      <div class="cmh-stage-name">{{ stageLabel[wf?.stage] || '填报中' }}</div>
    </section>

    <!-- 快捷审核入口 -->
    <section class="cmh-section">
      <div class="cmh-section-label">本班申报</div>
      <div class="cmh-quick-grid">
        <button
          v-for="qa in quickActions"
          :key="qa.label"
          class="cmh-quick-card"
          :style="{ '--qa-color': qa.color, '--qa-bg': qa.bg }"
          @click="goAudit(qa.auditTab)"
        >
          <div class="cmh-quick-num">{{ qa.count }}</div>
          <div class="cmh-quick-label">{{ qa.label }}</div>
          <div class="cmh-quick-arrow">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
          </div>
        </button>
      </div>
    </section>

    <!-- 快捷功能入口 -->
    <section class="cmh-section">
      <div class="cmh-section-label">快捷入口</div>
      <div class="cmh-shortcut-list">
        <button class="cmh-shortcut-row" @click="router.push('/m/committee/progress')">
          <div class="cmh-sc-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
          </div>
          <span class="cmh-sc-label">我的申报记录</span>
          <svg class="cmh-sc-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
        <button class="cmh-shortcut-row" @click="router.push('/m/committee/simulate')">
          <div class="cmh-sc-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
            </svg>
          </div>
          <span class="cmh-sc-label">综测冲刺模拟</span>
          <svg class="cmh-sc-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
        </button>
      </div>
    </section>

    <!-- 导出下载 -->
    <section class="cmh-section">
      <div class="cmh-section-label">导出下载</div>
      <div class="cmh-dl-list">
        <button class="cmh-dl-row" :disabled="!!downloading" @click="download('ranking')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>{{ downloading === 'ranking' ? '下载中…' : '综测排名（Excel）' }}</span>
        </button>
        <button class="cmh-dl-row" :disabled="!!downloading" @click="download('academic')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>{{ downloading === 'academic' ? '下载中…' : '学习成绩排名（Excel）' }}</span>
        </button>
        <button class="cmh-dl-row" :disabled="!!downloading" @click="download('materials')">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>{{ downloading === 'materials' ? '下载中…' : '佐证材料压缩包（ZIP）' }}</span>
        </button>
      </div>
    </section>

    <!-- 公告 -->
    <section class="cmh-section" v-if="announcements.length">
      <div class="cmh-section-label">公告</div>
      <div class="cmh-ann-list">
        <div
          v-for="ann in announcements"
          :key="ann.id"
          class="cmh-ann-row"
          @click="annDetail = ann"
        >
          <div class="cmh-ann-dot" :class="ann.priority === 'urgent' ? 'urgent' : ''"></div>
          <div class="cmh-ann-body">
            <div class="cmh-ann-title">{{ ann.title }}</div>
            <div class="cmh-ann-time">{{ ann.created_at?.slice(0,10) }}<span v-if="ann.creator_name"> · {{ ann.creator_name }}</span></div>
          </div>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
        </div>
      </div>
    </section>

    <!-- 公告详情 Sheet -->
    <transition name="sheet">
      <div v-if="annDetail" class="cmh-overlay" @click.self="annDetail = null">
        <div class="cmh-sheet">
          <div class="cmh-sheet-tag">公告</div>
          <div class="cmh-sheet-title">{{ annDetail.title }}</div>
          <div class="cmh-sheet-content">{{ annDetail.content }}</div>
          <div v-if="annDetail.creator_name" class="cmh-sheet-meta">发布者：{{ annDetail.creator_name }}</div>
          <div class="cmh-sheet-time">{{ annDetail.created_at?.slice(0,16)?.replace('T',' ') }}</div>
          <button class="cmh-sheet-close" @click="annDetail = null">关闭</button>
        </div>
      </div>
    </transition>

  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');

@keyframes fadeUp {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: translateY(0); }
}

.cmh-root {
  min-height: 100%;
  background: var(--bg);
  padding-bottom: 32px;
}

/* ── 顶栏 ── */
.cmh-header {
  padding: 24px 20px 16px;
  animation: fadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both;
}
.cmh-header-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}
.cmh-header-actions {
  display: flex;
  gap: 4px;
  margin-top: 2px;
}
.cmh-icon-btn {
  width: 34px; height: 34px;
  border: none; background: none;
  cursor: pointer;
  color: var(--text-faint);
  display: flex; align-items: center; justify-content: center;
  border-radius: 8px;
  transition: color 0.15s, background 0.15s;
}
.cmh-icon-btn:active { background: var(--border); color: var(--text); }

.cmh-title {
  font-family: 'Lora', serif;
  font-size: 26px;
  font-weight: 400;
  line-height: 1.25;
  margin: 0 0 10px;
  color: var(--text);
}
.cmh-hi   { font-style: italic; color: var(--text-muted); }
.cmh-name { color: var(--text); }
.cmh-class-tag {
  display: inline-block;
  font-size: 11px;
  padding: 3px 10px;
  border: 1px solid var(--border);
  border-radius: 20px;
  color: var(--text-faint);
  letter-spacing: 0.5px;
}

.cmh-divider {
  height: 1px;
  background: var(--border);
  margin: 0 20px;
  animation: fadeUp 0.32s cubic-bezier(0.22,1,0.36,1) 0.04s both;
}

/* ── 退回提示 ── */
.cmh-return {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 16px 20px 0;
  padding: 12px 14px;
  background: rgba(200,57,43,0.08);
  border-left: 3px solid #C8392B;
  border-radius: 0 8px 8px 0;
  animation: fadeUp 0.35s cubic-bezier(0.22,1,0.36,1) 0.05s both;
}
.cmh-return-icon {
  width: 18px; height: 18px;
  border-radius: 50%;
  background: #C8392B;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  display: flex; align-items: center; justify-content: center;
  flex-shrink: 0;
  margin-top: 1px;
}
.cmh-return-title { font-size: 12px; font-weight: 600; color: #C8392B; margin-bottom: 2px; }
.cmh-return-text  { font-size: 12px; color: #C8392B; line-height: 1.5; }

/* ── 通用 section ── */
.cmh-section {
  padding: 22px 20px 0;
  animation: fadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.08s both;
}
.cmh-section-label {
  font-size: 9px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-faint);
  margin-bottom: 14px;
}

/* ── 工作流进度条 ── */
.cmh-stage-bar {
  display: flex;
  align-items: flex-start;
  position: relative;
  margin-bottom: 10px;
}
.cmh-stage-track {
  position: absolute;
  top: 7px; left: 7px; right: 7px;
  height: 1px;
  background: var(--border);
  z-index: 0;
}
.cmh-stage-step {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  position: relative;
  z-index: 1;
}
.cmh-step-dot {
  width: 14px; height: 14px;
  border-radius: 50%;
  border: 1.5px solid var(--border);
  background: var(--bg);
  transition: all 0.2s;
}
.cmh-stage-step.active .cmh-step-dot { border-color: var(--text); background: var(--text); }
.cmh-stage-step.current .cmh-step-dot { box-shadow: 0 0 0 3px rgba(0,0,0,0.12); }
.cmh-step-label {
  font-size: 9px;
  color: var(--text-faint);
  text-align: center;
  white-space: nowrap;
}
.cmh-stage-step.active  .cmh-step-label { color: var(--text-muted); }
.cmh-stage-step.current .cmh-step-label { color: var(--text); font-weight: 600; }
.cmh-stage-name {
  font-size: 12px;
  color: var(--text-faint);
  text-align: center;
}

/* ── 快捷卡片 ── */
.cmh-quick-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.cmh-quick-card {
  background: var(--qa-bg);
  border: 1px solid transparent;
  border-radius: 12px;
  padding: 16px 14px 12px;
  text-align: left;
  cursor: pointer;
  position: relative;
  transition: opacity 0.15s;
}
.cmh-quick-card:active { opacity: 0.7; }
.cmh-quick-num {
  font-family: 'DM Serif Display', serif;
  font-size: 36px;
  line-height: 1;
  color: var(--qa-color);
  margin-bottom: 4px;
}
.cmh-quick-label {
  font-size: 11px;
  color: var(--text-faint);
  letter-spacing: 0.3px;
}
.cmh-quick-arrow {
  position: absolute;
  top: 12px; right: 12px;
  color: var(--qa-color);
  opacity: 0.5;
}

/* ── 公告列表 ── */
.cmh-ann-list { display: flex; flex-direction: column; }
.cmh-ann-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  color: var(--text-faint);
}
.cmh-ann-row:last-child { border-bottom: none; }
.cmh-ann-row:active { opacity: 0.6; }
.cmh-ann-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: var(--text-faint);
  flex-shrink: 0;
}
.cmh-ann-dot.urgent { background: #C8392B; }
.cmh-ann-body { flex: 1; min-width: 0; }
.cmh-ann-title {
  font-size: 13px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-bottom: 2px;
}
.cmh-ann-time { font-size: 11px; color: var(--text-faint); }

/* ── 提交辅导员按钮 ── */
.cmh-submit-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 15px;
  background: var(--text);
  color: var(--bg);
  border: none;
  border-radius: 12px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  letter-spacing: 0.3px;
  transition: opacity 0.15s;
}
.cmh-submit-btn:active { opacity: 0.8; }
.cmh-submit-btn.disabled {
  background: var(--border);
  color: var(--text-faint);
  cursor: default;
}

/* ── 快捷入口 ── */
.cmh-shortcut-list { display: flex; flex-direction: column; }
.cmh-shortcut-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 0;
  border-bottom: 1px solid var(--border);
  background: none;
  border-left: none;
  border-right: none;
  border-top: none;
  cursor: pointer;
  width: 100%;
  text-align: left;
  transition: opacity 0.15s;
}
.cmh-shortcut-row:last-child { border-bottom: none; }
.cmh-shortcut-row:active { opacity: 0.6; }
.cmh-sc-icon {
  width: 30px; height: 30px;
  border-radius: 8px;
  background: var(--border);
  display: flex; align-items: center; justify-content: center;
  color: var(--text-muted);
  flex-shrink: 0;
}
.cmh-sc-label { font-size: 14px; color: var(--text); flex: 1; }
.cmh-sc-arrow { color: var(--text-faint); flex-shrink: 0; }

/* ── 下载区 ── */
.cmh-dl-list { display: flex; flex-direction: column; }
.cmh-dl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 0;
  border-bottom: 1px solid var(--border);
  background: none;
  border-left: none; border-right: none; border-top: none;
  cursor: pointer;
  width: 100%;
  text-align: left;
  font-size: 14px;
  color: var(--text);
  transition: opacity 0.15s;
  font-family: inherit;
}
.cmh-dl-row:last-child { border-bottom: none; }
.cmh-dl-row:active { opacity: 0.6; }
.cmh-dl-row:disabled { color: var(--text-faint); cursor: not-allowed; }
.cmh-dl-row svg { color: var(--text-faint); flex-shrink: 0; }

/* ── 提交辅导员按钮（保留 CSS 但不再使用） ── */
.cmh-submit-btn { display: none; }

.cmh-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 100;
  display: flex;
  align-items: flex-end;
}
.cmh-sheet {
  width: 100%;
  background: var(--bg);
  border-radius: 18px 18px 0 0;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 75vh;
  overflow-y: auto;
}
.cmh-sheet-tag {
  font-size: 10px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-faint);
}
.cmh-sheet-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.4;
}
.cmh-sheet-content {
  font-size: 14px;
  color: var(--text-muted);
  line-height: 1.8;
  white-space: pre-wrap;
}
.cmh-sheet-time { font-size: 11px; color: var(--text-faint); }
.cmh-sheet-close {
  width: 100%;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  font-size: 14px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
  margin-top: 4px;
}
.cmh-sheet-close:active { background: var(--border); }

.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .cmh-sheet { transition: transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .cmh-sheet { transition: transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .cmh-sheet, .sheet-leave-to .cmh-sheet { transform: translateY(100%); }
</style>
