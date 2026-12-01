<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { useCounselorWorkflow } from '../useCounselorWorkflow.js'
import { formatAnnouncementTargetRole } from '../../utils/announcementScope'
import { logoutSession } from '../../services/apiClient'
import { readStoredUser } from '../../utils/safeUser'

const props = defineProps({ isDark: Boolean })
const emit = defineEmits(['toggle-theme'])
const router = useRouter()
const user = readStoredUser()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')

async function logout() {
  await logoutSession()
  router.push('/login')
}

const {
  classes,
  semId,
  semName,
  loading,
  fetchData,
  downloadRanking,
  downloadAcademic,
  downloadClassFiles,
} = useCounselorWorkflow()

const downloading = ref('')
const announcements = ref([])
const annDetail = ref(null)

async function handleDownload(type, className) {
  if (downloading.value) return
  downloading.value = type + className
  try {
    if (type === 'ranking') await downloadRanking(className)
    else if (type === 'academic') await downloadAcademic(className)
    else await downloadClassFiles(className)
  } catch (e) { alert(e.message || '下载失败') }
  downloading.value = ''
}

async function fetchAnnouncements() {
  try {
    const params = new URLSearchParams()
    if (user.role) params.set('role', user.role)
    if (user.class_name) params.set('class', user.class_name)
    if (user.college_id) params.set('college_id', user.college_id)
    if (user.id) params.set('user_id', user.id)
    const { data } = await axios.get(`${API}/announcements?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    announcements.value = (data.data || []).slice(0, 4)
  } catch {
    announcements.value = []
  }
}

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '待确认',
  counselor_confirmed: '已确认',
  college_submitted: '院已提交',
  finalized: '已完成',
}

const stageColor = {
  student_filling:    { color: 'var(--text-faint)', bg: 'var(--border)' },
  class_submitted:    { color: '#C8392B', bg: 'rgba(200,57,43,0.10)' },
  counselor_confirmed:{ color: '#2E7D52', bg: 'rgba(46,125,82,0.10)' },
  college_submitted:  { color: '#1A6EA8', bg: 'rgba(26,110,168,0.10)' },
  finalized:          { color: 'var(--text-faint)', bg: 'var(--border)' },
}

const now = new Date()
function greeting() {
  const h = now.getHours()
  if (h < 6)  return '夜深了'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

const totalPending = computed(() =>
  classes.value.filter(c => c.stage === 'class_submitted').length
)

const stageCounts = computed(() => {
  const counts = {}
  for (const cls of classes.value) {
    counts[cls.stage] = (counts[cls.stage] || 0) + 1
  }
  return counts
})

onMounted(async () => {
  await Promise.all([fetchData(), fetchAnnouncements()])
})
</script>

<template>
  <div class="cmh-root">
    <!-- 顶部问候 -->
    <header class="cmh-header">
      <div class="cmh-header-top">
        <h1 class="cmh-title">
          <span class="cmh-hi">{{ greeting() }}，</span>
          <span class="cmh-name">{{ user.name || '辅导员' }}</span>
        </h1>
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
      <div class="cmh-summary" v-if="classes.length">
        管辖 <strong>{{ classes.length }}</strong> 个班级
        <span v-if="totalPending" class="cmh-pending-badge">{{ totalPending }} 待确认</span>
      </div>
    </header>

    <div v-if="loading" class="cmh-loading">加载中…</div>

    <template v-else-if="classes.length">
      <div v-if="announcements.length" class="cmh-ann-list">
        <button
          v-for="ann in announcements"
          :key="ann.id"
          class="cmh-ann-card"
          :class="ann.priority === 'urgent' ? 'urgent' : ''"
          @click="annDetail = ann"
        >
          <div class="cmh-ann-top">
            <span class="cmh-ann-badge" :class="ann.priority === 'urgent' ? 'badge-urgent' : 'badge-normal'">
              {{ ann.priority === 'urgent' ? '紧急' : '普通' }}
            </span>
            <span class="cmh-ann-date">{{ ann.created_at?.slice(0, 10) }}</span>
          </div>
          <div class="cmh-ann-title">{{ ann.title }}</div>
          <div class="cmh-ann-meta">
            <span v-if="ann.creator_name">发布者：{{ ann.creator_name }}</span>
            <span v-if="ann.target_role && ann.target_role !== 'all'">{{ formatAnnouncementTargetRole(ann.target_role) }}</span>
            <span v-if="ann.target_class">{{ ann.target_class }}</span>
          </div>
        </button>
      </div>

      <!-- 进度统计条 -->
      <div class="cmh-stats">
        <div
          v-for="(count, stage) in stageCounts"
          :key="stage"
          class="cmh-stat-item"
          :style="{ color: stageColor[stage]?.color, background: stageColor[stage]?.bg }"
        >
          <div class="cmh-stat-count">{{ count }}</div>
          <div class="cmh-stat-label">{{ stageLabel[stage] || stage }}</div>
        </div>
      </div>

      <!-- 班级列表 -->
      <div class="cmh-list">
        <div
          v-for="cls in classes"
          :key="cls.class_name"
          class="cmh-card"
          :class="'stage-' + cls.stage"
        >
          <div class="cmh-card-top">
            <div class="cmh-class-name">{{ cls.class_name }}</div>
            <span
              class="cmh-stage-badge"
              :style="{ color: stageColor[cls.stage]?.color, background: stageColor[cls.stage]?.bg }"
            >
              {{ stageLabel[cls.stage] || cls.stage }}
            </span>
          </div>
          <div class="cmh-card-meta">
            <span>{{ cls.total_students }} 人</span>
            <span>·</span>
            <span>{{ cls.submitted_count }} 条申请</span>
          </div>
          <!-- 下载按钮 -->
          <div v-if="semId" class="cmh-downloads">
            <button
              class="cmh-dl-btn"
              :disabled="downloading === 'ranking' + cls.class_name"
              @click="handleDownload('ranking', cls.class_name)"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              综测排名
            </button>
            <button
              class="cmh-dl-btn"
              :disabled="downloading === 'academic' + cls.class_name"
              @click="handleDownload('academic', cls.class_name)"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              学习成绩
            </button>
            <button
              class="cmh-dl-btn cmh-dl-all"
              :disabled="downloading === 'materials' + cls.class_name"
              @click="handleDownload('materials', cls.class_name)"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              材料包
            </button>
          </div>
        </div>
      </div>
    </template>

    <transition name="sheet">
      <div v-if="annDetail" class="cmh-overlay" @click.self="annDetail = null">
        <div class="cmh-sheet">
          <div class="cmh-sheet-tag">公告</div>
          <div class="cmh-sheet-title">{{ annDetail.title }}</div>
          <div v-if="annDetail.creator_name" class="cmh-sheet-meta">发布者：{{ annDetail.creator_name }}</div>
          <div class="cmh-sheet-content">{{ annDetail.content }}</div>
          <div class="cmh-sheet-foot">
            <span v-if="annDetail.target_role && annDetail.target_role !== 'all'">面向：{{ formatAnnouncementTargetRole(annDetail.target_role) }}</span>
            <span v-if="annDetail.target_class">班级：{{ annDetail.target_class }}</span>
            <span>{{ annDetail.created_at?.slice(0,16)?.replace('T',' ') }}</span>
          </div>
          <button class="cmh-sheet-close" @click="annDetail = null">关闭</button>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');
.cmh-root {
  padding: 16px 14px 24px;
  max-width: 480px;
  margin: 0 auto;
}
.cmh-header {
  margin-bottom: 20px;
}
.cmh-header-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 4px;
}
.cmh-header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.cmh-icon-btn {
  width: 36px; height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border, #e0e0e0);
  background: var(--bg-hover, #f0f0f0);
  color: var(--text, #333);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.cmh-icon-btn:hover { background: var(--border, #e0e0e0); }
.cmh-title {
  font-family: 'Lora', serif;
  font-size: 26px;
  font-weight: 400;
  color: var(--text);
  margin: 0 0 6px;
}
.cmh-hi {
  color: var(--text-2, #555);
}
.cmh-name {
  color: var(--text-1, #111);
}
.cmh-summary {
  font-size: 13px;
  color: var(--text-3, #999);
  display: flex;
  align-items: center;
  gap: 8px;
}
.cmh-ann-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 18px;
}
.cmh-ann-card {
  border: 1px solid var(--border, #e5e5e5);
  background: var(--bg-card, #fff);
  border-radius: 12px;
  padding: 12px 14px;
  text-align: left;
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease;
}
.cmh-ann-card:active { transform: scale(0.99); }
.cmh-ann-card.urgent { border-color: rgba(200, 57, 43, 0.28); }
.cmh-ann-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.cmh-ann-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
}
.cmh-ann-badge.badge-urgent {
  background: rgba(200, 57, 43, 0.12);
  color: #C8392B;
}
.cmh-ann-badge.badge-normal {
  background: var(--bg-hover, #f5f5f5);
  color: var(--text-2, #666);
}
.cmh-ann-date {
  font-size: 11px;
  color: var(--text-faint, #bbb);
}
.cmh-ann-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1, #111);
  margin-bottom: 6px;
}
.cmh-ann-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--text-3, #999);
}
.cmh-pending-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
  background: rgba(200, 57, 43, 0.1);
  color: #C8392B;
  font-weight: 600;
}
.cmh-loading,
.cmh-empty {
  text-align: center;
  padding: 40px 0;
  color: var(--text-faint, #bbb);
  font-size: 14px;
}
.cmh-stats {
  display: flex;
  gap: 8px;
  margin-bottom: 18px;
  flex-wrap: wrap;
}
.cmh-stat-item {
  flex: 1;
  min-width: 70px;
  padding: 10px 8px;
  border-radius: 10px;
  text-align: center;
}
.cmh-stat-count {
  font-size: 22px;
  font-weight: 700;
  line-height: 1;
}
.cmh-stat-label {
  font-size: 11px;
  margin-top: 4px;
  opacity: 0.85;
}
.cmh-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cmh-card {
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 12px;
  padding: 14px;
}
.cmh-card.stage-class_submitted {
  border-color: rgba(200,57,43,0.45);
}
.cmh-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.cmh-class-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1, #111);
}
.cmh-stage-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
}
.cmh-card-meta {
  font-size: 12px;
  color: var(--text-3, #999);
  display: flex;
  gap: 6px;
}
.cmh-downloads {
  display: flex;
  gap: 6px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border, #e5e5e5);
}
.cmh-dl-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 7px 0;
  font-size: 11px;
  font-family: inherit;
  background: var(--bg-hover, #f5f5f5);
  color: var(--text-2, #666);
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, transform 0.1s;
}
.cmh-dl-btn:hover {
  background: var(--border, #e5e5e5);
  color: var(--text-1, #111);
  transform: translateY(-1px);
}
.cmh-dl-btn:active { transform: translateY(0); }
.cmh-dl-btn:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }
.cmh-dl-all {
  background: var(--text-1, #111);
  color: var(--bg, #fff);
  border-color: var(--text-1, #111);
  font-weight: 500;
}
.cmh-dl-all:hover {
  opacity: 0.85;
  color: var(--bg, #fff);
  transform: translateY(-1px);
}
.cmh-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 18, 24, 0.42);
  display: flex;
  align-items: flex-end;
  z-index: 50;
}
.cmh-sheet {
  width: 100%;
  background: var(--bg, #fff);
  border-radius: 20px 20px 0 0;
  padding: 22px 18px calc(18px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cmh-sheet-tag {
  font-size: 10px;
  letter-spacing: 3px;
  color: var(--text-faint, #bbb);
}
.cmh-sheet-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-1, #111);
  line-height: 1.45;
}
.cmh-sheet-meta {
  font-size: 12px;
  color: var(--text-3, #999);
}
.cmh-sheet-content {
  font-size: 14px;
  line-height: 1.8;
  color: var(--text-2, #666);
  white-space: pre-wrap;
}
.cmh-sheet-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 11px;
  color: var(--text-faint, #bbb);
}
.cmh-sheet-close {
  margin-top: 4px;
  border: 1px solid var(--border, #e5e5e5);
  background: var(--bg-hover, #f5f5f5);
  color: var(--text-2, #666);
  border-radius: 10px;
  padding: 12px 0;
  font-size: 14px;
  cursor: pointer;
}
.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .cmh-sheet { transition: transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .cmh-sheet { transition: transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .cmh-sheet, .sheet-leave-to .cmh-sheet { transform: translateY(100%); }
</style>
