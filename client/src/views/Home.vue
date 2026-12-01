<script setup>
import { ref, computed, onMounted, onUnmounted, provide, watch, defineAsyncComponent } from 'vue'
import BeianFooter from '../components/BeianFooter.vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import api, { logoutSession } from '../services/apiClient'
import { readStoredUser } from '../utils/safeUser'

const Submission = defineAsyncComponent(() => import('./Submission.vue'))
const Audit = defineAsyncComponent(() => import('./Audit.vue'))
const MyApps = defineAsyncComponent(() => import('../components/MyApps.vue'))
const SimulatePanel = defineAsyncComponent(() => import('../components/SimulatePanel.vue'))
const UserManage = defineAsyncComponent(() => import('./UserManage.vue'))
const MetricsManage = defineAsyncComponent(() => import('./MetricsManage.vue'))
const SemesterManage = defineAsyncComponent(() => import('./SemesterManage.vue'))
const CounselorHome = defineAsyncComponent(() => import('../components/CounselorHome.vue'))
const CommitteeHome = defineAsyncComponent(() => import('../components/CommitteeHome.vue'))
const WorkflowProgress = defineAsyncComponent(() => import('../components/WorkflowProgress.vue'))
const CollegesManage = defineAsyncComponent(() => import('../components/CollegesManage.vue'))
const CounselorClassesManage = defineAsyncComponent(() => import('../components/CounselorClassesManage.vue'))
const AnnouncementsManage = defineAsyncComponent(() => import('../components/AnnouncementsManage.vue'))
const ImportHistory = defineAsyncComponent(() => import('./ImportHistory.vue'))
const TemplateManager = defineAsyncComponent(() => import('./TemplateManager.vue'))
const SchoolAudit = defineAsyncComponent(() => import('../components/SchoolAudit.vue'))
const CollegeAudit = defineAsyncComponent(() => import('../components/CollegeAudit.vue'))
const AdminDashboard = defineAsyncComponent(() => import('../components/AdminDashboard.vue'))
const AdminLogs = defineAsyncComponent(() => import('../components/AdminLogs.vue'))
const PlatformDashboard = defineAsyncComponent(() => import('../components/PlatformDashboard.vue'))
const StudentWelcomePanel = defineAsyncComponent(() => import('../components/StudentWelcomePanel.vue'))
const ScoringStandardsPanel = defineAsyncComponent(() => import('../components/ScoringStandardsPanel.vue'))
const LegacyAdminOverviewPanel = defineAsyncComponent(() => import('../components/LegacyAdminOverviewPanel.vue'))

const router = useRouter()
const route = useRoute()
const user = computed(() => readStoredUser())
const isAdmin = computed(() => ['school_admin', 'college_admin', 'counselor', 'class_committee', 'super_admin'].includes(user.value.role))
const role = computed(() => user.value.role || 'student')
const isSchoolAdmin = computed(() => user.value.role === 'school_admin')
const isCollegeAdmin = computed(() => user.value.role === 'college_admin')
const isPlatformAdmin = computed(() => user.value.role === 'super_admin')
const isCounselor = computed(() => user.value.role === 'counselor')
const isCommittee = computed(() => user.value.role === 'class_committee')
const isStudent = computed(() => user.value.role === 'student')
const isAdminWorkspace = computed(() => isSchoolAdmin.value || isCollegeAdmin.value || isPlatformAdmin.value)

// activeMenu 由路由 meta.panel 驱动
const defaultMenuMap = {
  student: 'welcome',
  class_committee: 'committee-home',
  counselor: 'counselor-home',
  college_admin: 'college-home',
  school_admin: 'school-home',
  super_admin: 'platform-dashboard',
}
const activeMenu = computed(() => route.meta?.panel || defaultMenuMap[role.value] || 'welcome')

const adminSemesterName = ref('')
const sidebarCollapsed = ref(localStorage.getItem(`zongce-sidebar-collapsed-${role.value}`) === '1')
const adminTabs = ref([])
const ADMIN_HOME_PATHS = { school_admin: '/school/dashboard', college_admin: '/college/dashboard', super_admin: '/platform/dashboard' }

const adminNavMap = computed(() => {
  const map = new Map()
  for (const item of navItems.value || []) {
    if (item.group) {
      for (const child of item.children || []) map.set(child.to, { key: child.key, label: child.label, path: child.to })
    } else if (item.to) {
      map.set(item.to, { key: item.key, label: item.label, path: item.to })
    }
  }
  return map
})

