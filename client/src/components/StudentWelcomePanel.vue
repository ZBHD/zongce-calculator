<script setup>
import { ref, onMounted, watch } from 'vue'
import api from '../services/apiClient'

const props = defineProps({
  mode: { type: String, default: 'student' },
  userId: { type: [Number, String], default: null },
  userRole: { type: String, default: '' },
  userName: { type: String, default: '' },
})

const emit = defineEmits(['navigate'])

const MOTTOS = [
  '每一分努力都值得被看见。',
  '积跬步，至千里。',
  '今日的坚持，是明日综测的底气。',
  '你比想象中更接近目标。',
  '不积小流，无以成江海。',
  '每次填报都是一次向前的记录。',
  '持续进步，就是最好的答案。',
  '综测不是终点，是你成长的一面镜子。',
]

const motto = ref(MOTTOS[Math.floor(Math.random() * MOTTOS.length)])
const currentScore = ref(null)
const scoreDetail = ref(null)

async function fetchStudentScore() {
  if (!props.userId || ['school_admin', 'college_admin'].includes(props.userRole)) return
  try {
    const semRes = await api.get('/semesters/active')
    const semId = semRes.data?.data?.id
    if (semId) {
      const { data } = await api.get(`/calculate/from-db/${props.userId}/${semId}`)
      if (data.success) {
        currentScore.value = data.data.total
        scoreDetail.value = data.data
      }
    }
  } catch (e) {
    if (e.response?.status === 401 || e.response?.status === 403) {
      console.error('[Auth]', e.response.status, e.config?.url)
    }
  }
}

onMounted(fetchStudentScore)
watch(() => [props.userId, props.mode], fetchStudentScore)
</script>

