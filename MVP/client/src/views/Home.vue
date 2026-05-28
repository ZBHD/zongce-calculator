<script setup>
import { ref, computed, onMounted, onUnmounted, provide, watch, defineAsyncComponent } from 'vue'
import { formatAnnouncementTargetRole, getAnnouncementTargetOptions, shouldLockAnnouncementClass } from '../utils/announcementScope'
import BeianFooter from '../components/BeianFooter.vue'
import { useRouter, useRoute } from 'vue-router'
import axios from 'axios'
import { ElMessageBox } from 'element-plus'

const Submission = defineAsyncComponent(() => import('./Submission.vue'))
const Audit = defineAsyncComponent(() => import('./Audit.vue'))
const MyApps = defineAsyncComponent(() => import('../components/MyApps.vue'))
const SimulatePanel = defineAsyncComponent(() => import('../components/SimulatePanel.vue'))
const UserManage = defineAsyncComponent(() => import('./UserManage.vue'))
const MetricsManage = defineAsyncComponent(() => import('./MetricsManage.vue'))
const SemesterManage = defineAsyncComponent(() => import('./SemesterManage.vue'))
const SchoolHome = defineAsyncComponent(() => import('../components/SchoolHome.vue'))
const CollegeHome = defineAsyncComponent(() => import('../components/CollegeHome.vue'))
const CounselorHome = defineAsyncComponent(() => import('../components/CounselorHome.vue'))
const CommitteeHome = defineAsyncComponent(() => import('../components/CommitteeHome.vue'))
const WorkflowProgress = defineAsyncComponent(() => import('../components/WorkflowProgress.vue'))
const CollegesManage = defineAsyncComponent(() => import('../components/CollegesManage.vue'))
const CounselorClassesManage = defineAsyncComponent(() => import('../components/CounselorClassesManage.vue'))
const AnnouncementsManage = defineAsyncComponent(() => import('../components/AnnouncementsManage.vue'))
const CounselorConfirm = defineAsyncComponent(() => import('../components/CounselorConfirm.vue'))
const SchoolAudit = defineAsyncComponent(() => import('../components/SchoolAudit.vue'))
const CollegeAudit = defineAsyncComponent(() => import('../components/CollegeAudit.vue'))

const router = useRouter()
const route = useRoute()
const user = computed(() => JSON.parse(localStorage.getItem('user') || '{}'))
const isAdmin = computed(() => ['class_committee'].includes(user.value.role))
const role = computed(() => user.value.role || 'student')
const isCommittee = computed(() => user.value.role === 'class_committee')
const isStudent = computed(() => user.value.role === 'student')
const isSchoolAdmin = computed(() => false)
const isCollegeAdmin = computed(() => false)
const isCounselor = computed(() => false)

// activeMenu 由路由 meta.panel 驱动
const defaultMenuMap = {
  student: 'welcome',
  class_committee: 'committee-home',
}
const activeMenu = computed(() => route.meta?.panel || defaultMenuMap[role.value] || 'welcome')

// 班委导航分组展开状态
const expandedGroups = ref({ 'personal-group': false, 'class-group': false })
function toggleGroup(key) { expandedGroups.value[key] = !expandedGroups.value[key] }
function isGroupExpanded(key) { return !!expandedGroups.value[key] }
function isChildActive(item) {
  return item.children?.some(c => c.key === activeMenu.value)
}
const stdOpen = ref({ academic: true, moral: false, physical: false, notes: false })

const isDark = ref(localStorage.getItem('theme') === 'dark')
function toggleTheme() {
  isDark.value = !isDark.value
  const cls = document.documentElement.classList
  if (isDark.value) { cls.add('dark'); localStorage.setItem('theme', 'dark') }
  else { cls.remove('dark'); localStorage.setItem('theme', 'light') }
}
// 初始化主题
if (isDark.value) document.documentElement.classList.add('dark')

const currentScore = ref(null)
const scoreDetail = ref(null)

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

const announcements = ref([])
const adminBanners = ref([])
const closedAnnouncements = ref(new Set())
function closeAnn(id) { closedAnnouncements.value = new Set([...closedAnnouncements.value, id]) }

function buildAnnouncementParams() {
  const params = new URLSearchParams()
  if (user.value.role) params.set('role', user.value.role)
  if (user.value.class_name) params.set('class', user.value.class_name)
  if (user.value.college_id) params.set('college_id', user.value.college_id)
  if (user.value.id) params.set('user_id', user.value.id)
  return params
}

const announcementTargetOptions = computed(() => getAnnouncementTargetOptions(role.value))
const lockAnnouncementClass = computed(() => shouldLockAnnouncementClass(role.value))

// ── 管理端公告管理 ──
const annDialogVisible = ref(false)
const emptyAnnouncementForm = () => ({ title: '', content: '', priority: 'normal', starts_at: '', expires_at: '', target_role: 'all', target_class: '' })
const annForm = ref(emptyAnnouncementForm())
const annSaving = ref(false)
const classList = ref([])

async function fetchVisibleAnnouncements() {
  const params = buildAnnouncementParams()
  const token = localStorage.getItem('token')
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  const { data } = await axios.get(`${API}/announcements?${params.toString()}`, { headers })
  return data.success ? (data.data || []) : []
}