const adminCurrentTab = computed(() => adminNavMap.value.get(route.path) || {
  key: activeMenu.value,
  label: isPlatformAdmin.value ? '平台控制台' : (isSchoolAdmin.value ? '校级工作台' : '院级工作台'),
  path: route.path,
})
const adminScopeLabel = computed(() => isPlatformAdmin.value ? '平台控制台 · 当前实例' : (isSchoolAdmin.value ? '全校数据' : `本学院 · ${user.value.college_name || user.value.college_id || '当前学院'}`))

function persistAdminTabs() {
  if (!isAdminWorkspace.value) return
  sessionStorage.setItem(`zongce-admin-tabs-${role.value}`, JSON.stringify(adminTabs.value))
}

function restoreAdminTabs() {
  if (!isAdminWorkspace.value) return
  const allowed = adminNavMap.value
  const homePath = ADMIN_HOME_PATHS[role.value]
  let stored = []
  try { stored = JSON.parse(sessionStorage.getItem(`zongce-admin-tabs-${role.value}`) || '[]') } catch { stored = [] }
  const restored = Array.isArray(stored)
    ? stored.filter(tab => tab && allowed.has(tab.path)).map(tab => ({ ...allowed.get(tab.path), closable: tab.path !== homePath }))
    : []
  const home = allowed.get(homePath) || { key: activeMenu.value, label: '首页', path: homePath }
  adminTabs.value = [
    { ...home, closable: false },
    ...restored.filter(tab => tab.path !== homePath),
  ]
  persistAdminTabs()
}

function ensureAdminTab(path = route.path) {
  if (!isAdminWorkspace.value) return
  const item = adminNavMap.value.get(path)
  if (!item) return
  if (!adminTabs.value.some(tab => tab.path === path)) {
    adminTabs.value.push({ ...item, closable: path !== ADMIN_HOME_PATHS[role.value] })
    persistAdminTabs()
  }
}

function navigateTo(path) {
  if (isAdminWorkspace.value) ensureAdminTab(path)
  router.push(path)
}

function closeAdminTab(tab) {
  if (!tab?.closable || !isAdminWorkspace.value) return
  const index = adminTabs.value.findIndex(item => item.path === tab.path)
  const wasActive = route.path === tab.path
  adminTabs.value = adminTabs.value.filter(item => item.path !== tab.path)
  persistAdminTabs()
  if (wasActive) {
    const fallback = adminTabs.value[index - 1] || adminTabs.value[index] || adminTabs.value[0]
    if (fallback) router.push(fallback.path)
  }
}

function toggleSidebar() {
  sidebarCollapsed.value = !sidebarCollapsed.value
  localStorage.setItem(`zongce-sidebar-collapsed-${role.value}`, sidebarCollapsed.value ? '1' : '0')
}

function refreshAdminPage() {
  window.dispatchEvent(new CustomEvent('admin:refresh'))
  if (isAdminWorkspace.value) router.replace({ path: route.path, query: { ...route.query, refresh: Date.now().toString() } })
}

const adminTopbarTitle = computed(() => adminCurrentTab.value.label)

// 班委导航分组展开状态
const expandedGroups = ref({ 'personal-group': false, 'class-group': false })
function toggleGroup(key) { expandedGroups.value[key] = !expandedGroups.value[key] }
function isGroupExpanded(key) { return !!expandedGroups.value[key] }
function isChildActive(item) {
  return item.children?.some(c => c.key === activeMenu.value)
}

const isDark = ref(localStorage.getItem('theme') === 'dark')
function toggleTheme() {
  isDark.value = !isDark.value
  const cls = document.documentElement.classList
  if (isDark.value) { cls.add('dark'); localStorage.setItem('theme', 'dark') }
  else { cls.remove('dark'); localStorage.setItem('theme', 'light') }
}
// 初始化主题
if (isDark.value) document.documentElement.classList.add('dark')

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

async function fetchVisibleAnnouncements() {
  const params = buildAnnouncementParams()
  const { data } = await api.get(`/announcements?${params.toString()}`)
  return data.success ? (data.data || []) : []
}

async function refreshBanners() {
  try {
    const visible = await fetchVisibleAnnouncements()
    if (isAdmin.value) adminBanners.value = visible
    else announcements.value = visible
  } catch (e) {
    if (e.response?.status === 401 || e.response?.status === 403) console.error('[Auth]', e.response.status, e.config?.url)
  }
}

onMounted(refreshBanners)

watch(activeMenu, (val) => {
  if (['welcome', 'committee-welcome', 'school-home', 'college-home', 'counselor-home', 'committee-home', 'school-announcements', 'college-announcements', 'counselor-announcements'].includes(val)) {
    refreshBanners()
  }
})

