<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const user = JSON.parse(localStorage.getItem('user') || '{}')
const token = () => localStorage.getItem('token')

const stats = ref({ totalStudents: 0, pendingApps: 0, announcements: [] })
const loading = ref(true)

onMounted(async () => {
  try {
    const [studentsRes, appsRes, annRes] = await Promise.all([
      axios.get(`${API}/students?page=1&pageSize=1`, { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=pending`, { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/announcements`, { headers: { Authorization: `Bearer ${token()}` } }),
    ])
    stats.value.totalStudents = studentsRes.data.total || 0
    stats.value.pendingApps = (appsRes.data.data || []).length
    stats.value.announcements = (annRes.data.data || []).slice(0, 5)
  } catch (e) {
    console.error(e)
  } finally {
    loading.value = false
  }
})

function logout() {
  localStorage.removeItem('token')
  localStorage.removeItem('user')
  router.push('/login')
}

const menuItems = [
  { label: '用户管理', path: '/users', icon: '👥' },
  { label: '审核管理', path: '/audit', icon: '📋' },
  { label: '指标管理', path: '/metrics', icon: '📊' },
  { label: '学期管理', path: '/semesters', icon: '📅' },
]
</script>

<template>
  <div class="home-root">
    <!-- 顶部栏 -->
    <header class="topbar">
      <div class="topbar-left">
        <span class="topbar-brand">综测智评平台</span>
        <span class="topbar-class">{{ user.class_name || '未设置班级' }}</span>
      </div>
      <div class="topbar-right">
        <span class="topbar-user">{{ user.name }}</span>
        <button class="topbar-logout" @click="logout">退出</button>
      </div>
    </header>

    <!-- 主内容 -->
    <main class="main">
      <!-- 统计卡片 -->
      <div class="stats-row">
        <div class="stat-card" style="animation-delay:0.05s">
          <div class="stat-num">{{ stats.totalStudents }}</div>
          <div class="stat-label">学生总数</div>
        </div>
        <div class="stat-card" style="animation-delay:0.12s">
          <div class="stat-num" style="color:#C8392B">{{ stats.pendingApps }}</div>
          <div class="stat-label">待审核</div>
        </div>
      </div>

      <!-- 功能入口 -->
      <div class="menu-grid">
        <div v-for="item in menuItems" :key="item.path" class="menu-card" @click="router.push(item.path)">
          <span class="menu-icon">{{ item.icon }}</span>
          <span class="menu-label">{{ item.label }}</span>
        </div>
      </div>

      <!-- 公告 -->
      <div class="section" v-if="stats.announcements.length">
        <h3 class="section-title">最近公告</h3>
        <div class="ann-list">
          <div v-for="ann in stats.announcements" :key="ann.id" class="ann-item">
            <span class="ann-priority" :class="ann.priority"></span>
            <span class="ann-title">{{ ann.title }}</span>
            <span class="ann-date">{{ new Date(ann.created_at).toLocaleDateString() }}</span>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.home-root { min-height: 100vh; background: var(--bg); }
.topbar { display: flex; justify-content: space-between; align-items: center; padding: 16px 32px; background: #111; color: #fff; }
.topbar-left { display: flex; align-items: center; gap: 16px; }
.topbar-brand { font-size: 16px; font-weight: 700; letter-spacing: 2px; }
.topbar-class { font-size: 12px; color: rgba(255,255,255,0.5); background: rgba(255,255,255,0.1); padding: 4px 12px; border-radius: 4px; }
.topbar-right { display: flex; align-items: center; gap: 16px; }
.topbar-user { font-size: 14px; }
.topbar-logout { padding: 6px 16px; background: transparent; border: 1px solid rgba(255,255,255,0.3); color: #fff; font-size: 12px; cursor: pointer; border-radius: 4px; }
.topbar-logout:hover { border-color: #C8392B; color: #C8392B; }

.main { max-width: 960px; margin: 0 auto; padding: 32px 24px; }

.stats-row { display: flex; gap: 20px; margin-bottom: 32px; }
.stat-card { flex: 1; background: var(--bg-card); border-radius: 8px; padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.stat-num { font-size: 36px; font-weight: 700; margin-bottom: 4px; }
.stat-label { font-size: 13px; color: var(--text-muted); }

.menu-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 32px; }
.menu-card { background: var(--bg-card); border-radius: 8px; padding: 24px; text-align: center; cursor: pointer; box-shadow: 0 1px 3px rgba(0,0,0,0.06); transition: transform 0.15s, box-shadow 0.15s; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.menu-card:nth-child(1) { animation-delay: 0.05s; }
.menu-card:nth-child(2) { animation-delay: 0.1s; }
.menu-card:nth-child(3) { animation-delay: 0.15s; }
.menu-card:nth-child(4) { animation-delay: 0.2s; }
.menu-card:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
.menu-icon { font-size: 28px; display: block; margin-bottom: 8px; }
.menu-label { font-size: 14px; font-weight: 500; }

.section { margin-bottom: 32px; }
.section-title { font-size: 16px; font-weight: 700; margin-bottom: 16px; }
.ann-list { display: flex; flex-direction: column; gap: 8px; }
.ann-item { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--bg-card); border-radius: 6px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
.ann-priority { width: 6px; height: 6px; border-radius: 50%; background: #4CAF50; flex-shrink: 0; }
.ann-priority.urgent { background: #C8392B; }
.ann-title { flex: 1; font-size: 14px; }
.ann-date { font-size: 12px; color: var(--text-faint); }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }

@media (max-width: 768px) {
  .menu-grid { grid-template-columns: repeat(2, 1fr); }
  .stats-row { flex-direction: column; }
}
</style>
