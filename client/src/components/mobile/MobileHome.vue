<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { logoutSession } from '../../services/apiClient'
import { readStoredUser } from '../../utils/safeUser'

const props = defineProps({ isDark: Boolean })
const emit = defineEmits(['toggle-theme'])
const router = useRouter()

async function logout() {
  await logoutSession()
  router.push('/login')
}

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()

const score = ref(null)
const detail = ref(null)
const loading = ref(false)
const announcements = ref([])
const annDetail = ref(null)

const MOTTOS = [
  '每一分努力都值得被看见。',
  '积跬步，至千里。',
  '今日的坚持，是明日综测的底气。',
  '你比想象中更接近目标。',
  '持续进步，就是最好的答案。',
]
const motto = ref(MOTTOS[Math.floor(Math.random() * MOTTOS.length)])

async function loadScore() {
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` },
    }).catch(() => ({ data: { data: { id: 1 } } }))
    const semId = semRes.data?.data?.id || 1
    const { data } = await axios.get(`${API}/calculate/from-db/${user.id}/${semId}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    if (data.success) {
      score.value = data.data?.total ?? null
      detail.value = data.data
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  loading.value = false
}

async function loadAnnouncements() {
  try {
    const params = new URLSearchParams()
    if (user.role) params.set('role', user.role)
    if (user.class_name) params.set('class', user.class_name)
    if (user.college_id) params.set('college_id', user.college_id)
    if (user.id) params.set('user_id', user.id)
    const { data } = await axios.get(`${API}/announcements?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    if (data.success) announcements.value = (data.data || []).slice(0, 3)
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

onMounted(() => {
  loadScore()
  loadAnnouncements()
})

function fmtScore(v) {
  if (v == null) return '--'
  return Number(v).toFixed(1)
}

function scorePercent(v, max) {
  if (v == null) return 0
  return Math.min(100, Math.max(0, Math.round((v / max) * 100)))
}
</script>

<template>
  <div class="mh-wrap">
    <!-- 顶部栏 -->
    <header class="mh-header">
      <div class="mh-greeting">
        <span class="mh-hello">你好，</span>
        <span class="mh-name">{{ user.name || user.student_id }}</span>
      </div>
      <div class="mh-header-actions">
        <button class="mh-theme-btn" type="button" :aria-label="isDark ? '切换浅色模式' : '切换深色模式'" @click="emit('toggle-theme')">
          <svg v-if="!isDark" width="20" height="20" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="4" stroke="currentColor" stroke-width="1.8"/>
            <path d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
          </svg>
        </button>
        <button class="mh-logout-btn" type="button" @click="logout" title="退出登录" aria-label="退出登录">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
    </header>

    <!-- 公告横幅（可点击展开详情） -->
    <div v-if="announcements.length" class="mh-ann" @click="annDetail = announcements[0]">
      <span class="mh-ann-dot"></span>
      <div class="mh-ann-copy">
        <span class="mh-ann-text">{{ announcements[0].title }}</span>
        <span v-if="announcements[0].creator_name" class="mh-ann-meta">发布者：{{ announcements[0].creator_name }}</span>
      </div>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="opacity:0.5;flex-shrink:0">
        <path d="M9 18l6-6-6-6"/>
      </svg>
    </div>

    <!-- 总分大卡 -->
    <div class="mh-score-card">
      <div class="mh-score-label">综测总分</div>
      <div class="mh-score-value" :class="{ loading: loading }">
        {{ loading ? '…' : fmtScore(score) }}
      </div>
      <div class="mh-score-sub">满分 100 分</div>
      <div class="mh-progress-track">
        <div class="mh-progress-fill" :style="{ '--progress': scorePercent(score, 100) }"></div>
      </div>
    </div>

    <!-- 三项分类 -->
    <div class="mh-cats">
      <div class="mh-cat-card">
        <div class="mh-cat-name">学习成绩</div>
        <div class="mh-cat-score">{{ fmtScore(detail?.academic) }}</div>
        <div class="mh-cat-max">/ 60</div>
        <div class="mh-cat-bar">
          <div class="mh-cat-fill c-academic" :style="{ '--progress': scorePercent(detail?.academic, 60) }"></div>
        </div>
      </div>
      <div class="mh-cat-card">
        <div class="mh-cat-name">思想道德</div>
        <div class="mh-cat-score">{{ fmtScore(detail?.moral) }}</div>
        <div class="mh-cat-max">/ 25</div>
        <div class="mh-cat-bar">
          <div class="mh-cat-fill c-moral" :style="{ '--progress': scorePercent(detail?.moral, 25) }"></div>
        </div>
      </div>
      <div class="mh-cat-card">
        <div class="mh-cat-name">体美劳育</div>
        <div class="mh-cat-score">{{ fmtScore(detail?.physical) }}</div>
        <div class="mh-cat-max">/ 15</div>
        <div class="mh-cat-bar">
          <div class="mh-cat-fill c-physical" :style="{ '--progress': scorePercent(detail?.physical, 15) }"></div>
        </div>
      </div>
    </div>

    <!-- 励志语 -->
    <div class="mh-motto">{{ motto }}</div>

    <!-- 公告详情 Sheet -->
    <transition name="sheet">
      <div v-if="annDetail" class="mh-overlay" @click.self="annDetail = null">
        <div class="mh-sheet">
          <div class="mh-sheet-tag">公告</div>
          <div class="mh-sheet-title">{{ annDetail.title }}</div>
          <div v-if="annDetail.creator_name" class="mh-sheet-meta">发布者：{{ annDetail.creator_name }}</div>
          <div class="mh-sheet-content">{{ annDetail.content }}</div>
          <div class="mh-sheet-time">{{ annDetail.created_at?.slice(0,16)?.replace('T',' ') }}</div>
          <button class="mh-sheet-close" @click="annDetail = null">关闭</button>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.mh-wrap {
  padding: 20px 20px 24px;
  min-height: 100%;
  box-sizing: border-box;
  background: var(--m-bg);
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

.mh-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.mh-greeting { display: flex; align-items: baseline; gap: 2px; }
.mh-hello { font-size: 15px; color: var(--m-text-muted); }
.mh-name { font-size: 20px; font-weight: 700; color: var(--m-text); letter-spacing: -0.3px; }

.mh-header-actions { display: flex; gap: 8px; }

.mh-theme-btn {
  width: 36px; height: 36px;
  border-radius: 50%;
  background: var(--m-card);
  border: none;
  display: flex; align-items: center; justify-content: center;
  color: var(--m-text-muted);
  cursor: pointer;
  transition: transform 0.15s ease;
}
.mh-theme-btn:active { transform: scale(0.88); }

.mh-logout-btn {
  width: 36px; height: 36px;
  border-radius: 50%;
  background: var(--m-card);
  border: none;
  display: flex; align-items: center; justify-content: center;
  color: var(--m-text-faint);
  cursor: pointer;
  transition: transform 0.15s ease;
}
.mh-logout-btn:active { transform: scale(0.88); }

/* 公告横幅 */
.mh-ann {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--m-card);
  border-radius: 10px;
  padding: 10px 14px;
  margin-bottom: 16px;
  cursor: pointer;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.04s both;
}
.mh-ann:active { opacity: 0.7; }
.mh-ann-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: var(--m-accent);
  flex-shrink: 0;
}
.mh-ann-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mh-ann-text {
  font-size: 13px;
  color: var(--m-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mh-ann-meta {
  font-size: 11px;
  color: var(--m-text-faint);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 总分大卡 */
.mh-score-card {
  background: linear-gradient(135deg, #C8392B 0%, #9B2335 100%);
  border-radius: 20px;
  padding: 28px 24px 20px;
  margin-bottom: 16px;
  color: #fff;
  position: relative;
  overflow: hidden;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.06s both;
}
.mh-score-card::before {
  content: '';
  position: absolute;
  top: -40px; right: -40px;
  width: 160px; height: 160px;
  border-radius: 50%;
  background: rgba(255,255,255,0.06);
}
.mh-score-label {
  font-size: 11px;
  letter-spacing: 2px;
  text-transform: uppercase;
  opacity: 0.75;
  margin-bottom: 8px;
}
.mh-score-value {
  font-size: 72px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -2px;
  margin-bottom: 4px;
  transition: opacity 0.2s;
}
.mh-score-value.loading { opacity: 0.4; }
.mh-score-sub {
  font-size: 12px;
  opacity: 0.6;
  margin-bottom: 16px;
}
.mh-progress-track {
  height: 4px;
  border-radius: 2px;
  background: rgba(255,255,255,0.2);
  overflow: hidden;
}
.mh-progress-fill {
  width: 100%; height: 100%; border-radius: 2px;
  background: rgba(255,255,255,0.85);
  transform: scaleX(calc(var(--progress, 0) * 0.01));
  transform-origin: left center;
  transition: transform 0.8s cubic-bezier(0.22,1,0.36,1);
}

/* 三项分类 */
.mh-cats {
  display: grid; grid-template-columns: repeat(3, 1fr);
  gap: 12px; margin-bottom: 20px;
}
.mh-cat-card {
  background: var(--m-card);
  border-radius: 14px;
  padding: 16px 12px 12px;
  display: flex; flex-direction: column; align-items: center;
  position: relative; overflow: hidden;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
}
.mh-cat-card:nth-child(1) { animation-delay: 0.12s; }
.mh-cat-card:nth-child(2) { animation-delay: 0.18s; }
.mh-cat-card:nth-child(3) { animation-delay: 0.24s; }
.mh-cat-name { font-size: 11px; color: var(--m-text-muted); margin-bottom: 6px; font-weight: 500; }
.mh-cat-score { font-size: 26px; font-weight: 700; color: var(--m-text); letter-spacing: -0.5px; line-height: 1; }
.mh-cat-max { font-size: 11px; color: var(--m-text-faint); margin-bottom: 10px; }
.mh-cat-bar {
  width: 100%; height: 3px; background: var(--m-border);
  border-radius: 2px; overflow: hidden;
}
.mh-cat-fill {
  width: 100%; height: 100%; border-radius: 2px;
  transform: scaleX(calc(var(--progress, 0) * 0.01));
  transform-origin: left center;
  transition: transform 0.8s cubic-bezier(0.22,1,0.36,1);
}
.c-academic { background: #C8392B; }
.c-moral    { background: #2E7D52; }
.c-physical { background: #1A6EA8; }

/* 格言 */
.mh-motto {
  text-align: center;
  font-size: 12px;
  color: var(--m-text-faint);
  letter-spacing: 0.3px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.28s both;
}

/* 公告 Sheet */
.mh-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 100;
  display: flex;
  align-items: flex-end;
}
.mh-sheet {
  width: 100%;
  background: var(--m-bg);
  border-radius: 18px 18px 0 0;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 75vh;
  overflow-y: auto;
}
.mh-sheet-tag {
  font-size: 10px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--m-text-faint);
}
.mh-sheet-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--m-text);
  line-height: 1.4;
}
.mh-sheet-meta {
  font-size: 12px;
  color: var(--m-text-faint);
}
.mh-sheet-content {
  font-size: 14px;
  color: var(--m-text-muted);
  line-height: 1.8;
  white-space: pre-wrap;
}
.mh-sheet-time {
  font-size: 11px;
  color: var(--m-text-faint);
}
.mh-sheet-close {
  width: 100%;
  padding: 14px;
  border: 1px solid var(--m-border);
  border-radius: 10px;
  font-size: 14px;
  background: none;
  color: var(--m-text-muted);
  cursor: pointer;
  margin-top: 4px;
}
.mh-sheet-close:active { background: var(--m-border); }

.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .mh-sheet { transition: transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .mh-sheet { transition: transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .mh-sheet, .sheet-leave-to .mh-sheet { transform: translateY(100%); }
</style>
