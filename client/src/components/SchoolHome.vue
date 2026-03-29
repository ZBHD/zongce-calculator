<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')
const now = new Date()

const semName = ref('')
const colleges = ref([])
const loading = ref(true)

const greeting = computed(() => {
  const h = now.getHours()
  if (h < 6)  return '夜深了'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
})

const dateStr = computed(() => {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const weeks = ['SUN','MON','TUE','WED','THU','FRI','SAT']
  return { full: `${y}.${m}.${d}`, week: weeks[now.getDay()] }
})

async function fetchData() {
  try {
    const [semRes, colRes] = await Promise.all([
      axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: {} })),
      axios.get(`${API}/colleges`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: { data: [] } }))
    ])
    semName.value = semRes.data?.data?.name || ''
    colleges.value = colRes.data.data || []
  } finally {
    loading.value = false
  }
}

onMounted(fetchData)
</script>

<template>
  <div class="sh-root">

    <!-- 顶部装饰横线 -->
    <div class="sh-topbar"></div>

    <!-- 主体：左右布局 -->
    <div class="sh-main">

      <!-- 左侧：欢迎文字 -->
      <div class="sh-left">
        <div class="sh-label">SCHOOL STUDENT AFFAIRS OFFICE</div>
        <h1 class="sh-title">
          <span class="sh-greeting">{{ greeting }}，</span>
          <br>
          <span class="sh-name">{{ user.name || '管理员' }}</span>
        </h1>
        <div class="sh-divider"></div>
        <p class="sh-hint">请从左侧导航开始工作</p>
      </div>

      <!-- 右侧：日期 + 学期 + 学院数 -->
      <div class="sh-right">
        <div class="sh-date-block">
          <div class="sh-date-num">{{ dateStr.full }}</div>
          <div class="sh-date-week">{{ dateStr.week }}</div>
        </div>

        <div class="sh-info-list">
          <div class="sh-info-item">
            <div class="sh-info-val">{{ colleges.length }}</div>
            <div class="sh-info-key">管辖学院</div>
          </div>
          <div class="sh-info-sep"></div>
          <div class="sh-info-item">
            <div class="sh-info-val sh-info-sem">{{ semName || '—' }}</div>
            <div class="sh-info-key">当前学期</div>
          </div>
        </div>
      </div>

    </div>

    <!-- 底部装饰线 -->
    <div class="sh-bottombar"></div>

  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=DM+Serif+Display&display=swap');

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes lineExpand {
  from { transform: scaleX(0); }
  to   { transform: scaleX(1); }
}

.sh-root {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: var(--bg);
  padding: 0;
  overflow: hidden;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

/* 顶部横线 */
.sh-topbar {
  height: 3px;
  background: var(--text);
  transform-origin: left;
  animation: lineExpand 0.7s cubic-bezier(0.22,1,0.36,1) 0.1s both;
}

/* 主体 */
.sh-main {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 72px;
  gap: 48px;
  animation: pageFadeUp 0.44s cubic-bezier(0.22,1,0.36,1) 0.12s both;
}

/* 左侧 */
.sh-left {
  flex: 1;
}
.sh-label {
  font-size: 9px;
  letter-spacing: 4px;
  color: var(--text-faint);
  text-transform: uppercase;
  margin-bottom: 24px;
}
.sh-title {
  font-family: 'Cormorant Garamond', serif;
  font-size: 64px;
  font-weight: 400;
  line-height: 1.15;
  color: var(--text);
  margin-bottom: 28px;
}
.sh-greeting {
  font-style: italic;
  color: var(--text-muted);
}
.sh-name {
  color: var(--text);
}
.sh-divider {
  width: 48px;
  height: 2px;
  background: var(--text);
  margin-bottom: 20px;
  transform-origin: left;
  animation: lineExpand 0.5s cubic-bezier(0.22,1,0.36,1) 0.4s both;
}
.sh-hint {
  font-size: 12px;
  color: var(--text-faint);
  letter-spacing: 0.5px;
}

/* 右侧 */
.sh-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 32px;
  flex-shrink: 0;
}
.sh-date-block {
  text-align: right;
}
.sh-date-num {
  font-family: 'DM Serif Display', serif;
  font-size: 28px;
  font-weight: 400;
  color: var(--text);
  letter-spacing: 2px;
  line-height: 1;
}
.sh-date-week {
  font-size: 9px;
  letter-spacing: 4px;
  color: var(--text-faint);
  text-align: right;
  margin-top: 4px;
}

.sh-info-list {
  display: flex;
  align-items: center;
  gap: 24px;
}
.sh-info-item {
  text-align: right;
}
.sh-info-val {
  font-family: 'DM Serif Display', serif;
  font-size: 48px;
  font-weight: 400;
  color: var(--text);
  line-height: 1;
}
.sh-info-sem {
  font-family: 'Cormorant Garamond', serif;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.5px;
}
.sh-info-key {
  font-size: 10px;
  letter-spacing: 2.5px;
  text-transform: uppercase;
  color: var(--text-faint);
  border-top: 1px solid var(--border);
  padding-top: 6px;
  margin-top: 8px;
}
.sh-info-sep {
  width: 1px;
  height: 56px;
  background: var(--border);
}

/* 底部横线 */
.sh-bottombar {
  height: 1px;
  background: var(--border);
  animation: lineExpand 0.7s cubic-bezier(0.22,1,0.36,1) 0.2s both;
  transform-origin: left;
}
</style>