async function fetchAnnouncements() {
  try {
    const token = () => localStorage.getItem('token')
    const [{ data }, visibleAnnouncements] = await Promise.all([
      axios.get(`${API}/announcements/all`, { headers: { Authorization: `Bearer ${token()}` } }),
      fetchVisibleAnnouncements(),
    ])
    if (data.success) {
      announcements.value = data.data
      adminBanners.value = visibleAnnouncements
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function fetchClassList() {
  try {
    const token = () => localStorage.getItem('token')
    const { data } = await axios.get(`${API}/users/classes`, { headers: { Authorization: `Bearer ${token()}` } })
    classList.value = data.data || data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

function closeAnnouncementDialog() {
  annDialogVisible.value = false
  annForm.value = emptyAnnouncementForm()
}

async function createAnnouncement() {
  const title = annForm.value.title.trim()
  const content = annForm.value.content.trim()
  if (!title || !content) return
  annSaving.value = true
  try {
    const token = () => localStorage.getItem('token')
    await axios.post(`${API}/announcements`, {
      title,
      content,
      priority: annForm.value.priority,
      starts_at: annForm.value.starts_at || null,
      expires_at: annForm.value.expires_at || null,
      target_role: annForm.value.target_role || 'all',
      target_class: annForm.value.target_class || null
    }, { headers: { Authorization: `Bearer ${token()}` } })
    closeAnnouncementDialog()
    await fetchAnnouncements()
  } catch (e) {
    const { ElMessage } = await import('element-plus')
    ElMessage.error(e.response?.data?.message || '发布失败')
  } finally { annSaving.value = false }
}

async function deleteAnnouncement(id) {
  try {
    const token = () => localStorage.getItem('token')
    await axios.delete(`${API}/announcements/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
    await fetchAnnouncements()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function fetchStudentScore() {
  if (['school_admin', 'college_admin'].includes(user.value.role)) return
  try {
    const token = () => localStorage.getItem('token')
    const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
    const semRes = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } })
    const semId = semRes.data?.data?.id
    if (semId) {
      const { data } = await axios.get(
        `${API}/calculate/from-db/${user.value.id}/${semId}`,
        { headers: { Authorization: `Bearer ${token()}` } }
      )
      if (data.success) {
        currentScore.value = data.data.total
        scoreDetail.value = data.data
      }
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

onMounted(async () => {
  await fetchStudentScore()
  if (isAdmin.value) {
    await fetchAnnouncements()
    return
  }
  try {
    announcements.value = await fetchVisibleAnnouncements()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
})

watch(activeMenu, (val) => {
  if (['welcome', 'committee-welcome'].includes(val)) {
    fetchStudentScore()
    if (!isAdmin.value) fetchVisibleAnnouncements().then(data => { announcements.value = data }).catch(() => {})
  }
  if (['school-home', 'college-home', 'counselor-home', 'committee-home'].includes(val)) {
    fetchAdminStats()
    fetchLoginLogs()
    fetchAnnouncements()
    fetchClassList()
  }
  if (['school-announcements', 'college-announcements', 'counselor-announcements'].includes(val)) {
    fetchAnnouncements()
    fetchClassList()
  }
})

const navItems = computed(() => {
  if (isSchoolAdmin.value) {
    return [
      { key: 'school-home',          label: '首页',     icon: '◈', to: '/school/dashboard' },
      { key: 'school-progress',      label: '全校进度', icon: '◉', to: '/school/progress' },
      { key: 'school-audit',         label: '审核管理', icon: '◆', to: '/school/audit' },
      { key: 'school-users',         label: '用户管理', icon: '◇', to: '/school/users' },
      { key: 'school-semesters',     label: '学期管理', icon: '◎', to: '/school/semesters' },
      { key: 'school-colleges',      label: '学院管理', icon: '▪', to: '/school/colleges' },
      { key: 'school-announcements', label: '公告管理', icon: '◐', to: '/school/announcements' },
    ]
  }
  if (isCollegeAdmin.value) {
    return [
      { key: 'college-home',          label: '首页',     icon: '◈', to: '/college/dashboard' },
      { key: 'college-audit',         label: '审核进度', icon: '◆', to: '/college/audit' },
      { key: 'college-metrics',       label: '标准管理', icon: '▫', to: '/college/metrics' },
      { key: 'college-users',         label: '用户管理', icon: '◇', to: '/college/users' },
      { key: 'college-announcements', label: '公告管理', icon: '◐', to: '/college/announcements' },
    ]
  }
  if (isCounselor.value) {
    return [
      { key: 'counselor-home',          label: '工作台', icon: '◈', to: '/counselor/dashboard' },
      { key: 'counselor-announcements', label: '公告管理', icon: '◐', to: '/counselor/announcements' },
    ]
  }
  if (isCommittee.value) {
    return [
      { key: 'committee-home', label: '工作台', icon: '◈', to: '/committee/dashboard' },
      {
        key: 'personal-group', label: '个人填报', icon: '◆', group: true,
        children: [
          { key: 'committee-welcome',      label: '个人成绩', icon: '◉', to: '/committee/welcome' },
          { key: 'committee-submission',   label: '我的填报', icon: '◆', to: '/committee/submission' },
          { key: 'committee-applications', label: '我的申请', icon: '◎', to: '/committee/applications' },
          { key: 'committee-simulate',     label: '模拟综测', icon: '◇', to: '/committee/simulate' },
        ]
      },
      {
        key: 'class-group', label: '班级审核', icon: '◉', group: true,
        children: [
          { key: 'committee-audit',    label: '班级审核', icon: '◉', to: '/committee/audit' },
          { key: 'committee-progress', label: '填报进度', icon: '◇', to: '/committee/progress' },
          { key: 'committee-users',    label: '班级成员', icon: '▪', to: '/committee/users' },
        ]
      },
      { key: 'committee-standards', label: '评分标准', icon: '▸', to: '/committee/standards' },
    ]
  }
  // student（默认）
  return [
    { key: 'welcome',      label: '首页',     icon: '◈', to: '/student/welcome' },
    { key: 'submission',   label: '综测填报', icon: '◉', to: '/student/submission' },
    { key: 'applications', label: '我的申请', icon: '◎', to: '/student/applications' },
    { key: 'simulate',     label: '冲刺模拟', icon: '◆', to: '/student/simulate' },
    { key: 'standards',    label: '评分标准', icon: '◇', to: '/student/standards' },
  ]
})

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const adminStats = ref({ pending: 0, appealing: 0, reviewed: 0, total: 0 })
const allApps = ref([])
const adminLoading = ref(false)

async function fetchAdminStats() {
  if (!isAdmin.value) return
  adminLoading.value = true
  try {
    const token = () => localStorage.getItem('token')
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` }
    }).catch(() => ({ data: { data: { id: null } } }))
    const semId = semRes.data?.data?.id
    const params = semId ? `?semester_id=${semId}` : ''
    const { data } = await axios.get(`${API}/applications${params}`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    const apps = data.data || []
    allApps.value = apps
    const pending   = apps.filter(a => a.status === 'pending').length
    const appealing = apps.filter(a => a.status === 'appealing').length
    const reviewed  = apps.filter(a => a.status === 'approved' || a.status === 'rejected').length
    adminStats.value = { pending, appealing, reviewed, total: apps.length }
  } catch { /* silent */ } finally {
    adminLoading.value = false
  }
}

// 审核日历数据：按日期统计已审核数量
const calendarData = computed(() => {
  const map = {}
  for (const app of allApps.value) {
    if (!app.reviewed_at) continue
    const day = app.reviewed_at.slice(0, 10)
    map[day] = (map[day] || 0) + 1
  }
  return map
})

// 日历当前月
const calendarMonth = ref(new Date())
const calendarDays = computed(() => {
  const d = calendarMonth.value
  const year = d.getFullYear()
  const month = d.getMonth()
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const days = []
  for (let i = 0; i < firstDay; i++) days.push(null)
  for (let i = 1; i <= daysInMonth; i++) {
    const key = `${year}-${String(month + 1).padStart(2,'0')}-${String(i).padStart(2,'0')}`
    days.push({ date: i, key, count: calendarData.value[key] || 0 })
  }
  return days
})
const calendarTitle = computed(() => {
  const d = calendarMonth.value
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
})
function prevMonth() {
  const d = calendarMonth.value
  calendarMonth.value = new Date(d.getFullYear(), d.getMonth() - 1, 1)
}
function nextMonth() {
  const d = calendarMonth.value
  calendarMonth.value = new Date(d.getFullYear(), d.getMonth() + 1, 1)
}

// 登录动态
const loginLogs = ref([])
async function fetchLoginLogs() {
  if (!isAdmin.value) return
  try {
    const token = () => localStorage.getItem('token')
    const { data } = await axios.get(`${API}/auth/login-logs`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    loginLogs.value = data.data || []
  } catch { /* silent */ }
}
function parseUA(ua) {
  if (!ua) return '未知设备'
  if (/iPhone|Android.*Mobile|Mobile/i.test(ua)) return '手机'
  if (/iPad|Android/i.test(ua)) return '平板'
  return '电脑'
}
function formatLogTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  const diff = Math.floor((now - d) / 60000)
  if (diff < 1) return '刚刚'
  if (diff < 60) return `${diff} 分钟前`
  if (diff < 1440) return `${Math.floor(diff/60)} 小时前`
  return `${Math.floor(diff/1440)} 天前`
}

const auditInitTab = ref('pending')
provide('auditInitTab', auditInitTab)

function goAudit(tab) {
  auditInitTab.value = tab
  if (isSchoolAdmin.value) router.push('/school/audit')
  else if (isCommittee.value) router.push('/committee/audit')
  else router.push('/school/audit')
}

onMounted(() => { if (isAdmin.value) { fetchAdminStats(); fetchLoginLogs(); fetchAnnouncements(); fetchClassList() } })

function logout() {
  ElMessageBox.confirm('确定要退出登录吗？', '提示', {
    confirmButtonText: '退出',
    cancelButtonText: '取消',
    type: 'warning',
  }).then(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    router.push('/login')
  })
}

// ── 管理员工作时长 ──
const ADMIN_MOTTOS = [
  '审核要仔细，公正是底线。',
  '每一条申请背后都是学生的努力。',
  '认真工作，是对同学最好的尊重。',
  '保持专注，细节决定公平。',
  '适时休息，才能持续高效。',
  '你的审核，影响着每个人的综测结果。',
  '静心处理，不急不躁。',
  '一丝不苟，方显专业本色。',
]
const adminMotto = ref(ADMIN_MOTTOS[Math.floor(Math.random() * ADMIN_MOTTOS.length)])
const loginTime = Date.now()
const workDuration = ref({ h: 0, m: 0 })
let durationTimer = null

function updateDuration() {
  const diff = Math.floor((Date.now() - loginTime) / 60000)
  workDuration.value = { h: Math.floor(diff / 60), m: diff % 60 }
}

onMounted(() => {
  if (isAdmin.value) {
    updateDuration()
    durationTimer = setInterval(updateDuration, 60000)
  }
})
onUnmounted(() => { if (durationTimer) clearInterval(durationTimer) })
</script>

<template>
  <div class="app-shell">
    <!-- 侧边栏 -->
    <aside class="sidebar">
      <div class="sidebar-brand">
        <div class="brand-logo">
          <svg viewBox="0 0 38 38" width="38" height="38" xmlns="http://www.w3.org/2000/svg">
            <circle cx="19" cy="19" r="19" fill="#C8392B"/>
            <!-- 上横 -->
            <line x1="10" y1="11" x2="28" y2="11" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
            <!-- 斜线 -->
            <line x1="27" y1="11" x2="11" y2="27" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
            <!-- 下横 -->
            <line x1="10" y1="27" x2="28" y2="27" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>
            <!-- 右下角计算器小方块 -->
            <rect x="22" y="20" width="7" height="7" rx="1" fill="none" stroke="#fff" stroke-width="1.6"/>
            <line x1="25.5" y1="22" x2="25.5" y2="25" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>
            <line x1="23.5" y1="23.5" x2="27.5" y2="23.5" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </div>
        <div class="brand-text">
          <span class="brand-zh">综测智评平台</span>
          <span class="brand-en">Zongce Calculator</span>
        </div>
      </div>

      <nav class="sidebar-nav">
        <div class="nav-group-label" v-if="isStudent">学生功能</div>
        <div class="nav-group-label" v-if="isCommittee">班委功能</div>
        <div class="nav-group-label" v-if="isCounselor">辅导员功能</div>
        <div class="nav-group-label" v-if="isCollegeAdmin">院学工办功能</div>
        <div class="nav-group-label" v-if="isSchoolAdmin">校学工办功能</div>
        <template v-for="item in navItems" :key="item.key">
          <!-- 分组项 -->
          <template v-if="item.group">
            <button
              class="nav-item nav-group-header"
              :class="{ 'group-active': isChildActive(item) }"
              @click="toggleGroup(item.key)"
            >
              <span class="nav-icon">{{ item.icon }}</span>
              <span class="nav-label">{{ item.label }}</span>
              <span class="nav-group-arrow" :class="{ expanded: isGroupExpanded(item.key) }">›</span>
            </button>
            <template v-if="isGroupExpanded(item.key)">
              <button
                v-for="child in item.children"
                :key="child.key"
                class="nav-item nav-subitem"
                :class="{ active: activeMenu === child.key }"
                @click="router.push(child.to)"
              >
                <span class="nav-icon">{{ child.icon }}</span>
                <span class="nav-label">{{ child.label }}</span>
                <span class="nav-active-bar" v-if="activeMenu === child.key"></span>
              </button>
            </template>
          </template>
          <!-- 普通项 -->
          <button
            v-else
            class="nav-item"
            :class="{ active: activeMenu === item.key }"
            @click="router.push(item.to)"
          >
            <span class="nav-icon">{{ item.icon }}</span>
            <span class="nav-label">{{ item.label }}</span>
            <span class="nav-active-bar" v-if="activeMenu === item.key"></span>
          </button>
        </template>
      </nav>

      <div class="sidebar-footer">
        <div class="theme-toggle" @click="toggleTheme" :title="isDark ? '切换亮色' : '切换暗色'">
          <div class="toggle-track" :class="{ dark: isDark }">
            <div class="toggle-thumb">
              <span class="toggle-icon">{{ isDark ? '☀' : '☾' }}</span>
            </div>
          </div>
          <span class="toggle-label">{{ isDark ? '亮色模式' : '暗色模式' }}</span>
        </div>
        <div class="sidebar-user">
          <div v-if="isAdmin" class="work-block">
            <div class="work-block-bar"></div>
            <div class="work-block-inner">
              <div class="work-block-time">
                <span class="work-num">{{ String(workDuration.h).padStart(2,'0') }}</span>
                <span class="work-sep">h</span>
                <span class="work-num">{{ String(workDuration.m).padStart(2,'0') }}</span>
                <span class="work-sep">m</span>
              </div>
              <div class="work-block-label">持续工作中</div>
              <div class="work-block-motto">{{ adminMotto }}</div>
            </div>
          </div>
          <div class="user-avatar">{{ isAdmin ? '管' : '学' }}</div>
          <div class="user-info">
            <span class="user-name">{{ user.name }}</span>
            <span class="user-id">{{ user.student_id }}</span>
          </div>
          <button class="logout-btn" @click="logout" title="退出登录">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7"/>
              <polyline points="17 15 20 12 17 9"/>
              <line x1="20" y1="12" x2="9" y2="12"/>
            </svg>
          </button>
        </div>
      </div>
      <BeianFooter class="sidebar-beian" />
    </aside>

    <!-- 主内容 -->
    <main class="main-content">
      <!-- 公告横幅 -->
      <TransitionGroup name="ann" tag="div">
        <div v-for="ann in (isAdmin ? adminBanners : announcements)" :key="ann.id"
             v-show="!closedAnnouncements.has(ann.id)"
             class="ann-banner"
             :class="ann.priority === 'urgent' ? 'ann-urgent' : 'ann-normal'">
          <span class="ann-icon">{{ ann.priority === 'urgent' ? '⚠' : '📢' }}</span>
          <span class="ann-title">{{ ann.title }}</span>
          <span v-if="ann.creator_name" class="ann-creator">{{ ann.creator_name }}</span>
          <span class="ann-content">{{ ann.content }}</span>
          <button class="ann-close" @click="closeAnn(ann.id)">×</button>
        </div>
      </TransitionGroup>

      <Transition name="page" mode="out-in">
        <div :key="activeMenu" class="page-slot">
      <div v-if="activeMenu === 'welcome'" class="welcome-view">
        <div class="welcome-top">
          <div class="welcome-eyebrow">WELCOME BACK</div>
          <h1 class="welcome-name">{{ user.name }}</h1>
          <div class="welcome-divider"></div>
          <p class="welcome-desc">
            综合测评系统帮助你记录学业成绩、思想素质与体美劳育成果，<br/>
            在线申报、实时模拟，轻松掌握综测进度。
          </p>
          <div class="welcome-actions">
            <button class="w-btn primary" @click="router.push('/student/submission')">开始填报</button>
            <button class="w-btn ghost" @click="router.push('/student/applications')">我的申请</button>
          </div>
          <div class="welcome-motto">{{ motto }}</div>
        </div>

        <div class="score-dashboard">
          <div class="score-total-block">
            <div class="score-total-label">当前综测总分</div>
            <div class="score-total-num" v-if="currentScore !== null">{{ currentScore }}<span class="score-total-unit">/100</span></div>
            <div class="score-total-num placeholder" v-else>—</div>
            <div class="score-total-bar">
              <div class="score-total-fill" :style="{ width: currentScore !== null ? Math.min(currentScore, 100) + '%' : '0%' }"></div>
            </div>
          </div>
          <div class="score-breakdown" v-if="scoreDetail && currentScore !== null">
            <div class="breakdown-item">
              <div class="breakdown-header">
                <span class="breakdown-label">学习成绩</span>
                <span class="breakdown-val">{{ scoreDetail.academic }}<span class="breakdown-max">/60</span></span>
              </div>
              <div class="breakdown-bar"><div class="breakdown-fill academic" :style="{ width: (scoreDetail.academic / 60 * 100) + '%' }"></div></div>
            </div>
            <div class="breakdown-item">
              <div class="breakdown-header">
                <span class="breakdown-label">思想道德</span>
                <span class="breakdown-val">{{ scoreDetail.moral }}<span class="breakdown-max">/25</span></span>
              </div>
              <div class="breakdown-bar"><div class="breakdown-fill moral" :style="{ width: (scoreDetail.moral / 25 * 100) + '%' }"></div></div>
            </div>
            <div class="breakdown-item">
              <div class="breakdown-header">
                <span class="breakdown-label">体美劳育</span>
                <span class="breakdown-val">{{ scoreDetail.physical }}<span class="breakdown-max">/15</span></span>
              </div>
              <div class="breakdown-bar"><div class="breakdown-fill physical" :style="{ width: (scoreDetail.physical / 15 * 100) + '%' }"></div></div>
            </div>
          </div>
          <div class="score-empty" v-else>
            <span class="score-empty-icon">◎</span>
            <span>暂无已审核得分</span>
          </div>
        </div>
      </div>

      <!-- 综测填报 -->
      <Submission v-else-if="activeMenu === 'submission'" @back="router.push('/student/welcome')" />

      <!-- 我的申请 -->
      <MyApps v-else-if="activeMenu === 'applications'" />

      <!-- 冲刺模拟 -->
      <SimulatePanel v-else-if="activeMenu === 'simulate'" />

      <!-- 管理端首页 -->
      <div v-else-if="activeMenu === 'admin-home' && isAdmin" class="admin-home">

        <!-- 顶部横幅 -->
        <div class="ah-banner">
          <div class="ah-banner-left">
            <div class="ah-eyebrow">AUDIT DASHBOARD</div>
            <h1 class="ah-title">审核工作台</h1>
          </div>
          <div class="ah-banner-right">
            <div class="ah-total-block">
              <span class="ah-total-num">{{ adminStats.total }}</span>
              <span class="ah-total-label">本学期申请总量</span>
            </div>
          </div>
        </div>
        <div class="ah-banner-rule"></div>

        <div v-if="adminLoading" class="ah-loading">加载中…</div>
        <template v-else>
          <div class="ah-main">

            <!-- 左列：统计卡片 -->
            <div class="ah-col ah-col-stats">
              <div class="ah-section-label">申请统计</div>
              <div class="ah-stat-cards-new">
                <div class="ah-scard" @click="goAudit('pending')">
                  <div class="ah-scard-accent" style="background:#D97706"></div>
                  <div class="ah-scard-body">
                    <div class="ah-scard-main">
                      <div class="ah-scard-left">
                        <span class="ah-scard-tag" style="background:#FEF3C7;color:#92400E">待审核</span>
                        <div class="ah-scard-num" style="color:#D97706">{{ adminStats.pending }}</div>
                        <div class="ah-scard-bar"><div class="ah-scard-fill" :style="{width: adminStats.total ? Math.min(adminStats.pending/adminStats.total*100,100)+'%':'0%',background:'#D97706'}"></div></div>
                      </div>
                      <span class="ah-scard-pct" style="color:#D97706">{{ adminStats.total ? Math.round(adminStats.pending/adminStats.total*100) : 0 }}%</span>
                    </div>
                  </div>
                </div>
                <div class="ah-scard" @click="goAudit('appealing')">
                  <div class="ah-scard-accent" style="background:#C8392B"></div>
                  <div class="ah-scard-body">
                    <div class="ah-scard-main">
                      <div class="ah-scard-left">
                        <span class="ah-scard-tag" style="background:#FEE2E2;color:#991B1B">申诉中</span>
                        <div class="ah-scard-num" style="color:#C8392B">{{ adminStats.appealing }}</div>
                        <div class="ah-scard-bar"><div class="ah-scard-fill" :style="{width: adminStats.total ? Math.min(adminStats.appealing/adminStats.total*100,100)+'%':'0%',background:'#C8392B'}"></div></div>
                      </div>
                      <span class="ah-scard-pct" style="color:#C8392B">{{ adminStats.total ? Math.round(adminStats.appealing/adminStats.total*100) : 0 }}%</span>
                    </div>
                  </div>
                </div>
                <div class="ah-scard" @click="goAudit('reviewed')">
                  <div class="ah-scard-accent" style="background:#2E7D52"></div>
                  <div class="ah-scard-body">
                    <div class="ah-scard-main">
                      <div class="ah-scard-left">
                        <span class="ah-scard-tag" style="background:#D1FAE5;color:#065F46">已审批</span>
                        <div class="ah-scard-num" style="color:#2E7D52">{{ adminStats.reviewed }}</div>
                        <div class="ah-scard-bar"><div class="ah-scard-fill" :style="{width: adminStats.total ? Math.min(adminStats.reviewed/adminStats.total*100,100)+'%':'0%',background:'#2E7D52'}"></div></div>
                      </div>
                      <span class="ah-scard-pct" style="color:#2E7D52">{{ adminStats.total ? Math.round(adminStats.reviewed/adminStats.total*100) : 0 }}%</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 中列：审核日历 -->
            <div class="ah-col ah-col-calendar">
              <div class="ah-section-label">审核日历</div>
              <div class="ah-card-wrap">
              <div class="ah-cal-header">
                <button class="ah-cal-btn" @click="prevMonth">‹</button>
                <span class="ah-cal-month">{{ calendarTitle }}</span>
                <button class="ah-cal-btn" @click="nextMonth">›</button>
              </div>
              <div class="ah-panel-sub">颜色深浅反映当日审核量</div>
              <div class="ah-panel-divider"></div>
              <div class="ah-calendar">
                <div class="ah-cal-weekdays">
                  <span v-for="w in ['日','一','二','三','四','五','六']" :key="w">{{ w }}</span>
                </div>
                <div class="ah-cal-grid">
                  <div
                    v-for="(day, idx) in calendarDays"
                    :key="idx"
                    class="ah-cal-cell"
                    :class="{
                      empty: !day,
                      'has-1': day && day.count === 1,
                      'has-2': day && day.count === 2,
                      'has-3': day && day.count >= 3 && day.count <= 5,
                      'has-many': day && day.count > 5,
                    }"
                  >
                    <span v-if="day" class="ah-cal-date">{{ day.date }}</span>
                    <span v-if="day && day.count > 0" class="ah-cal-count">{{ day.count }}条</span>
                  </div>
                </div>
                <div class="ah-cal-legend">
                  <span>少</span>
                  <span class="ah-leg-1"></span>
                  <span class="ah-leg-2"></span>
                  <span class="ah-leg-3"></span>
                  <span class="ah-leg-4"></span>
                  <span>多</span>
                </div>
              </div>
              </div>
            </div>

            <!-- 右列：公告列表 -->
            <div class="ah-col ah-col-ann">
              <div class="ah-ann-header">
                <div class="ah-section-label" style="margin-bottom:0">公告管理</div>
                <button class="ah-ann-publish-btn" @click="annDialogVisible = true">＋ 发布公告</button>
              </div>
              <div class="ah-ann-list-wrap">
                <div v-if="announcements.length === 0" class="ah-ann-empty">暂无公告记录</div>
                <div
                  v-for="(ann, i) in announcements"
                  :key="ann.id"
                  class="ah-ann-item-new"
                  :class="ann.priority === 'urgent' ? 'ann-item-urgent' : ''"
                  :style="{ animationDelay: (0.08 + i * 0.06) + 's' }"
                >
                  <div class="ah-ann-item-left">
                    <div class="ah-ann-priority-bar" :style="{background: ann.priority === 'urgent' ? '#C8392B' : '#6B7280'}"></div>
                  </div>
                  <div class="ah-ann-item-body">
                    <div class="ah-ann-item-top">
                      <span class="ah-ann-badge" :class="ann.priority === 'urgent' ? 'badge-urgent' : 'badge-normal'">{{ ann.priority === 'urgent' ? '紧急' : '普通' }}</span>
                      <span class="ah-ann-title-text">{{ ann.title }}</span>
                      <button class="ah-ann-del" @click="deleteAnnouncement(ann.id)">✕</button>
                    </div>
                    <div class="ah-ann-content">{{ ann.content }}</div>
                    <div class="ah-ann-meta">
                      <span v-if="ann.target_role && ann.target_role !== 'all'">{{ formatAnnouncementTargetRole(ann.target_role) }}</span>
                      <span v-if="ann.target_class"> · {{ ann.target_class }}</span>
                      <span v-if="ann.expires_at"> · 至 {{ ann.expires_at.slice(0,10) }}</span>
                      <span v-else> · 长期</span>
                      <span v-if="ann.creator_name"> · by {{ ann.creator_name }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </template>

        <!-- 发布公告弹窗 -->
        <div v-if="annDialogVisible" class="ann-overlay" @click.self="closeAnnouncementDialog()">
          <div class="ann-modal">
            <div class="ann-modal-head">
              <span class="ann-modal-title">发布公告</span>
              <button class="ann-modal-close" @click="closeAnnouncementDialog()">✕</button>
            </div>
            <div class="ann-modal-body">
              <div class="ann-field">
                <label>标题 <span class="ann-req">*</span></label>
                <input class="ann-input" v-model="annForm.title" placeholder="公告标题"/>
              </div>
              <div class="ann-field">
                <label>内容 <span class="ann-req">*</span></label>
                <textarea class="ann-textarea" v-model="annForm.content" placeholder="公告内容…" rows="4"></textarea>
              </div>
              <div class="ann-field-row">
                <div class="ann-field">
                  <label>优先级</label>
                  <select class="ann-select" v-model="annForm.priority">
                    <option value="normal">普通</option>
                    <option value="urgent">紧急</option>
                  </select>
                </div>
                <div class="ann-field">
                  <label>推送角色</label>
                  <select class="ann-select" v-model="annForm.target_role">
                    <option v-for="option in announcementTargetOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                </div>
              </div>
              <div class="ann-field">
                <label>推送班级（选填）</label>
                <select class="ann-select" v-model="annForm.target_class" :disabled="lockAnnouncementClass">
                  <option value="">{{ lockAnnouncementClass ? '当前账号固定为本班' : '全部班级' }}</option>
                  <option v-for="cls in classList" :key="cls" :value="cls">{{ cls }}</option>
                </select>
              </div>
              <div class="ann-field-row">
                <div class="ann-field">
                  <label>生效时间（选填）</label>
                  <input class="ann-input" type="datetime-local" v-model="annForm.starts_at"/>
                </div>
                <div class="ann-field">
                  <label>失效时间（选填）</label>
                  <input class="ann-input" type="datetime-local" v-model="annForm.expires_at"/>
                </div>
              </div>
            </div>
            <div class="ann-modal-foot">
              <button class="ann-foot-cancel" @click="closeAnnouncementDialog()">取消</button>
              <button class="ann-foot-save" @click="createAnnouncement" :disabled="annSaving || !annForm.title.trim() || !annForm.content.trim()">
                {{ annSaving ? '发布中…' : '发布公告' }}
              </button>
            </div>
          </div>
        </div>

      </div>

            <!-- 审核管理 -->
      <Audit v-else-if="activeMenu === 'audit' && isAdmin" />
      <SchoolAudit v-else-if="activeMenu === 'school-audit'" />
      <CollegeAudit v-else-if="activeMenu === 'college-audit'" />
      <SchoolAudit v-else-if="activeMenu === 'counselor-audit'" />
      <Audit v-else-if="activeMenu === 'committee-audit'" :selfUserId="user.id" />

      <!-- 用户管理 -->
      <UserManage v-else-if="activeMenu === 'users' && isAdmin" />
      <UserManage v-else-if="activeMenu === 'school-users'" />
      <UserManage v-else-if="activeMenu === 'college-users'" />
      <UserManage v-else-if="activeMenu === 'committee-users'" />

      <!-- 指标管理 -->
      <MetricsManage v-else-if="activeMenu === 'metrics' && isAdmin" />
      <MetricsManage v-else-if="activeMenu === 'committee-metrics'" />
      <MetricsManage v-else-if="activeMenu === 'school-metrics'" />
      <MetricsManage v-else-if="activeMenu === 'college-metrics'" />

      <!-- 学期管理 -->
      <SemesterManage v-else-if="activeMenu === 'semesters' && isAdmin" />
      <SemesterManage v-else-if="activeMenu === 'committee-semesters'" />
      <SemesterManage v-else-if="activeMenu === 'school-semesters'" />

      <!-- 班委填报（班委也是学生） -->
      <Submission v-else-if="activeMenu === 'committee-submission'" @back="router.push('/committee/dashboard')" />
      <MyApps v-else-if="activeMenu === 'committee-applications'" />
      <SimulatePanel v-else-if="activeMenu === 'committee-simulate'" />
      <div v-else-if="activeMenu === 'committee-welcome'" class="welcome-view">
        <div class="welcome-top">
          <div class="welcome-eyebrow">PERSONAL SCORE</div>
          <h1 class="welcome-name">{{ user.name }}</h1>
          <div class="welcome-divider"></div>
          <p class="welcome-desc">
            以下为你作为班委同学的个人综测成绩，<br/>填报、申请与模拟功能在「个人填报」栏目中。
          </p>
        </div>
        <div class="score-dashboard">
          <div class="score-total-block">
            <div class="score-total-label">当前综测总分</div>
            <div class="score-total-num" v-if="currentScore !== null">{{ currentScore }}<span class="score-total-unit">/100</span></div>
            <div class="score-total-num placeholder" v-else>—</div>
            <div class="score-total-bar">
              <div class="score-total-fill" :style="{ width: currentScore !== null ? Math.min(currentScore, 100) + '%' : '0%' }"></div>
            </div>
          </div>
          <div class="score-breakdown" v-if="scoreDetail && currentScore !== null">
            <div class="breakdown-item">
              <div class="breakdown-header">
                <span class="breakdown-label">学习成绩</span>
                <span class="breakdown-val">{{ scoreDetail.academic }}<span class="breakdown-max">/60</span></span>
              </div>
              <div class="breakdown-bar"><div class="breakdown-fill academic" :style="{ width: (scoreDetail.academic / 60 * 100) + '%' }"></div></div>
            </div>
            <div class="breakdown-item">
              <div class="breakdown-header">
                <span class="breakdown-label">思想道德</span>
                <span class="breakdown-val">{{ scoreDetail.moral }}<span class="breakdown-max">/25</span></span>
              </div>
              <div class="breakdown-bar"><div class="breakdown-fill moral" :style="{ width: (scoreDetail.moral / 25 * 100) + '%' }"></div></div>
            </div>
            <div class="breakdown-item">
              <div class="breakdown-header">
                <span class="breakdown-label">体美劳育</span>
                <span class="breakdown-val">{{ scoreDetail.physical }}<span class="breakdown-max">/15</span></span>
              </div>
              <div class="breakdown-bar"><div class="breakdown-fill physical" :style="{ width: (scoreDetail.physical / 15 * 100) + '%' }"></div></div>
            </div>
          </div>
          <div class="score-empty" v-else>
            <span class="score-empty-icon">◎</span>
            <span>暂无已审核得分</span>
          </div>
        </div>
      </div>

      <!-- 班委评分标准 -->
      <div v-else-if="activeMenu === 'committee-standards'" class="standards-view">
        <div class="std-head">
          <div class="std-title">评分标准</div>
          <div class="std-hint">综合测评计分办法（2024版试行）· 邯郸学院信息工程学院</div>
        </div>
        <div class="std-divider"></div>
        <div class="std-body">
          <section class="std-section">
            <div class="std-section-head" style="cursor:default">
              <div class="std-l1">总分构成（100分）</div>
            </div>
            <div class="std-section-body">
            <table class="std-table">
              <thead><tr><th>类别</th><th>分值</th><th>说明</th></tr></thead>
              <tbody>
                <tr><td>学习成绩</td><td>60分</td><td>专业成绩50分 + 专业技能10分</td></tr>
                <tr><td>思想道德素质</td><td>25分</td><td>基础分8分 + 实践17分</td></tr>
                <tr><td>体美劳素质</td><td>15分</td><td>实践15分（无基础分）</td></tr>
              </tbody>
            </table>
            </div>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.academic = !stdOpen.academic">
              <div class="std-l1">学习成绩（60分）</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.academic }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.academic">
            <div class="std-l2">专业成绩（50分）</div>
            <p class="std-p">所有必修课平均分 × 50%（不含公共选修课）</p>
            <div class="std-l2">专业技能加减分项（上限10分）</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>不及格课程</td><td>每门 −2分</td><td>—</td></tr>
                <tr><td>未参加教学实践</td><td>每次 −2分</td><td>—</td></tr>
                <tr><td>英语四级（CET-4）</td><td>+4分，仅计一次</td><td>—</td></tr>
                <tr><td>英语六级（CET-6）</td><td>+6分，仅计一次</td><td>—</td></tr>
                <tr><td>普通话水平测试</td><td>一甲 +3.5 / 一乙 +3 / 二甲 +2.5 / 二乙 +2，仅计一次</td><td>—</td></tr>
                <tr><td>计算机等级证书</td><td>一级 +1 / 二级 +3 / 三级 +4 / 四级 +6，仅计一次</td><td>—</td></tr>
                <tr><td>职业资格证书</td><td>每本+3分</td><td>6分</td></tr>
                <tr><td>团体学科竞赛（前7名）</td><td>国家：一8/二7/三6/四5/参与4；省：一6/二5/三4/四3/参与2；市：一5/二4.5/三3.5/四2.5/参与1.5；校：一4/二3.5/三3/四2/参与1；院：一3/二2.5/三2/四1/参与0.5</td><td>8分</td></tr>
                <tr><td>个人学科竞赛</td><td>国家：一10/二9/三8/四7/参与4；省：一8/二7/三6/四5/参与3；市：一6/二5/三4/四3/参与2；校：一5/二4/三3/四2/参与1；院：一4/二3/三2/四1.5/参与1</td><td>10分</td></tr>
                <tr><td>创新创业项目（团队前7）</td><td>国家级 8分 / 省级 6分 / 校级 5分</td><td>8分</td></tr>
                <tr><td>社会实践（团队前7）</td><td>国家级 8分 / 省级 6分 / 市级或校级 5分 / 院级 3分</td><td>8分</td></tr>
                <tr><td>社会实践（个人）</td><td>国家级 10分 / 省级 8分 / 市级或校级 6分 / 院级 4分</td><td>10分</td></tr>
                <tr><td>论文发表（A类）</td><td>第1作者10/第2作者8/第3作者6/其他4分</td><td rowspan="5">10分</td></tr>
                <tr><td>论文发表（B类）</td><td>第1作者8/第2作者6/第3作者4/其他2分</td></tr>
                <tr><td>论文发表（C类）</td><td>第1作者6/第2作者5/第3作者4/其他2分</td></tr>
                <tr><td>论文发表（D类）</td><td>第1作者5/第2作者4/第3作者3/其他1分</td></tr>
                <tr><td>论文发表（E类）</td><td>第1作者4/第2作者3/第3作者2/其他0.5分</td></tr>
                <tr><td>教师科研项目</td><td>每项 +2分</td><td>6分</td></tr>
                <tr><td>创业孵化项目</td><td>每项 +2分</td><td>4分</td></tr>
                <tr><td>专利（发明专利）</td><td>+10分</td><td rowspan="2">10分</td></tr>
                <tr><td>专利（实用新型/软件著作权/外观设计）</td><td>每项 +2分</td></tr>
              </tbody>
            </table>
            </div>
            </Transition>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.moral = !stdOpen.moral">
              <div class="std-l1">思想道德素质（25分）</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.moral }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.moral">
            <div class="std-l2">基础分（8分）</div>
            <p class="std-p">满足6项基本行为规范得满分8分</p>
            <div class="std-l2">实践分（17分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>政治活动（讲座/会议/党团日）</td><td>每次 +0.5分</td><td>10分</td></tr>
                <tr><td>马克思主义培训</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>文明宿舍（校级）</td><td>+3分</td><td rowspan="3">6分</td></tr>
                <tr><td>文明宿舍（院级）</td><td>+2分</td></tr>
                <tr><td>文明宿舍（流动红旗）</td><td>每人每次 +1分</td></tr>
                <tr><td>班级职务</td><td>班长/团支书 +3 / 学委 +2 / 其他班委/宿舍长 +1 / 课代表/通信员 +0.5，同时担任多职取最高分</td><td>10分</td></tr>
                <tr><td>学生会职务</td><td>第一负责人 +5 / 第二三负责人 +4 / 部门负责人 +3 / 干事 +1，同时担任多职取最高分</td><td>10分</td></tr>
                <tr><td>社团干部</td><td>第一负责人 +3 / 第二负责人 +2 / 干事 +1，同时担任多职取最高分</td><td>—</td></tr>
                <tr><td>学校干部</td><td>部长及以上 +5 / 委员 +3，同时担任多职取最高分</td><td>—</td></tr>
                <tr><td>政治竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>政治竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>志愿服务</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>荣誉称号</td><td>国家级 +6 / 省级 +5 / 市级 +4 / 校级 +3 / 院级 +1~2分</td><td>10分</td></tr>
              </tbody>
            </table>
            </div>
            </Transition>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.physical = !stdOpen.physical">
              <div class="std-l1">体美劳素质（15分）</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.physical }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.physical">
            <div class="std-l2">实践分（15分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>青年志愿服务</td><td>每次 +1分</td><td>5分</td></tr>
                <tr><td>加入社团/协会</td><td>每个 +2分</td><td>4分</td></tr>
                <tr><td>体育竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>体育竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>文艺竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>文艺竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>观看学校/学院文体活动</td><td>每次 +0.3分</td><td>6分</td></tr>
                <tr><td>集体劳动（10人以上）</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>科普宣传活动</td><td>每次 +1分</td><td>4分</td></tr>
              </tbody>
            </table>
            </div>
            </Transition>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.notes = !stdOpen.notes">
              <div class="std-l1">重要说明</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.notes }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.notes">
            <ul class="std-list">
              <li>团体竞赛仅排名前7名成员计分，其余成员不计分</li>
              <li>一次性证书（英语/普通话/计算机等级）仅在首次获得时计分，重复取得不重复计分</li>
              <li>班级职务、学生会职务、社团干部同时担任多个时，各组内仅取最高分职务计分</li>
              <li>专业技能分（10分）为加减分综合结果，不设下限（可为负数）</li>
              <li>论文发表按发表刊物级别（A/B/C/D/E类）和作者排名综合计分，同类上限10分</li>
              <li>专利发明专利与实用新型/软件著作权/外观设计专利合并上限10分</li>
              <li>填报时间：每学期开学后两周内，截止后不再受理新申报</li>
              <li>所有申报项目均需提供相应证明材料（证书、获奖证明等），审核通过后方可计分</li>
            </ul>
            </div>
            </Transition>
          </section>
        </div>
      </div>

      <!-- 校学工办端专属面板 -->
      <SchoolHome v-else-if="activeMenu === 'school-home'" />
      <WorkflowProgress v-else-if="activeMenu === 'school-progress'" />
      <CollegesManage v-else-if="activeMenu === 'school-colleges'" />
      <CounselorClassesManage v-else-if="activeMenu === 'school-counselor-classes'" />
      <AnnouncementsManage v-else-if="activeMenu === 'school-announcements'" />

      <!-- 院学工办端专属面板 -->
      <CollegeHome v-else-if="activeMenu === 'college-home'" />
      <CollegeAudit v-else-if="activeMenu === 'college-progress'" />
      <AnnouncementsManage v-else-if="activeMenu === 'college-announcements'" />

      <!-- 辅导员端专属面板 -->
      <CounselorHome v-else-if="activeMenu === 'counselor-home'" />
      <AnnouncementsManage v-else-if="activeMenu === 'counselor-announcements'" />

      <!-- 班委端专属面板 -->
      <CommitteeHome v-else-if="activeMenu === 'committee-home'" />
      <WorkflowProgress v-else-if="activeMenu === 'committee-progress'" />

      <!-- 评分标准 -->
      <div v-else-if="activeMenu === 'standards'" class="standards-view">
        <div class="std-head">
          <div class="std-title">评分标准</div>
          <div class="std-hint">综合测评计分办法（2024版试行）· 邯郸学院信息工程学院</div>
        </div>
        <div class="std-divider"></div>
        <div class="std-body">
          <section class="std-section">
            <div class="std-section-head" style="cursor:default">
              <div class="std-l1">总分构成（100分）</div>
            </div>
            <div class="std-section-body">
            <table class="std-table">
              <thead><tr><th>类别</th><th>分值</th><th>说明</th></tr></thead>
              <tbody>
                <tr><td>学习成绩</td><td>60分</td><td>专业成绩50分 + 专业技能10分</td></tr>
                <tr><td>思想道德素质</td><td>25分</td><td>基础分8分 + 实践17分</td></tr>
                <tr><td>体美劳素质</td><td>15分</td><td>实践15分（无基础分）</td></tr>
              </tbody>
            </table>
            </div>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.academic = !stdOpen.academic">
              <div class="std-l1">学习成绩（60分）</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.academic }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.academic">
            <div class="std-l2">专业成绩（50分）</div>
            <p class="std-p">所有必修课平均分 × 50%（不含公共选修课）</p>
            <div class="std-l2">专业技能加减分项（上限10分）</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>不及格课程</td><td>每门 −2分</td><td>—</td></tr>
                <tr><td>未参加教学实践</td><td>每次 −2分</td><td>—</td></tr>
                <tr><td>英语四级（CET-4）</td><td>+4分，仅计一次</td><td>—</td></tr>
                <tr><td>英语六级（CET-6）</td><td>+6分，仅计一次</td><td>—</td></tr>
                <tr><td>普通话水平测试</td><td>一甲 +3.5 / 一乙 +3 / 二甲 +2.5 / 二乙 +2，仅计一次</td><td>—</td></tr>
                <tr><td>计算机等级证书</td><td>一级 +1 / 二级 +3 / 三级 +4 / 四级 +6，仅计一次</td><td>—</td></tr>
                <tr><td>职业资格证书</td><td>每本+3分</td><td>6分</td></tr>
                <tr><td>团体学科竞赛（前7名）</td><td>国家：一8/二7/三6/四5/参与4；省：一6/二5/三4/四3/参与2；市：一5/二4.5/三3.5/四2.5/参与1.5；校：一4/二3.5/三3/四2/参与1；院：一3/二2.5/三2/四1/参与0.5</td><td>8分</td></tr>
                <tr><td>个人学科竞赛</td><td>国家：一10/二9/三8/四7/参与4；省：一8/二7/三6/四5/参与3；市：一6/二5/三4/四3/参与2；校：一5/二4/三3/四2/参与1；院：一4/二3/三2/四1.5/参与1</td><td>10分</td></tr>
                <tr><td>创新创业项目（团队前7）</td><td>国家级 8分 / 省级 6分 / 校级 5分</td><td>8分</td></tr>
                <tr><td>社会实践（团队前7）</td><td>国家级 8分 / 省级 6分 / 市级或校级 5分 / 院级 3分</td><td>8分</td></tr>
                <tr><td>社会实践（个人）</td><td>国家级 10分 / 省级 8分 / 市级或校级 6分 / 院级 4分</td><td>10分</td></tr>
                <tr><td>论文发表（A类）</td><td>第1作者10/第2作者8/第3作者6/其他4分</td><td rowspan="5">10分</td></tr>
                <tr><td>论文发表（B类）</td><td>第1作者8/第2作者6/第3作者4/其他2分</td></tr>
                <tr><td>论文发表（C类）</td><td>第1作者6/第2作者5/第3作者4/其他2分</td></tr>
                <tr><td>论文发表（D类）</td><td>第1作者5/第2作者4/第3作者3/其他1分</td></tr>
                <tr><td>论文发表（E类）</td><td>第1作者4/第2作者3/第3作者2/其他0.5分</td></tr>
                <tr><td>教师科研项目</td><td>每项 +2分</td><td>6分</td></tr>
                <tr><td>创业孵化项目</td><td>每项 +2分</td><td>4分</td></tr>
                <tr><td>专利（发明专利）</td><td>+10分</td><td rowspan="2">10分</td></tr>
                <tr><td>专利（实用新型/软件著作权/外观设计）</td><td>每项 +2分</td></tr>
              </tbody>
            </table>
            </div>
            </Transition>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.moral = !stdOpen.moral">
              <div class="std-l1">思想道德素质（25分）</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.moral }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.moral">
            <div class="std-l2">基础分（8分）</div>
            <p class="std-p">满足6项基本行为规范得满分8分</p>
            <div class="std-l2">实践分（17分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>政治活动（讲座/会议/党团日）</td><td>每次 +0.5分</td><td>10分</td></tr>
                <tr><td>马克思主义培训</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>文明宿舍（校级）</td><td>+3分</td><td rowspan="3">6分</td></tr>
                <tr><td>文明宿舍（院级）</td><td>+2分</td></tr>
                <tr><td>文明宿舍（流动红旗）</td><td>每人每次 +1分</td></tr>
                <tr><td>班级职务</td><td>班长/团支书 +3 / 学委 +2 / 其他班委/宿舍长 +1 / 课代表/通信员 +0.5，同时担任多职取最高分</td><td>10分</td></tr>
                <tr><td>学生会职务</td><td>第一负责人 +5 / 第二三负责人 +4 / 部门负责人 +3 / 干事 +1，同时担任多职取最高分</td><td>10分</td></tr>
                <tr><td>社团干部</td><td>第一负责人 +3 / 第二负责人 +2 / 干事 +1，同时担任多职取最高分</td><td>—</td></tr>
                <tr><td>学校干部</td><td>部长及以上 +5 / 委员 +3，同时担任多职取最高分</td><td>—</td></tr>
                <tr><td>政治竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>政治竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>志愿服务</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>荣誉称号</td><td>国家级 +6 / 省级 +5 / 市级 +4 / 校级 +3 / 院级 +1~2分</td><td>10分</td></tr>
              </tbody>
            </table>
            </div>
            </Transition>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.physical = !stdOpen.physical">
              <div class="std-l1">体美劳素质（15分）</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.physical }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.physical">
            <div class="std-l2">实践分（15分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>计分规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>青年志愿服务</td><td>每次 +1分</td><td>5分</td></tr>
                <tr><td>加入社团/协会</td><td>每个 +2分</td><td>4分</td></tr>
                <tr><td>体育竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>体育竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>文艺竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>文艺竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>参加学校/学院文化活动（观众）</td><td>每次 +0.3分</td><td>6分</td></tr>
                <tr><td>集体劳动（10人以上）</td><td>每次 +0.5分</td><td>5分</td></tr>
                <tr><td>科普宣传活动</td><td>每次 +1分</td><td>4分</td></tr>
              </tbody>
            </table>
            </div>
            </Transition>
          </section>

          <section class="std-section">
            <div class="std-section-head" @click="stdOpen.notes = !stdOpen.notes">
              <div class="std-l1">重要说明</div>
              <span class="std-section-toggle" :class="{ open: stdOpen.notes }">▾</span>
            </div>
            <Transition name="std-body">
            <div class="std-section-body" v-show="stdOpen.notes">
            <ul class="std-list">
              <li>团体竞赛仅排名前7名成员计分，其余成员不计分</li>
              <li>一次性证书（英语/普通话/计算机等级）仅在首次获得时计分，重复取得不重复计分</li>
              <li>班级职务、学生会职务、社团干部同时担任多个时，各组内仅取最高分职务计分</li>
              <li>专业技能分（10分）为加减分综合结果，不设下限（可为负数）</li>
              <li>论文发表按发表刊物级别（A/B/C/D/E类）和作者排名综合计分，同类上限10分</li>
              <li>专利发明专利与实用新型/软件著作权/外观设计专利合并上限10分</li>
              <li>填报时间：每学期开学后两周内，截止后不再受理新申报</li>
              <li>所有申报项目均需提供相应证明材料（证书、获奖证明等），审核通过后方可计分</li>
            </ul>
            </div>
            </Transition>
          </section>
        </div>
      </div>
        </div>
      </Transition>
    </main>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');