<template>
  <div class="welcome-view">
    <div class="welcome-top">
      <div class="welcome-eyebrow">{{ props.mode === 'committee' ? 'PERSONAL SCORE' : 'WELCOME BACK' }}</div>
      <h1 class="welcome-name">{{ props.userName }}</h1>
      <div class="welcome-divider"></div>
      <p v-if="props.mode === 'committee'" class="welcome-desc">
        以下为你作为班委同学的个人综测成绩，<br />填报、申请与模拟功能在「个人填报」栏目中。
      </p>
      <template v-else>
        <p class="welcome-desc">
          综合测评系统帮助你记录学业成绩、思想素质与体美劳育成果，<br />
          在线申报、实时模拟，轻松掌握综测进度。
        </p>
        <div class="welcome-actions">
          <button class="w-btn primary" @click="emit('navigate', '/student/submission')">开始填报</button>
          <button class="w-btn ghost" @click="emit('navigate', '/student/applications')">我的申请</button>
        </div>
        <div class="welcome-motto">{{ motto }}</div>
      </template>
    </div>

    <div class="score-dashboard">
      <div class="score-total-block">
        <div class="score-total-label">当前综测总分</div>
        <div class="score-total-num" v-if="currentScore !== null">{{ currentScore }}<span class="score-total-unit">/100</span></div>
        <div class="score-total-num placeholder" v-else>—</div>
        <div class="score-total-bar">
          <div class="score-total-fill" :style="{ '--progress': (currentScore !== null ? Math.min(currentScore, 100) / 100 : 0) }"></div>
        </div>
      </div>
      <div class="score-breakdown" v-if="scoreDetail && currentScore !== null">
        <div class="breakdown-item">
          <div class="breakdown-header">
            <span class="breakdown-label">学习成绩</span>
            <span class="breakdown-val">{{ scoreDetail.academic }}<span class="breakdown-max">/60</span></span>
          </div>
          <div class="breakdown-bar"><div class="breakdown-fill academic" :style="{ '--progress': Math.max(0, Math.min(scoreDetail.academic / 60, 1)) }"></div></div>
        </div>
        <div class="breakdown-item">
          <div class="breakdown-header">
            <span class="breakdown-label">思想道德</span>
            <span class="breakdown-val">{{ scoreDetail.moral }}<span class="breakdown-max">/25</span></span>
          </div>
          <div class="breakdown-bar"><div class="breakdown-fill moral" :style="{ '--progress': Math.max(0, Math.min(scoreDetail.moral / 25, 1)) }"></div></div>
        </div>
        <div class="breakdown-item">
          <div class="breakdown-header">
            <span class="breakdown-label">体美劳育</span>
            <span class="breakdown-val">{{ scoreDetail.physical }}<span class="breakdown-max">/15</span></span>
          </div>
          <div class="breakdown-bar"><div class="breakdown-fill physical" :style="{ '--progress': Math.max(0, Math.min(scoreDetail.physical / 15, 1)) }"></div></div>
        </div>
      </div>
      <div class="score-empty" v-else>
        <span class="score-empty-icon">◎</span>
        <span>暂无已审核得分</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.welcome-view {
  display: grid;
  grid-template-columns: 1fr 380px;
  gap: 0;
  min-height: 100vh;
  align-items: stretch;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.welcome-top {
  padding: 80px 64px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.welcome-eyebrow {
  font-size: 10px;
  letter-spacing: 5px;
  color: #C8392B;
  text-transform: uppercase;
  margin-bottom: 20px;
  font-weight: 500;
}
.welcome-name {
  font-family: 'Noto Serif SC', serif;
  font-size: 52px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.1;
  margin-bottom: 28px;
}
.welcome-divider {
  width: 32px;
  height: 3px;
  background: #C8392B;
  margin-bottom: 28px;
}
.welcome-desc {
  font-size: 14px;
  color: var(--text-muted);
  line-height: 2;
  margin-bottom: 44px;
  max-width: 420px;
}
.welcome-actions { display: flex; gap: 14px; margin-bottom: 48px; }
.w-btn {
  padding: 13px 32px;
  font-size: 12px;
  letter-spacing: 3px;
  cursor: pointer;
  border: none;
  transition: all 0.15s;
  font-family: inherit;
}
.w-btn.primary { background: var(--text); color: var(--bg); }
.w-btn.primary:hover { background: var(--accent); }
.w-btn.ghost { background: transparent; color: var(--text); border: 1px solid var(--border); }
.w-btn.ghost:hover { border-color: var(--text); }
.welcome-motto {
  font-size: 12px;
  color: var(--text-faint);
  letter-spacing: 1px;
  font-style: italic;
}

.score-dashboard {
  background: var(--bg-sub);
  border-left: 1px solid var(--border);
  padding: 60px 40px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 32px;
}
.score-total-label {
  font-size: 10px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 12px;
}
.score-total-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 72px;
  font-weight: 700;
  color: var(--text);
  line-height: 1;
  margin-bottom: 16px;
}
.score-total-num.placeholder { color: var(--text-faint); }
.score-total-unit { font-size: 20px; color: var(--text-muted); font-weight: 400; margin-left: 4px; }
.score-total-bar {
  height: 3px;
  background: var(--border);
  border-radius: 2px;
  overflow: hidden;
}
.score-total-fill {
  height: 100%;
  width: 100%;
  background: #C8392B;
  border-radius: 2px;
  transform: scaleX(var(--progress, 0));
  transform-origin: left center;
  transition: transform 0.6s ease;
}
.score-breakdown { display: flex; flex-direction: column; gap: 18px; }
.breakdown-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 7px;
}
.breakdown-label { font-size: 12px; color: var(--text-sub); letter-spacing: 0.5px; }
.breakdown-val { font-size: 16px; font-weight: 700; color: var(--text); font-family: 'Noto Serif SC', serif; }
.breakdown-max { font-size: 11px; color: var(--text-faint); font-weight: 400; }
.breakdown-bar {
  height: 4px;
  background: var(--border);
  border-radius: 2px;
  overflow: hidden;
}
.breakdown-fill {
  height: 100%;
  width: 100%;
  border-radius: 2px;
  transform: scaleX(var(--progress, 0));
  transform-origin: left center;
  transition: transform 0.5s ease;
}
.breakdown-fill.academic { background: #C8392B; }
.breakdown-fill.moral { background: #2E7D52; }
.breakdown-fill.physical { background: #1D4ED8; }
.score-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--text-faint);
  font-size: 13px;
  padding: 24px 0;
}
.score-empty-icon { font-size: 32px; opacity: 0.3; }
</style>