const navItems = computed(() => {
  if (isPlatformAdmin.value) {
    return [
      { key: 'platform-dashboard', label: '平台总览', icon: 'DataAnalysis', to: '/platform/dashboard' },
      { key: 'platform-schools', label: '院校与部署', icon: 'OfficeBuilding', to: '/platform/schools' },
      { key: 'platform-registry', label: '实例注册', icon: 'OfficeBuilding', to: '/platform/registry' },
      { key: 'platform-accounts', label: '平台账号', icon: 'User', to: '/platform/accounts' },
      { key: 'platform-audit', label: '审计纠察', icon: 'Tickets', to: '/platform/audit' },
      { key: 'platform-security', label: '安全设置', icon: 'Lock', to: '/platform/security' },
    ]
  }
  if (isSchoolAdmin.value) {
    // 校级只管宏观/全校层面。辅导员、班级、指标维护、模板与导入历史都属于学院
    // 内部事务，已下放院级（后端 requireRole 同步收窄，不只是隐藏菜单）。
    // 评分标准保留「只读」入口，用于查看全校通用标准。
    return [
      { key: 'school-home',          label: '运行总览', icon: 'DataAnalysis', to: '/school/dashboard' },
      { key: 'school-progress',      label: '全校进度', icon: 'TrendCharts', to: '/school/progress' },
      { key: 'school-audit',         label: '材料与进度', icon: 'DocumentChecked', to: '/school/audit' },
      { key: 'school-users',         label: '用户管理', icon: 'User', to: '/school/users' },
      { key: 'school-semesters',     label: '学期管理', icon: 'Calendar', to: '/school/semesters' },
      { key: 'school-colleges',      label: '学院管理', icon: 'OfficeBuilding', to: '/school/colleges' },
      { key: 'school-metrics',       label: '评分标准', icon: 'DataAnalysis', to: '/school/metrics' },
      { key: 'school-logs',          label: '操作日志', icon: 'Tickets', to: '/school/logs' },
      { key: 'school-announcements', label: '公告管理', icon: 'Bell', to: '/school/announcements' },
    ]
  }
  if (isCollegeAdmin.value) {
    return [
      { key: 'college-home',          label: '运行总览', icon: 'DataAnalysis', to: '/college/dashboard' },
      { key: 'college-audit',         label: '材料与进度', icon: 'DocumentChecked', to: '/college/audit' },
      { key: 'college-progress',      label: '学院进度', icon: 'TrendCharts', to: '/college/progress' },
      { key: 'college-metrics',       label: '评分标准', icon: 'DataAnalysis', to: '/college/metrics' },
      { key: 'college-users',         label: '用户管理', icon: 'User', to: '/college/users' },
      { key: 'college-counselor-classes', label: '辅导员/班级', icon: 'Avatar', to: '/college/counselor-classes' },
      { key: 'college-logs',          label: '操作日志', icon: 'Tickets', to: '/college/logs' },
      { key: 'college-announcements', label: '公告管理', icon: 'Bell', to: '/college/announcements' },
      { key: 'college-import-history', label: '导入历史', icon: 'Upload', to: '/college/import-history' },
      { key: 'college-templates',      label: '模板管理', icon: 'Files', to: '/college/templates' },
    ]
  }
  if (isCounselor.value) {
    return [
      { key: 'counselor-home',          label: '工作台', icon: '◈', to: '/counselor/dashboard' },
      { key: 'counselor-users',         label: '学生与班委', icon: '◇', to: '/counselor/users' },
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

async function fetchActiveSemesterShell() {
  if (!isAdminWorkspace.value) return
  try {
    const { data } = await api.get('/semesters/active')
    adminSemesterName.value = data?.data?.name || ''
  } catch {
    adminSemesterName.value = ''
  }
}

const auditInitTab = ref('pending')
provide('auditInitTab', auditInitTab)

function goAudit(tab) {
  auditInitTab.value = tab
  if (isSchoolAdmin.value) navigateTo('/school/audit')
  else if (isCollegeAdmin.value) navigateTo('/college/audit')
  else if (isCommittee.value) router.push('/committee/audit')
  else router.push('/school/audit')
}

watch(() => route.path, (path) => {
  if (isAdminWorkspace.value) ensureAdminTab(path)
}, { immediate: true })

onMounted(() => {
  if (isAdminWorkspace.value) {
    restoreAdminTabs()
    ensureAdminTab(route.path)
    if (!isPlatformAdmin.value) fetchActiveSemesterShell()
  }
})

function logout() {
  ElMessageBox.confirm('确定要退出登录吗？', '提示', {
    confirmButtonText: '退出',
    cancelButtonText: '取消',
    type: 'warning',
  }).then(async () => {
    await logoutSession()
    router.push('/login')
  }).catch(() => {})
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
  <div class="app-shell" :class="{ 'admin-shell': isAdminWorkspace, 'admin-dark': isAdminWorkspace && isDark, 'sidebar-collapsed': isAdminWorkspace && sidebarCollapsed }">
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
        <div class="nav-group-label" v-if="isPlatformAdmin">平台运营功能</div>
        <template v-for="item in navItems" :key="item.key">
          <!-- 分组项 -->
          <template v-if="item.group">
            <button
              class="nav-item nav-group-header"
              :class="{ 'group-active': isChildActive(item) }"
              @click="toggleGroup(item.key)"
            >
              <span class="nav-icon">
                <component v-if="isAdminWorkspace" :is="item.icon" aria-hidden="true" />
                <span v-else>{{ item.icon }}</span>
              </span>
              <span class="nav-label">{{ item.label }}</span>
              <span class="nav-group-arrow" :class="{ expanded: isGroupExpanded(item.key) }">›</span>
            </button>
            <template v-if="isGroupExpanded(item.key)">
              <button
                v-for="child in item.children"
                :key="child.key"
                class="nav-item nav-subitem"
                :class="{ active: activeMenu === child.key }"
                @click="navigateTo(child.to)"
              >
                <span class="nav-icon"><span>{{ child.icon }}</span></span>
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
            @click="navigateTo(item.to)"
          >
            <span class="nav-icon">
              <component v-if="isAdminWorkspace" :is="item.icon" aria-hidden="true" />
              <span v-else>{{ item.icon }}</span>
            </span>
            <span class="nav-label">{{ item.label }}</span>
            <span class="nav-active-bar" v-if="activeMenu === item.key"></span>
          </button>
        </template>
      </nav>

      <div class="sidebar-footer">
        <div class="theme-toggle" @click="toggleTheme" :title="isDark ? '切换亮色' : '切换暗色'">
          <div class="toggle-track" :class="{ dark: isDark }">
            <div class="toggle-thumb">
              <Sunny v-if="isDark" aria-hidden="true" />
              <Moon v-else aria-hidden="true" />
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

    <div class="admin-workspace" :class="{ 'admin-workspace--standard': !isAdminWorkspace }">
      <header v-if="isAdminWorkspace" class="admin-topbar">
        <div class="admin-topbar-left">
          <button class="admin-icon-btn" type="button" aria-label="折叠侧栏" title="折叠侧栏" @click="toggleSidebar">
            <Menu aria-hidden="true" />
          </button>
          <button class="admin-icon-btn" type="button" aria-label="刷新当前页面" title="刷新当前页面" @click="refreshAdminPage">
            <Refresh aria-hidden="true" />
          </button>
          <div class="admin-breadcrumb" aria-label="当前位置">
            <span>综测管理</span>
            <ArrowRight aria-hidden="true" />
            <strong>{{ adminTopbarTitle }}</strong>
          </div>
        </div>
        <div class="admin-topbar-right">
          <span class="admin-scope-badge">{{ adminScopeLabel }}</span>
          <span v-if="adminSemesterName" class="admin-semester-label">{{ adminSemesterName }}</span>
          <button class="admin-icon-btn" type="button" aria-label="搜索人员" title="搜索人员" @click="navigateTo(isSchoolAdmin ? '/school/users' : '/college/users')">
            <Search aria-hidden="true" />
          </button>
          <button class="admin-icon-btn" type="button" aria-label="查看公告" title="查看公告" @click="navigateTo(isSchoolAdmin ? '/school/announcements' : '/college/announcements')">
            <Bell aria-hidden="true" />
          </button>
          <button class="admin-icon-btn" type="button" :aria-label="isDark ? '切换亮色模式' : '切换暗色模式'" :title="isDark ? '切换亮色模式' : '切换暗色模式'" @click="toggleTheme">
            <Sunny v-if="isDark" aria-hidden="true" />
            <Moon v-else aria-hidden="true" />
          </button>
          <button class="admin-profile-chip" type="button" :title="user.name || '管理员'" @click="logout">
            <span class="admin-avatar">{{ (user.name || '管').slice(0, 1) }}</span>
            <span class="admin-profile-name">{{ user.name || '管理员' }}</span>
          </button>
        </div>
      </header>
      <nav v-if="isAdminWorkspace" class="admin-tabs" aria-label="已打开页面">
        <div
          v-for="tab in adminTabs"
          :key="tab.path"
          class="admin-tab"
          :class="{ active: route.path === tab.path }"
        >
          <button
            class="admin-tab-target"
            type="button"
            :aria-current="route.path === tab.path ? 'page' : undefined"
            @click="navigateTo(tab.path)"
          >{{ tab.label }}</button>
          <button v-if="tab.closable" class="admin-tab-close" type="button" :aria-label="`关闭${tab.label}`" :title="`关闭${tab.label}`" @click="closeAdminTab(tab)">
            <Close aria-hidden="true" />
          </button>
        </div>
      </nav>

    <!-- 主内容 -->
    <main class="main-content" :class="{ 'admin-main-content': isAdminWorkspace }">
      <!-- 公告横幅 -->
      <TransitionGroup name="ann" tag="div">
        <div v-for="ann in (isAdmin ? adminBanners : announcements)" :key="ann.id"
             v-show="!closedAnnouncements.has(ann.id)"
             class="ann-banner"
             :class="ann.priority === 'urgent' ? 'ann-urgent' : 'ann-normal'">
          <span class="ann-icon"><WarningFilled v-if="ann.priority === 'urgent'" aria-hidden="true" /><Bell v-else aria-hidden="true" /></span>
          <span class="ann-title">{{ ann.title }}</span>
          <span v-if="ann.creator_name" class="ann-creator">{{ ann.creator_name }}</span>
          <span class="ann-content">{{ ann.content }}</span>
          <button class="ann-close" @click="closeAnn(ann.id)">×</button>
        </div>
      </TransitionGroup>

      <Transition name="page" mode="out-in">
        <div :key="`${activeMenu}:${isAdminWorkspace ? (route.query.refresh || '') : ''}`" class="page-slot">
      <StudentWelcomePanel
        v-if="activeMenu === 'welcome'"
        mode="student"
        :user-id="user.id"
        :user-role="user.role"
        :user-name="user.name"
        @navigate="(path) => router.push(path)"
      />

      <!-- 综测填报 -->
      <Submission v-else-if="activeMenu === 'submission'" @back="router.push('/student/welcome')" />

      <!-- 我的申请 -->
      <MyApps v-else-if="activeMenu === 'applications'" />

      <!-- 冲刺模拟 -->
      <SimulatePanel v-else-if="activeMenu === 'simulate'" />

      <!-- 管理端首页 -->
      <LegacyAdminOverviewPanel
        v-else-if="activeMenu === 'admin-home' && isAdmin"
        :user-role="role"
        @go-audit="goAudit"
        @announcements-changed="refreshBanners"
      />

            <!-- 审核管理 -->
      <!-- 逐条审批只属于班委。此前这里用 isAdmin（含校级/院级/辅导员/超管），
           等于把审批界面暴露给了四个本不该参与审批的角色。 -->
      <Audit v-else-if="activeMenu === 'audit' && isCommittee" />
      <SchoolAudit v-else-if="activeMenu === 'school-audit'" />
      <CollegeAudit v-else-if="activeMenu === 'college-audit'" />
      <SchoolAudit v-else-if="activeMenu === 'counselor-audit'" />
      <Audit v-else-if="activeMenu === 'committee-audit'" :selfUserId="user.id" />

      <!-- 用户管理 -->
      <UserManage v-else-if="activeMenu === 'users' && isAdmin" />
      <UserManage v-else-if="activeMenu === 'school-users'" />
      <UserManage v-else-if="activeMenu === 'college-users'" />
      <UserManage v-else-if="activeMenu === 'counselor-users'" />
      <UserManage v-else-if="activeMenu === 'committee-users'" />

      <!-- 指标管理 -->
      <MetricsManage v-else-if="activeMenu === 'metrics' && isAdmin" />
      <MetricsManage v-else-if="activeMenu === 'school-metrics'" />
      <MetricsManage v-else-if="activeMenu === 'college-metrics'" />

      <!-- 学期管理 -->
      <SemesterManage v-else-if="activeMenu === 'semesters' && isAdmin" />
      <SemesterManage v-else-if="activeMenu === 'school-semesters'" />

      <!-- 班委填报（班委也是学生） -->
      <Submission v-else-if="activeMenu === 'committee-submission'" @back="router.push('/committee/dashboard')" />
      <MyApps v-else-if="activeMenu === 'committee-applications'" />
      <SimulatePanel v-else-if="activeMenu === 'committee-simulate'" />
      <StudentWelcomePanel
        v-else-if="activeMenu === 'committee-welcome'"
        mode="committee"
        :user-id="user.id"
        :user-role="user.role"
        :user-name="user.name"
      />

      <!-- 班委评分标准 -->
      <ScoringStandardsPanel v-else-if="activeMenu === 'committee-standards'" />

      <!-- 平台超级管理员端专属面板 -->
      <PlatformDashboard v-if="isPlatformAdmin" :section="activeMenu.replace('platform-', '')" />

      <!-- 校学工办端专属面板 -->
      <!-- 注意：本段与上方 page-slot 内的另一条 v-else-if 链是两条独立链，同一 activeMenu
           若在两处都出现就会被渲染两份。'school-metrics' 与 'college-audit' 已在上方
           链中渲染，此处不得重复声明（曾导致指标管理与院内审核各渲染两遍、API 调两遍）。 -->
      <AdminDashboard v-else-if="activeMenu === 'school-home'" scope="school" @navigate="navigateTo" />
      <WorkflowProgress v-else-if="activeMenu === 'school-progress'" />
      <CollegesManage v-else-if="activeMenu === 'school-colleges'" />
      <AdminLogs v-else-if="activeMenu === 'school-logs'" scope="school" />
      <AnnouncementsManage v-else-if="activeMenu === 'school-announcements'" />

      <!-- 院学工办端专属面板 -->
      <AdminDashboard v-else-if="activeMenu === 'college-home'" scope="college" @navigate="navigateTo" />
      <WorkflowProgress v-else-if="activeMenu === 'college-progress'" read-only />
      <AdminLogs v-else-if="activeMenu === 'college-logs'" scope="college" />
      <AnnouncementsManage v-else-if="activeMenu === 'college-announcements'" />
      <CounselorClassesManage v-else-if="activeMenu === 'college-counselor-classes'" />
      <ImportHistory v-else-if="activeMenu === 'college-import-history'" />
      <TemplateManager v-else-if="activeMenu === 'college-templates'" />

      <!-- 辅导员端专属面板 -->
      <CounselorHome v-else-if="activeMenu === 'counselor-home'" />
      <AnnouncementsManage v-else-if="activeMenu === 'counselor-announcements'" />

      <!-- 班委端专属面板 -->
      <CommitteeHome v-else-if="activeMenu === 'committee-home'" />
      <WorkflowProgress v-else-if="activeMenu === 'committee-progress'" />

      <!-- 评分标准 -->
      <ScoringStandardsPanel v-else-if="activeMenu === 'standards'" />
        </div>
      </Transition>
    </main>
    </div>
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

/* ── 管理员后台壳层（局部主题，不影响学生/班委/辅导员） ── */
.admin-shell {
  --admin-surface: #f5f7fa;
  --admin-content: #f5f7fa;
  --admin-panel: #ffffff;
  --admin-panel-raised: #fbfcfe;
  --admin-text: #1f2937;
  --admin-muted: #64748b;
  --admin-subtle: #94a3b8;
  --admin-border: #e5e7eb;
  --admin-sidebar: #202126;
  --admin-sidebar-text: rgba(245,247,250,0.62);
  --admin-sidebar-active: #ffffff;
  --admin-primary: #1677ff;
  --admin-danger: #ef4b6c;
  --admin-success: #18a058;
  --admin-warning: #d97706;
  background: var(--admin-surface);
  color: var(--admin-text);
  gap: 0;
}

.admin-shell.admin-dark {
  --admin-surface: #17181c;
  --admin-content: #17181c;
  --admin-panel: #202126;
  --admin-panel-raised: #24262c;
  --admin-text: #f5f7fa;
  --admin-muted: #a7adb8;
  --admin-subtle: #7c8491;
  --admin-border: #2c2d33;
  --admin-sidebar: #15161a;
  --admin-sidebar-text: rgba(245,247,250,0.58);
  --admin-sidebar-active: #ffffff;
  --admin-primary: #4f9bff;
  --admin-danger: #ff6b86;
  --admin-success: #42c995;
  --admin-warning: #f0aa4c;
}

.admin-shell .sidebar {
  width: 248px;
  background: var(--admin-sidebar);
  border-right-color: rgba(255,255,255,0.06);
  transition: none;
}
.admin-shell .sidebar-brand { min-height: 56px; padding: 0 18px; gap: 10px; border-bottom-color: rgba(255,255,255,0.06); }
.admin-shell .brand-logo { width: 28px; height: 28px; background: linear-gradient(135deg, #28a7ff 0%, #5d5ce6 52%, #33d6b5 100%); border-radius: 8px; }
.admin-shell .brand-logo svg { width: 24px; height: 24px; }
.admin-shell .brand-zh { font-size: 14px; letter-spacing: 0; color: var(--admin-sidebar-active); }
.admin-shell .brand-en { color: var(--admin-sidebar-text); font-size: 9px; letter-spacing: 1.2px; }
.admin-shell .sidebar-nav { padding: 12px 8px; gap: 2px; }
.admin-shell .nav-group-label { padding: 10px 12px 6px; color: var(--admin-sidebar-text); letter-spacing: 1.2px; }
.admin-shell .nav-item { min-height: 40px; padding: 9px 12px; border-radius: 6px; color: var(--admin-sidebar-text); gap: 11px; font-size: 13px; transition: background 150ms ease, color 150ms ease, transform 150ms ease; }
.admin-shell .nav-item:hover { background: rgba(255,255,255,0.06); color: var(--admin-sidebar-active); transform: translateX(1px); }
.admin-shell .nav-item.active { color: var(--admin-sidebar-active); background: rgba(22,119,255,0.18); }
.admin-shell .nav-active-bar { left: 0; top: 8px; bottom: 8px; width: 2px; background: var(--admin-primary); border-radius: 0 2px 2px 0; }
.admin-shell .nav-icon { width: 18px; opacity: 0.8; font-size: 15px; display: inline-flex; justify-content: center; }
.admin-shell .nav-item.active .nav-icon { color: var(--admin-primary); opacity: 1; }
.admin-shell .nav-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.admin-shell .sidebar-footer { padding: 12px 14px 14px; gap: 10px; border-top-color: rgba(255,255,255,0.06); }
.admin-shell .sidebar-beian { border-top-color: rgba(255,255,255,0.06); }
.admin-shell .work-block { border-bottom-color: rgba(255,255,255,0.06); }
.admin-shell .work-block-bar { background: var(--admin-primary); }
.admin-shell .user-avatar { background: rgba(22,119,255,0.18); border-color: rgba(22,119,255,0.4); color: #73b1ff; }
.admin-shell .logout-btn:hover { border-color: var(--admin-danger); color: var(--admin-danger); background: rgba(239,75,108,0.12); }
.admin-shell .toggle-track.dark { background: rgba(22,119,255,0.28); border-color: rgba(22,119,255,0.55); }
.admin-shell .toggle-track.dark .toggle-thumb { background: var(--admin-primary); }

.admin-shell.sidebar-collapsed .sidebar { width: 72px; }
.admin-shell.sidebar-collapsed .sidebar-brand { justify-content: center; padding: 0; }
.admin-shell.sidebar-collapsed .brand-text,
.admin-shell.sidebar-collapsed .nav-group-label,
.admin-shell.sidebar-collapsed .nav-label,
.admin-shell.sidebar-collapsed .nav-group-arrow,
.admin-shell.sidebar-collapsed .toggle-label,
.admin-shell.sidebar-collapsed .user-info,
.admin-shell.sidebar-collapsed .work-block,
.admin-shell.sidebar-collapsed .sidebar-beian { display: none; }
.admin-shell.sidebar-collapsed .sidebar-nav { padding: 12px 10px; }
.admin-shell.sidebar-collapsed .nav-item { justify-content: center; padding: 9px 0; }
.admin-shell.sidebar-collapsed .nav-icon { width: 22px; }
.admin-shell.sidebar-collapsed .sidebar-footer { padding: 12px 10px; align-items: center; }
.admin-shell.sidebar-collapsed .theme-toggle { justify-content: center; }
.admin-shell.sidebar-collapsed .sidebar-user { justify-content: center; }
.admin-shell.sidebar-collapsed .logout-btn { display: none; }

.admin-workspace { flex: 1; min-width: 0; min-height: 100vh; display: flex; flex-direction: column; background: var(--admin-surface); }
.admin-workspace--standard { display: contents; }
.admin-topbar { min-height: 56px; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 0 18px; background: var(--admin-panel); border-bottom: 1px solid var(--admin-border); color: var(--admin-muted); flex-shrink: 0; }
.admin-topbar-left, .admin-topbar-right { display: flex; align-items: center; gap: 8px; min-width: 0; }
.admin-topbar-right { justify-content: flex-end; }
.admin-icon-btn { width: 34px; height: 34px; min-width: 34px !important; min-height: 34px !important; display: inline-flex; align-items: center; justify-content: center; color: var(--admin-muted); background: transparent; border: 1px solid transparent; border-radius: 6px; cursor: pointer; transition: color 150ms ease, background 150ms ease, border-color 150ms ease; }
.admin-icon-btn:hover { color: var(--admin-text); background: color-mix(in srgb, var(--admin-primary) 10%, transparent); border-color: color-mix(in srgb, var(--admin-primary) 30%, transparent); }
.admin-icon-btn :deep(svg) { width: 17px; height: 17px; }
.admin-breadcrumb { display: flex; align-items: center; gap: 7px; margin-left: 4px; white-space: nowrap; font-size: 13px; }
.admin-breadcrumb :deep(svg) { width: 14px; color: var(--admin-subtle); }
.admin-breadcrumb strong { color: var(--admin-text); font-weight: 600; }
.admin-scope-badge { color: var(--admin-primary); background: color-mix(in srgb, var(--admin-primary) 11%, transparent); border: 1px solid color-mix(in srgb, var(--admin-primary) 26%, transparent); border-radius: 999px; padding: 4px 10px; font-size: 12px; white-space: nowrap; }
.admin-semester-label { color: var(--admin-muted); font-size: 12px; white-space: nowrap; }
.admin-profile-chip { display: inline-flex; align-items: center; gap: 8px; margin-left: 2px; padding: 2px 4px; color: var(--admin-text); background: transparent; border: 0; border-radius: 6px; font: inherit; font-size: 12px; white-space: nowrap; cursor: pointer; }
.admin-profile-chip:hover { background: color-mix(in srgb, var(--admin-primary) 8%, transparent); }
.admin-avatar { width: 28px; height: 28px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; background: linear-gradient(135deg, #1677ff, #5b6bff); font-weight: 700; }
.admin-tabs { min-height: 46px; display: flex; align-items: stretch; gap: 2px; padding: 0 12px; overflow-x: auto; background: var(--admin-panel); border-bottom: 1px solid var(--admin-border); flex-shrink: 0; }
.admin-tab { display: inline-flex; align-items: center; min-height: 46px; color: var(--admin-muted); background: transparent; border-bottom: 2px solid transparent; font: inherit; font-size: 12px; white-space: nowrap; transition: color 150ms ease, background 150ms ease, border-color 150ms ease; }
.admin-tab:hover { color: var(--admin-text); background: color-mix(in srgb, var(--admin-primary) 6%, transparent); }
.admin-tab.active { color: var(--admin-primary); border-bottom-color: var(--admin-primary); background: color-mix(in srgb, var(--admin-primary) 7%, transparent); }
.admin-tab-target { min-height: 44px; padding: 0 10px 0 14px; color: inherit; background: transparent; border: 0; font: inherit; cursor: pointer; }
.admin-tab-close { width: 24px; height: 28px; margin-right: 5px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 4px; color: var(--admin-subtle); background: transparent; cursor: pointer; }
.admin-tab-close:hover { color: var(--admin-danger); background: color-mix(in srgb, var(--admin-danger) 13%, transparent); }
.admin-tab-close :deep(svg) { width: 13px; height: 13px; }
.admin-tab-target:focus-visible, .admin-tab-close:focus-visible { outline: 2px solid var(--admin-primary); outline-offset: -2px; }
.admin-main-content { min-height: 0; overflow-y: auto; background: var(--admin-surface); }
.admin-shell .ann-banner { border-bottom-color: var(--admin-border); }

@media (max-width: 1180px) {
  .admin-topbar { padding: 0 12px; }
  .admin-semester-label { display: none; }
  .admin-profile-name { display: none; }
}
@media (max-width: 860px) {
  .admin-shell .sidebar { width: 72px; }
  .admin-shell .sidebar-brand { justify-content: center; padding: 0; }
  .admin-shell .brand-text,
  .admin-shell .nav-group-label,
  .admin-shell .nav-label,
  .admin-shell .nav-group-arrow,
  .admin-shell .toggle-label,
  .admin-shell .user-info,
  .admin-shell .work-block,
  .admin-shell .sidebar-beian { display: none; }
  .admin-shell .sidebar-nav { padding: 12px 10px; }
  .admin-shell .nav-item { justify-content: center; padding: 9px 0; }
  .admin-shell .nav-icon { width: 22px; }
  .admin-shell .sidebar-footer { padding: 12px 10px; align-items: center; }
  .admin-shell .theme-toggle, .admin-shell .sidebar-user { justify-content: center; }
  .admin-shell .logout-btn { display: none; }
  .admin-breadcrumb span { display: none; }
  .admin-breadcrumb strong { max-width: 120px; overflow: hidden; text-overflow: ellipsis; }
  .admin-scope-badge { max-width: 140px; overflow: hidden; text-overflow: ellipsis; }
}

@media (prefers-reduced-motion: reduce) {
  .admin-shell .sidebar, .admin-shell .nav-item, .admin-icon-btn, .admin-tab { transition: none; }
}
</style>