* { box-sizing: border-box; margin: 0; padding: 0; }

.app-shell {
  display: flex;
  min-height: 100vh;
  background: var(--bg);
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}

/* ─── 侧边栏 ─── */
.sidebar {
  width: 240px;
  flex-shrink: 0;
  background: var(--sidebar-bg);
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
  border-right: 1px solid var(--sidebar-border);
}

.sidebar-brand {
  padding: 28px 24px 24px;
  border-bottom: 1px solid var(--sidebar-border);
  display: flex;
  align-items: center;
  gap: 12px;
}
.brand-logo {
  width: 38px;
  height: 38px;
  background: #C8392B;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  overflow: hidden;
}
.brand-text { display: flex; flex-direction: column; gap: 2px; }
.brand-zh {
  font-size: 13px;
  font-weight: 600;
  color: var(--sidebar-text-active);
  letter-spacing: 1px;
}
.brand-en {
  font-size: 10px;
  color: var(--sidebar-text);
  letter-spacing: 0.5px;
  text-transform: uppercase;
}

.sidebar-nav {
  flex: 1;
  padding: 16px 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}
.nav-group-label {
  font-size: 9px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: var(--sidebar-text);
  padding: 8px 24px 6px;
  opacity: 0.5;
}
.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 24px;
  background: none;
  border: none;
  color: var(--sidebar-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
  letter-spacing: 0.3px;
  font-family: inherit;
  overflow: hidden;
}
.nav-item:hover { color: var(--sidebar-text-active); background: rgba(255,255,255,0.04); }
.nav-item.active {
  color: var(--sidebar-text-active);
  background: rgba(200,57,43,0.12);
}
.nav-active-bar {
  position: absolute;
  left: 0;
  top: 6px;
  bottom: 6px;
  width: 3px;
  background: #C8392B;
  border-radius: 0 2px 2px 0;
}
.nav-icon {
  font-size: 12px;
  width: 16px;
  text-align: center;
  flex-shrink: 0;
  opacity: 0.7;
}
.nav-item.active .nav-icon { opacity: 1; color: #C8392B; }
.nav-label { flex: 1; }
.nav-subitem { padding-left: 40px; font-size: 12.5px; }
.nav-subitem .nav-icon { opacity: 0.5; font-size: 10px; }

/* 底部：主题切换 + 用户信息 */
.sidebar-footer {
  padding: 16px 24px 20px;
  border-top: 1px solid var(--sidebar-border);
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.sidebar-beian {
  --text-faint: rgba(255,255,255,0.25);
  --text-muted: rgba(255,255,255,0.45);
  padding: 8px 16px 16px;
  border-top: 1px solid var(--sidebar-border);
}

/* 主题 toggle */
.theme-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  user-select: none;
  padding: 4px 0;
}
.toggle-track {
  width: 44px;
  height: 24px;
  background: rgba(255,255,255,0.12);
  border: 1px solid rgba(255,255,255,0.2);
  border-radius: 12px;
  position: relative;
  transition: background 0.25s, border-color 0.25s;
  flex-shrink: 0;
}
.toggle-track.dark {
  background: rgba(200,57,43,0.25);
  border-color: rgba(200,57,43,0.5);
}
.toggle-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  background: rgba(255,255,255,0.9);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.25s;
  font-size: 10px;
  line-height: 1;
}
.toggle-track.dark .toggle-thumb {
  transform: translateX(20px);
  background: #C8392B;
  color: #fff;
}
.toggle-label {
  font-size: 11px;
  color: var(--sidebar-text);
  letter-spacing: 0.5px;
}
.theme-toggle:hover .toggle-track { border-color: rgba(255,255,255,0.4); }
.theme-toggle:hover .toggle-label { color: var(--sidebar-text-active); }

/* 用户信息行 */
.sidebar-user {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.work-block {
  width: 100%;
  display: flex;
  gap: 10px;
  margin-bottom: 4px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--sidebar-border);
}
.work-block-bar {
  width: 2px;
  flex-shrink: 0;
  background: #C8392B;
  border-radius: 1px;
  opacity: 0.7;
}
.work-block-inner {
  flex: 1;
  min-width: 0;
}
.work-block-time {
  display: flex;
  align-items: baseline;
  gap: 2px;
  margin-bottom: 3px;
}
.work-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 26px;
  font-weight: 700;
  color: #FAFAF8;
  line-height: 1;
  letter-spacing: 0;
}
.work-sep {
  font-size: 13px;
  color: rgba(250,250,248,0.6);
  margin-right: 6px;
  letter-spacing: 0;
}
.work-block-label {
  font-size: 10px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: rgba(250,250,248,0.55);
  margin-bottom: 6px;
}
.work-block-motto {
  font-size: 11px;
  color: rgba(250,250,248,0.5);
  line-height: 1.6;
  letter-spacing: 0.3px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.user-avatar {
  width: 30px;
  height: 30px;
  background: rgba(200,57,43,0.2);
  border: 1px solid rgba(200,57,43,0.35);
  color: #C8392B;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-family: 'Noto Serif SC', serif;
}
.user-info { display: flex; flex-direction: column; gap: 1px; flex: 1; min-width: 0; }
.user-name { font-size: 12px; color: var(--sidebar-text-active); opacity: 0.85; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.user-id { font-size: 10px; color: var(--sidebar-text); }
.logout-btn {
  background: none;
  border: 1px solid rgba(255,255,255,0.12);
  color: rgba(250,250,248,0.35);
  font-size: 14px;
  width: 26px;
  height: 26px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
  flex-shrink: 0;
  font-family: inherit;
  border-radius: 50%;
}
.logout-btn:hover { border-color: #C8392B; color: #C8392B; background: rgba(200,57,43,0.1); }

/* ─── 主内容区 ─── */
.main-content {
  flex: 1;
  overflow-y: auto;
  min-height: 100vh;
  position: relative;
}

/* 公告横幅 */
.ann-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 24px;
  font-size: 13px;
  letter-spacing: 0.3px;
  position: relative;
}
.ann-normal { background: #EFF6FF; color: #1D4ED8; border-bottom: 1px solid #BFDBFE; }
.ann-urgent { background: #FEF2F2; color: #B91C1C; border-bottom: 1px solid #FECACA; }
.ann-icon { font-size: 15px; flex-shrink: 0; }
.ann-title { font-weight: 600; flex-shrink: 0; }
.ann-creator { font-size: 12px; color: var(--text-muted); white-space: nowrap; }
.ann-content { flex: 1; opacity: 0.9; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ann-close {
  background: none; border: none; cursor: pointer;
  font-size: 18px; line-height: 1; opacity: 0.5;
  padding: 0 4px; color: inherit; flex-shrink: 0;
}
.ann-close:hover { opacity: 1; }

/* ─── 首页欢迎 ─── */
.welcome-view {
  display: grid;
  grid-template-columns: 1fr 380px;
  gap: 0;
  min-height: 100vh;
  align-items: stretch;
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

/* 得分仪表盘 */
.score-dashboard {
  background: var(--bg-sub);
  border-left: 1px solid var(--border);
  padding: 60px 40px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 32px;
}
.score-total-block {}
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
  background: #C8392B;
  border-radius: 2px;
  transition: width 0.6s ease;
}
.score-breakdown { display: flex; flex-direction: column; gap: 18px; }
.breakdown-item {}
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
  border-radius: 2px;
  transition: width 0.5s ease;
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

/* ─── 评分标准 ─── */
.standards-view {
  max-width: 900px;
  margin: 0 auto;
  padding: 56px 48px;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.std-head {
  margin-bottom: 8px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.06s both;
}
.std-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 28px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 6px;
}
.std-hint { font-size: 12px; color: var(--text-faint); letter-spacing: 0.5px; }
.std-divider { height: 1px; background: var(--border); margin-bottom: 40px; }
.std-body { display: flex; flex-direction: column; gap: 28px; }
.std-section {
  border: 1px solid var(--border);
  background: var(--bg);
  overflow: hidden;
}
.std-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  cursor: pointer;
  user-select: none;
  background: var(--bg-sub);
  border-bottom: 1px solid var(--border);
  transition: background 0.15s;
}
.std-section-head:hover { background: var(--bg-hover); }
.std-l1 {
  font-family: 'Noto Serif SC', serif;
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
  display: flex;
  align-items: center;
  gap: 10px;
}
.std-l1::before {
  content: '';
  display: inline-block;
  width: 3px;
  height: 16px;
  background: #C8392B;
  border-radius: 2px;
  flex-shrink: 0;
}
.std-section-toggle {
  font-size: 11px;
  color: var(--text-faint);
  letter-spacing: 1px;
  transition: transform 0.2s;
}
.std-section-toggle.open { transform: rotate(180deg); }
.std-section-body {
  padding: 20px;
  overflow: hidden;
}
.std-body-enter-active { transition: max-height 0.28s cubic-bezier(0.22,1,0.36,1), opacity 0.2s ease; }
.std-body-leave-active { transition: max-height 0.22s cubic-bezier(0.22,1,0.36,1), opacity 0.15s ease; }
.std-body-enter-from, .std-body-leave-to { max-height: 0 !important; opacity: 0; }
.std-body-enter-to, .std-body-leave-from { max-height: 2000px; opacity: 1; }
.std-l2 { font-size: 12px; font-weight: 600; color: var(--text-sub); margin: 16px 0 8px; letter-spacing: 0.5px; text-transform: uppercase; }
.std-l2:first-child { margin-top: 0; }
.std-p { font-size: 13px; color: var(--text-sub); line-height: 1.8; margin-bottom: 10px; }
.std-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.std-table th { background: var(--bg-sub); color: var(--text-muted); font-weight: 500; text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--border); letter-spacing: 1px; font-size: 10px; text-transform: uppercase; }
.std-table td { padding: 9px 12px; border-bottom: 1px solid var(--border-light); color: var(--text-sub); line-height: 1.6; vertical-align: top; }
.std-table tr:last-child td { border-bottom: none; }
.std-table tr:hover td { background: var(--bg-hover); }
.std-list { padding-left: 0; display: flex; flex-direction: column; gap: 8px; list-style: none; }
.std-list li {
  font-size: 13px;
  color: var(--text-sub);
  line-height: 1.8;
  padding-left: 16px;
  position: relative;
}
.std-list li::before {
  content: '—';
  position: absolute;
  left: 0;
  color: var(--text-faint);
  font-size: 11px;
}

/* ── 管理端首页 ── */
.admin-home {
  padding: 48px 56px;
  height: 100%;
  overflow-y: auto;
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}

.ah-head { margin-bottom: 40px; }
.ah-eyebrow {
  font-size: 10px;
  letter-spacing: 4px;
  color: var(--text-faint);
  margin-bottom: 10px;
}
.ah-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 28px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 20px;
}
.ah-divider { height: 1px; background: var(--border); }

.ah-loading { padding: 80px 0; text-align: center; font-size: 14px; color: var(--text-faint); }

/* 三张卡片 */
.ah-cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 24px;
  margin-bottom: 48px;
}
.ah-card {
  padding: 32px 28px 24px;
  border: 1px solid var(--border);
  background: var(--bg-sub, var(--bg));
  position: relative;
  overflow: hidden;
  transition: border-color 0.2s;
  animation: ahFadeUp 0.5s ease both;
  cursor: pointer;
}
.ah-card:nth-child(1) { animation-delay: 0.05s; }
.ah-card:nth-child(2) { animation-delay: 0.12s; }
.ah-card:nth-child(3) { animation-delay: 0.19s; }
@keyframes ahFadeUp {
  from { opacity: 0; transform: translateY(16px); }
  to   { opacity: 1; transform: translateY(0); }
}
.ah-card::before {
  content: '';
  position: absolute;
  top: 0; left: 0; right: 0;
  height: 2px;
}
.pending-card::before  { background: #E6A23C; }
.appealing-card::before { background: #C8392B; }
.reviewed-card::before  { background: var(--green, #2E7D52); }
.ah-card:hover { border-color: var(--text-muted); }

.ah-card-icon {
  color: var(--text-faint);
  margin-bottom: 20px;
}
.pending-card  .ah-card-icon { color: #E6A23C; }
.appealing-card .ah-card-icon { color: #C8392B; }
.reviewed-card .ah-card-icon  { color: var(--green, #2E7D52); }

.ah-card-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 52px;
  font-weight: 700;
  color: var(--text);
  line-height: 1;
  margin-bottom: 8px;
}
.ah-card-label {
  font-size: 12px;
  letter-spacing: 2px;
  color: var(--text-muted);
  margin-bottom: 20px;
}
.ah-card-bar {
  height: 2px;
  background: var(--border);
  border-radius: 1px;
  margin-bottom: 8px;
  overflow: hidden;
}
.ah-bar-fill {
  height: 100%;
  border-radius: 1px;
  transition: width 0.8s ease;
}
.pending-card  .ah-bar-fill  { background: #E6A23C; }
.appealing-card .ah-bar-fill { background: #C8392B; }
.reviewed-card .ah-bar-fill  { background: var(--green, #2E7D52); }
.ah-card-sub { font-size: 11px; color: var(--text-faint); }

/* ── 新顶部横幅 ── */
.ah-banner {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 0;
  animation: ahFadeUp 0.4s ease both;
}
.ah-banner-left { flex: 1; }
.ah-banner-right {
  text-align: right;
  padding-bottom: 4px;
}
.ah-total-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 40px;
  font-weight: 700;
  color: var(--text);
  line-height: 1;
  display: block;
}
.ah-total-label {
  font-size: 10px;
  letter-spacing: 2px;
  color: var(--text-faint);
  display: block;
  margin-top: 4px;
}
.ah-banner-rule {
  height: 1px;
  background: var(--border);
  margin: 16px 0 0;
}


/* ── 底部两列（已废弃，保留兼容） ── */
.ah-bottom { display: contents; }
.ah-panel {
  border: 1px solid var(--border);
  background: var(--bg-sub, var(--bg));
  padding: 24px 24px 20px;
}
.ah-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}
.ah-panel-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
}
.ah-panel-badge {
  font-size: 9px;
  letter-spacing: 2px;
  color: var(--text-faint);
  border: 1px solid var(--border);
  padding: 2px 7px;
}
.ah-panel-sub {
  font-size: 11px;
  color: var(--text-faint);
  margin-bottom: 16px;
}
.ah-panel-divider { height: 1px; background: var(--border); margin-bottom: 16px; }
.ah-empty-sm { font-size: 12px; color: var(--text-faint); padding: 20px 0; text-align: center; }

/* 统计卡片（底部左侧） */
.ah-stat-cards {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}
.ah-stat-card {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 0;
  border: 1px solid var(--border);
  background: var(--bg-sub, var(--bg));
  cursor: pointer;
  transition: border-color 0.18s, background 0.18s;
  overflow: hidden;
  min-height: 72px;
}
.ah-stat-card:hover { border-color: var(--text-muted); background: var(--bg-hover); }
.ah-stat-bar {
  width: 3px;
  align-self: stretch;
  flex-shrink: 0;
}
.ah-stat-body {
  flex: 1;
  padding: 16px 18px;
}
.ah-stat-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 40px;
  font-weight: 700;
  color: var(--text);
  line-height: 1;
  margin-bottom: 6px;
}
.ah-stat-label {
  font-size: 11px;
  letter-spacing: 2px;
  color: var(--text-muted);
}
.ah-stat-arrow {
  color: var(--text-faint);
  margin-right: 18px;
  flex-shrink: 0;
  transition: transform 0.18s;
}
.ah-stat-card:hover .ah-stat-arrow { transform: translateX(3px); color: var(--text-muted); }
.ah-stat-pct {
  font-family: 'Noto Serif SC', serif;
  font-size: 22px;
  font-weight: 700;
  margin-right: 14px;
  flex-shrink: 0;
  opacity: 0.85;
}

/* 审核日历 */
.ah-cal-nav { display: flex; align-items: center; gap: 8px; }
.ah-cal-btn {
  background: none;
  border: 1px solid var(--border);
  color: var(--text-muted);
  width: 22px; height: 22px;
  cursor: pointer;
  font-size: 14px;
  display: flex; align-items: center; justify-content: center;
  transition: border-color 0.15s;
}
.ah-cal-btn:hover { border-color: var(--text); color: var(--text); }
.ah-cal-month { font-size: 11px; color: var(--text-muted); letter-spacing: 0.5px; min-width: 72px; text-align: center; }
.ah-calendar { margin-top: 0; }
.ah-cal-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  margin-bottom: 4px;
}
.ah-cal-weekdays span { text-align: center; font-size: 11px; color: var(--text-muted); padding: 4px 0; font-weight: 500; letter-spacing: 0.5px; }
.ah-cal-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; padding: 4px; overflow: visible; }
.ah-cal-cell {
  min-height: 36px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-radius: 2px;
  background: rgba(0,0,0,0.03);
  border: 1px solid var(--border-light, rgba(0,0,0,0.06));
  gap: 2px;
  position: relative;
  z-index: 0;
  cursor: default;
  transition: transform 0.15s ease, box-shadow 0.15s ease, z-index 0s;
  overflow: visible;
}
.ah-cal-cell:not(.empty):hover {
  transform: scale(1.28);
  z-index: 10;
  box-shadow: 0 4px 16px rgba(0,0,0,0.18);
}
.ah-cal-cell.empty { background: transparent; border-color: transparent; cursor: default; }
.ah-cal-cell.empty:hover { transform: none; box-shadow: none; }
.ah-cal-cell.has-1 { background: rgba(200,57,43,0.18); border-color: rgba(200,57,43,0.25); }
.ah-cal-cell.has-2 { background: rgba(200,57,43,0.38); border-color: rgba(200,57,43,0.45); }
.ah-cal-cell.has-3 { background: rgba(200,57,43,0.60); border-color: rgba(200,57,43,0.68); }
.ah-cal-cell.has-many { background: rgba(200,57,43,0.85); border-color: rgba(200,57,43,0.9); }
.ah-cal-date { font-size: 13px; color: var(--text); line-height: 1; font-weight: 500; }
.ah-cal-cell.has-3 .ah-cal-date,
.ah-cal-cell.has-many .ah-cal-date { color: #fff; }
.ah-cal-count {
  display: none;
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1;
  font-family: 'Noto Serif SC', serif;
  font-weight: 700;
}
.ah-cal-cell:not(.empty):hover .ah-cal-count { display: block; }
.ah-cal-cell.has-1 .ah-cal-count { color: rgba(200,57,43,0.9); }
.ah-cal-cell.has-2 .ah-cal-count { color: rgba(200,57,43,0.95); }
.ah-cal-cell.has-3 .ah-cal-count,
.ah-cal-cell.has-many .ah-cal-count { color: rgba(255,255,255,0.9); }
.ah-cal-legend {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 12px;
  justify-content: flex-end;
  font-size: 10px;
  color: var(--text-faint);
  letter-spacing: 0.5px;
}
.ah-leg-1 { width: 14px; height: 14px; border-radius: 2px; background: rgba(200,57,43,0.18); border: 1px solid rgba(200,57,43,0.25); }
.ah-leg-2 { width: 14px; height: 14px; border-radius: 2px; background: rgba(200,57,43,0.38); border: 1px solid rgba(200,57,43,0.45); }
.ah-leg-3 { width: 14px; height: 14px; border-radius: 2px; background: rgba(200,57,43,0.60); border: 1px solid rgba(200,57,43,0.68); }
.ah-leg-4 { width: 14px; height: 14px; border-radius: 2px; background: rgba(200,57,43,0.85); border: 1px solid rgba(200,57,43,0.9); }

/* ── 页面切换过渡 ── */
.page-slot {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  width: 100%;
}
.page-enter-active {
  transition: opacity 0.32s cubic-bezier(0.22,1,0.36,1), transform 0.32s cubic-bezier(0.22,1,0.36,1);
}
.page-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.page-enter-from {
  opacity: 0;
  transform: translateY(12px);
}
.page-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

/* ── 公告横幅过渡 ── */
.ann-enter-active { transition: opacity 0.25s ease, transform 0.25s ease; }
.ann-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; }
.ann-enter-from { opacity: 0; transform: translateY(-8px); }
.ann-leave-to   { opacity: 0; transform: translateY(-8px); }

/* ── 导航项 hover 增强 ── */
.nav-icon { transition: transform 0.15s ease; }
.nav-item:hover .nav-icon { transform: scale(1.15); }

/* ── 管理端首页三列布局（重制版） ── */
.admin-home {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  background: var(--bg);
}
.admin-home .ah-banner {
  padding: 24px 28px 16px;
  flex-shrink: 0;
  background: var(--bg, #FAFAF8);
  border-bottom: 1px solid var(--border);
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.ah-main {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 20px;
  padding: 20px 24px;
  align-items: stretch;
}
.ah-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) both;
}
.ah-col:nth-child(1) { animation-delay: 0.05s; }
.ah-col:nth-child(2) { animation-delay: 0.12s; }
.ah-col:nth-child(3) { animation-delay: 0.19s; }

/* 通用区块标签 */
.ah-section-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1.8px;
  color: var(--text-muted, #999);
  text-transform: uppercase;
  margin-bottom: 8px;
  flex-shrink: 0;
}

/* ── 申请统计卡片 ── */
.ah-stat-cards-new {
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}
.ah-scard {
  display: flex;
  align-items: stretch;
  background: var(--bg, #FAFAF8);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 10px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06), 0 0 0 0 transparent;
  cursor: pointer;
  overflow: hidden;
  flex: 1;
  transition: box-shadow 0.18s ease, transform 0.18s ease;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
}
.ah-scard:nth-child(1) { animation-delay: 0.05s; }
.ah-scard:nth-child(2) { animation-delay: 0.12s; }
.ah-scard:nth-child(3) { animation-delay: 0.19s; }
.ah-scard:hover { box-shadow: 0 6px 20px rgba(0,0,0,0.10); transform: translateY(-2px); }
.ah-scard-accent {
  width: 4px;
  flex-shrink: 0;
  border-radius: 0;
}
.ah-scard-body {
  flex: 1;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
}
.ah-scard-main {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
}
.ah-scard-left {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ah-scard-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ah-scard-tag {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 4px;
  letter-spacing: 0.5px;
  align-self: flex-start;
}
.ah-scard-pct {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.5px;
  flex-shrink: 0;
  align-self: center;
}
.ah-scard-num {
  font-size: 42px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -2px;
}
.ah-scard-bar {
  height: 3px;
  background: var(--border, #E0DED8);
  border-radius: 2px;
  overflow: hidden;
  margin-top: 4px;
}
.ah-scard-fill {
  height: 100%;
  border-radius: 2px;
  transition: width 0.6s cubic-bezier(0.22,1,0.36,1);
}

/* ── 登录日志新版 ── */
.ah-logs-new {
  display: flex;
  flex-direction: column;
  gap: 0;
  background: var(--bg, #FAFAF8);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 10px;
  overflow: hidden;
  box-shadow: 0 2px 8px rgba(0,0,0,0.05);
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.26s both;
}
.ah-log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 14px;
  border-bottom: 1px solid var(--border, #E0DED8);
  transition: background 0.12s;
}
.ah-log-row:last-child { border-bottom: none; }
.ah-log-row:hover { background: var(--bg-subtle, #F5F4F0); }
.ah-log-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-muted, #ccc);
  flex-shrink: 0;
}
.ah-log-info {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.ah-log-uname {
  font-size: 12px;
  font-weight: 600;
  color: var(--text, #1A1A1A);
  flex-shrink: 0;
}
.ah-log-umeta {
  font-size: 11px;
  color: var(--text-muted, #999);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 中列日历 */
.ah-col-calendar { flex: 1; }
.ah-col-calendar .ah-panel-header { display: flex; align-items: center; margin-bottom: 4px; flex-shrink: 0; }
.ah-col-calendar .ah-calendar { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.ah-col-calendar .ah-cal-grid { flex: 1; }

/* 通用卡片容器（带阴影、圆角） */
.ah-card-wrap {
  background: var(--bg, #FAFAF8);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 10px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
  padding: 16px;
  flex: 1;
  display: flex;
  flex-direction: column;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.1s both;
}

/* 公告列表新版 */
.ah-ann-list-wrap {
  display: flex;
  flex-direction: column;
  gap: 0;
  background: var(--bg, #FAFAF8);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 10px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
  overflow-y: auto;
  flex: 1;
  min-height: 320px;
  max-height: 520px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.14s both;
}
.ah-ann-item-new {
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--border, #E0DED8);
  transition: background 0.12s;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.ah-ann-item-new:last-child { border-bottom: none; }
.ah-ann-item-new:hover { background: var(--bg-subtle, #F5F4F0); }
.ann-item-urgent { background: #FFF8F7; }
.ann-item-urgent:hover { background: #FEF2F2; }
.ah-ann-item-left { width: 4px; flex-shrink: 0; }
.ah-ann-priority-bar { width: 100%; height: 100%; border-radius: 0; }
.ah-ann-item-body { flex: 1; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }

/* 右列公告 */
.ah-col-ann { overflow: hidden; }
.ah-ann-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
}
.ah-ann-input {
  padding: 7px 10px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 12px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  transition: border-color 0.15s;
}
.ah-ann-input:focus { border-color: var(--text); }
.ah-ann-textarea {
  padding: 7px 10px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 12px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  resize: none;
  font-family: inherit;
  transition: border-color 0.15s;
}
.ah-ann-textarea:focus { border-color: var(--text); }
.ah-ann-row { display: flex; gap: 6px; }
.ah-ann-select {
  flex: 1;
  padding: 6px 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 12px;
  outline: none;
  cursor: pointer;
}
.ah-ann-date { flex: 2; }
.ah-ann-btn {
  padding: 8px;
  background: var(--text);
  color: var(--bg);
  border: none;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
  letter-spacing: 0.5px;
}
.ah-ann-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.ah-ann-btn:not(:disabled):hover { opacity: 0.8; }
.ah-ann-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-top: 4px; }
.ah-ann-empty { font-size: 12px; color: var(--text-muted); padding: 40px 16px; text-align: center; flex: 1; display: flex; align-items: center; justify-content: center; }
.ah-ann-item {
  border: 1px solid var(--border);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
}
.ann-urgent-item { border-color: rgba(200,57,43,0.4); background: rgba(200,57,43,0.03); }
.ah-ann-item-top { display: flex; align-items: center; gap: 6px; }
.ah-ann-badge { font-size: 10px; font-weight: 700; padding: 1px 6px; letter-spacing: 0.5px; }
.badge-urgent { background: rgba(200,57,43,0.12); color: #C8392B; }
.badge-normal { background: rgba(0,0,0,0.06); color: var(--text-muted); }
.ah-ann-title-text { flex: 1; font-size: 12px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ah-ann-del {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 11px;
  cursor: pointer;
  padding: 2px 4px;
  line-height: 1;
  flex-shrink: 0;
  transition: color 0.12s;
}
.ah-ann-del:hover { color: #C8392B; }
.ah-ann-content { font-size: 11px; color: var(--text-muted); line-height: 1.5; }
.ah-ann-meta { font-size: 10px; color: var(--text-muted); opacity: 0.7; }

/* ── 公告列表列 ── */
.ah-ann-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  flex-shrink: 0;
}
.ah-ann-header .ah-col-title { margin-bottom: 0; }
.ah-ann-publish-btn {
  padding: 6px 14px;
  background: var(--text, #1A1A1A);
  color: var(--bg, #FAFAF8);
  border: none;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  letter-spacing: 0.5px;
  transition: opacity 0.15s ease, transform 0.15s ease;
  white-space: nowrap;
}
.ah-ann-publish-btn:hover { opacity: 0.8; transform: translateY(-1px); }
.ah-ann-mode-badge {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  letter-spacing: 0.3px;
}
.badge-modal { background: rgba(21,101,192,0.1); color: #1565C0; }
.badge-banner { background: rgba(0,0,0,0.06); color: var(--text-muted, #888); }

/* ── 审核日历 header 修正 ── */
.ah-cal-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  flex-shrink: 0;
}
.ah-cal-header .ah-cal-month { flex: 1; text-align: center; font-size: 12px; font-weight: 600; }

/* ── 发布公告弹窗 ── */
.ann-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2000;
  animation: pageFadeUp 0.2s cubic-bezier(0.22,1,0.36,1) both;
}
.ann-modal {
  background: var(--bg, #FAFAF8);
  width: 520px;
  max-height: 90vh;
  overflow-y: auto;
  border: 1px solid var(--border, #E0DED8);
  box-shadow: 0 24px 64px rgba(0,0,0,0.18);
  animation: pageFadeUp 0.28s cubic-bezier(0.22,1,0.36,1) both;
}
.ann-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px 16px;
  border-bottom: 1px solid var(--border, #E0DED8);
  flex-shrink: 0;
}
.ann-modal-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
  letter-spacing: -0.2px;
}
.ann-modal-close {
  background: none;
  border: none;
  font-size: 14px;
  color: var(--text-muted, #999);
  cursor: pointer;
  padding: 2px 6px;
  transition: color 0.12s;
}
.ann-modal-close:hover { color: var(--text, #1A1A1A); }
.ann-modal-body {
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ann-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
}
.ann-field label {
  font-size: 11px;
  color: var(--text-muted, #888);
  letter-spacing: 0.5px;
  font-weight: 500;
}
.ann-req { color: #C62828; }
.ann-field-row {
  display: flex;
  gap: 12px;
}
.ann-input {
  padding: 8px 10px;
  border: 1px solid var(--border, #E0DED8);
  background: var(--bg, #FAFAF8);
  color: var(--text, #1A1A1A);
  font-size: 13px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  transition: border-color 0.15s;
}
.ann-input:focus { border-color: var(--text, #1A1A1A); }
.ann-textarea {
  padding: 8px 10px;
  border: 1px solid var(--border, #E0DED8);
  background: var(--bg, #FAFAF8);
  color: var(--text, #1A1A1A);
  font-size: 13px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  font-family: inherit;
  transition: border-color 0.15s;
}
.ann-textarea:focus { border-color: var(--text, #1A1A1A); }
.ann-select {
  padding: 8px 10px;
  border: 1px solid var(--border, #E0DED8);
  background: var(--bg, #FAFAF8);
  color: var(--text, #1A1A1A);
  font-size: 13px;
  outline: none;
  width: 100%;
  cursor: pointer;
  transition: border-color 0.15s;
}
.ann-select:focus { border-color: var(--text, #1A1A1A); }
.ann-modal-foot {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  padding: 14px 24px 20px;
  border-top: 1px solid var(--border, #E0DED8);
}
.ann-foot-cancel {
  padding: 8px 20px;
  background: none;
  border: 1px solid var(--border, #E0DED8);
  color: var(--text-muted, #888);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.12s, color 0.12s;
}
.ann-foot-cancel:hover { border-color: var(--text, #1A1A1A); color: var(--text, #1A1A1A); }
.ann-foot-save {
  padding: 8px 24px;
  background: var(--text, #1A1A1A);
  color: var(--bg, #FAFAF8);
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
}
.ann-foot-save:disabled { opacity: 0.4; cursor: not-allowed; }
.ann-foot-save:not(:disabled):hover { opacity: 0.8; }

/* ── 公告列表项动效 ── */
.ah-ann-item {
  border: 1px solid var(--border);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

/* ── 弹窗式公告 ── */
.ann-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 3000;
}
.ann-modal-popup {
  background: var(--bg, #FAFAF8);
  width: 420px;
  border: 1px solid var(--border, #E0DED8);
  box-shadow: 0 24px 64px rgba(0,0,0,0.2);
  padding: 28px 28px 20px;
  animation: pageFadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both;
}
.ann-modal-popup-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}
.ann-modal-popup-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 10px;
  letter-spacing: 0.5px;
}
.ann-modal-popup-count {
  font-size: 11px;
  color: var(--text-muted, #999);
}
.ann-modal-popup-title {
  font-size: 17px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
  margin-bottom: 10px;
  line-height: 1.4;
}
.ann-modal-popup-content {
  font-size: 13px;
  color: var(--text-muted, #666);
  line-height: 1.7;
  margin-bottom: 20px;
  white-space: pre-wrap;
}
.ann-modal-popup-foot {
  display: flex;
  justify-content: flex-end;
}
.ann-modal-popup-btn {
  padding: 9px 24px;
  background: var(--text, #1A1A1A);
  color: var(--bg, #FAFAF8);
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
  letter-spacing: 0.3px;
}
.ann-modal-popup-btn:hover { opacity: 0.8; }
</style>