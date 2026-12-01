import { createRouter, createWebHistory } from 'vue-router'
import { readStoredUser } from '../utils/safeUser'

const Login = () => import('../views/Login.vue')
const Home = () => import('../views/Home.vue')
const MobileApp = () => import('../views/MobileApp.vue')

function isMobile() {
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.innerWidth < 768
}

// 各角色默认首页（桌面端）
const ROLE_HOME = {
  student:         '/student/welcome',
  class_committee: '/committee/dashboard',
  counselor:       '/counselor/dashboard',
  college_admin:   '/college/dashboard',
  school_admin:    '/school/dashboard',
  super_admin:     '/platform/dashboard',
}

// 各角色默认首页（移动端，仅前三个角色支持）
const ROLE_HOME_MOBILE = {
  student:         '/m/home',
  class_committee: '/m/committee/home',
  counselor:       '/m/counselor/home',
}

// 各角色允许访问的路由前缀
const ROLE_PREFIXES = {
  student:         ['/student', '/m/home', '/m/submit', '/m/apps', '/m/simulate'],
  class_committee: ['/committee', '/m/committee', '/m/home', '/m/submit', '/m/apps', '/m/simulate'],
  counselor:       ['/counselor', '/m/counselor', '/m/home', '/m/submit', '/m/apps', '/m/simulate'],
  college_admin:   ['/college'],
  school_admin:    ['/school'],
  super_admin:     ['/platform'],
}

const roleMeta = (role, panel) => ({ requiresAuth: true, requiredRole: role, panel })
const mobileMeta = (mobileTab) => ({ requiresAuth: true, mobileTab })

const routes = [
  // 根路径重定向
  {
    path: '/',
    redirect: () => {
      const user = readStoredUser()
      const role = user.role || 'student'
      if (isMobile() && ROLE_HOME_MOBILE[role]) return ROLE_HOME_MOBILE[role]
      return ROLE_HOME[role] || '/login'
    },
  },
  {
    path: '/home',
    redirect: () => {
      const user = readStoredUser()
      const role = user.role || 'student'
      if (isMobile() && ROLE_HOME_MOBILE[role]) return ROLE_HOME_MOBILE[role]
      return ROLE_HOME[role] || '/login'
    },
  },
  { path: '/login', component: Login },

  // ── 学生端 ──────────────────────────────────────────────
  { path: '/student/welcome',      component: Home, meta: roleMeta('student', 'welcome') },
  { path: '/student/submission',   component: Home, meta: roleMeta('student', 'submission') },
  { path: '/student/applications', component: Home, meta: roleMeta('student', 'applications') },
  { path: '/student/simulate',     component: Home, meta: roleMeta('student', 'simulate') },
  { path: '/student/standards',    component: Home, meta: roleMeta('student', 'standards') },

  // ── 班委端 ──────────────────────────────────────────────
  { path: '/committee/dashboard',    component: Home, meta: roleMeta('class_committee', 'committee-home') },
  { path: '/committee/welcome',      component: Home, meta: roleMeta('class_committee', 'committee-welcome') },
  { path: '/committee/audit',        component: Home, meta: roleMeta('class_committee', 'committee-audit') },
  { path: '/committee/submission',   component: Home, meta: roleMeta('class_committee', 'committee-submission') },
  { path: '/committee/applications', component: Home, meta: roleMeta('class_committee', 'committee-applications') },
  { path: '/committee/simulate',     component: Home, meta: roleMeta('class_committee', 'committee-simulate') },
  { path: '/committee/progress',     component: Home, meta: roleMeta('class_committee', 'committee-progress') },
  { path: '/committee/submit',       component: Home, meta: roleMeta('class_committee', 'committee-submit') },
  { path: '/committee/users',        component: Home, meta: roleMeta('class_committee', 'committee-users') },
  { path: '/committee/standards',    component: Home, meta: roleMeta('class_committee', 'committee-standards') },

  // ── 辅导员端 ────────────────────────────────────────────
  { path: '/counselor/dashboard',     component: Home, meta: roleMeta('counselor', 'counselor-home') },
  // Keep the confirmation task discoverable for bookmarks and older links;
  // desktop confirmation actions live on the counselor workbench.
  { path: '/counselor/confirm',       redirect: '/counselor/dashboard' },
  { path: '/counselor/users',         component: Home, meta: roleMeta('counselor', 'counselor-users') },
  { path: '/counselor/announcements', component: Home, meta: roleMeta('counselor', 'counselor-announcements') },

  // ── 院学工办端 ──────────────────────────────────────────
  { path: '/college/dashboard',     component: Home, meta: roleMeta('college_admin', 'college-home') },
  { path: '/college/progress',      component: Home, meta: roleMeta('college_admin', 'college-progress') },
  { path: '/college/audit',         component: Home, meta: roleMeta('college_admin', 'college-audit') },
  { path: '/college/metrics',       component: Home, meta: roleMeta('college_admin', 'college-metrics') },
  { path: '/college/users',         component: Home, meta: roleMeta('college_admin', 'college-users') },
  { path: '/college/counselor-classes', component: Home, meta: roleMeta('college_admin', 'college-counselor-classes') },
  { path: '/college/logs',          component: Home, meta: roleMeta('college_admin', 'college-logs') },
  { path: '/college/announcements', component: Home, meta: roleMeta('college_admin', 'college-announcements') },
  { path: '/college/import-history', component: Home, meta: roleMeta('college_admin', 'college-import-history') },
  { path: '/college/templates', component: Home, meta: roleMeta('college_admin', 'college-templates') },

  // ── 校学工办端 ──────────────────────────────────────────
  { path: '/school/dashboard',        component: Home, meta: roleMeta('school_admin', 'school-home') },
  { path: '/school/progress',         component: Home, meta: roleMeta('school_admin', 'school-progress') },
  { path: '/school/audit',            component: Home, meta: roleMeta('school_admin', 'school-audit') },
  { path: '/school/users',            component: Home, meta: roleMeta('school_admin', 'school-users') },
  { path: '/school/metrics',          component: Home, meta: roleMeta('school_admin', 'school-metrics') },
  { path: '/school/semesters',        component: Home, meta: roleMeta('school_admin', 'school-semesters') },
  { path: '/school/colleges',         component: Home, meta: roleMeta('school_admin', 'school-colleges') },
  { path: '/school/logs',            component: Home, meta: roleMeta('school_admin', 'school-logs') },
  { path: '/school/announcements',    component: Home, meta: roleMeta('school_admin', 'school-announcements') },
  // 辅导员/班级、导入历史、模板管理已下放院级（校级只管宏观/全校）。
  // 保留重定向而不是删掉，旧书签与浏览器历史不会落到空白页。
  { path: '/school/counselor-classes', redirect: '/school/dashboard' },
  { path: '/school/import-history',    redirect: '/school/dashboard' },
  { path: '/school/templates',         redirect: '/school/dashboard' },

  // ── 平台超级管理员端 ───────────────────────────────────
  { path: '/platform/dashboard', component: Home, meta: roleMeta('super_admin', 'platform-dashboard') },
  { path: '/platform/schools', component: Home, meta: roleMeta('super_admin', 'platform-schools') },
  { path: '/platform/registry', component: Home, meta: roleMeta('super_admin', 'platform-registry') },
  { path: '/platform/accounts', component: Home, meta: roleMeta('super_admin', 'platform-accounts') },
  { path: '/platform/audit', component: Home, meta: roleMeta('super_admin', 'platform-audit') },
  { path: '/platform/security', component: Home, meta: roleMeta('super_admin', 'platform-security') },

  // ── 移动端入口重定向 ────────────────────────────────────
  {
    path: '/m',
    redirect: () => {
      const user = readStoredUser()
      const role = user.role || ''
      if (!user.id && !localStorage.getItem('token')) return '/login'
      if (isMobile() && ROLE_HOME_MOBILE[role]) return ROLE_HOME_MOBILE[role]
      return ROLE_HOME[role] || '/login'
    },
  },

  // ── 移动端：学生 ────────────────────────────────────────
  { path: '/m/home',     component: MobileApp, meta: mobileMeta('home') },
  { path: '/m/submit',   component: MobileApp, meta: mobileMeta('submit') },
  { path: '/m/apps',     component: MobileApp, meta: mobileMeta('apps') },
  { path: '/m/simulate', component: MobileApp, meta: mobileMeta('simulate') },

  // ── 移动端：班委 ────────────────────────────────────────
  { path: '/m/committee/home',     component: MobileApp, meta: mobileMeta('committee-home') },
  { path: '/m/committee/audit',    component: MobileApp, meta: mobileMeta('committee-audit') },
  { path: '/m/committee/submit',   component: MobileApp, meta: mobileMeta('committee-submit') },
  { path: '/m/committee/progress', component: MobileApp, meta: mobileMeta('committee-progress') },
  { path: '/m/committee/simulate', component: MobileApp, meta: mobileMeta('committee-simulate') },

  // ── 移动端：辅导员 ──────────────────────────────────────
  { path: '/m/counselor/home',          component: MobileApp, meta: mobileMeta('counselor-home') },
  { path: '/m/counselor/confirm',       component: MobileApp, meta: mobileMeta('counselor-confirm') },
  { path: '/m/counselor/announcements', component: MobileApp, meta: mobileMeta('counselor-announcements') },

  // ── 兜底重定向，避免未知子路径渲染空白页 ─────────────────
  {
    path: '/:pathMatch(.*)*',
    redirect: () => {
      const user = readStoredUser()
      const role = user.role || ''
      if (!user.id && !localStorage.getItem('token')) return '/login'
      if (isMobile() && ROLE_HOME_MOBILE[role]) return ROLE_HOME_MOBILE[role]
      return ROLE_HOME[role] || '/login'
    },
  },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

router.beforeEach((to, _from, next) => {
  const token = localStorage.getItem('token')
  const user  = readStoredUser()
  const role  = user.role || ''
  // Cookie-only deployments intentionally do not expose a JWT to JS; the
  // non-sensitive user profile is the local navigation session marker.
  const hasSession = Boolean(token || user.id)
  const mobile = isMobile()

  // query 参数白名单过滤，防止不可信参数注入
  const SAFE_TABS = new Set(['pending', 'appealing', 'reviewed'])
  if (to.query.tab && !SAFE_TABS.has(to.query.tab)) {
    const cleaned = { ...to.query }
    delete cleaned.tab
    next({ path: to.path, query: cleaned, replace: true })
    return
  }

  // 未登录访问需认证路由 → 跳登录页
  if (to.meta.requiresAuth && !hasSession) {
    next('/login')
    return
  }

  // 已登录访问 /login → 跳对应首页
  if (to.path === '/login' && hasSession && role) {
    const home = (mobile && ROLE_HOME_MOBILE[role]) ? ROLE_HOME_MOBILE[role] : ROLE_HOME[role]
    if (!home) {
      // role 无法识别（如旧的 admin），清除登录状态
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      next()
      return
    }
    next(home)
    return
  }

  // 未登录则放行（/login 本身不需要 token）
  if (!hasSession) { next(); return }

  // 移动端路由无 requiredRole，单独按 ROLE_PREFIXES 校验前缀
  if (to.path.startsWith('/m') && to.meta.requiresAuth) {
    const allowedPrefixes = ROLE_PREFIXES[role] || []
    const pathOk = allowedPrefixes.some(prefix => to.path.startsWith(prefix))
    if (!pathOk) {
      const home = ROLE_HOME_MOBILE[role] || ROLE_HOME[role]
      next(home || '/login')
      return
    }
  }

  // 路由有 requiredRole 时，校验当前用户角色是否与路由前缀匹配
  if (to.meta.requiredRole) {
    const allowedPrefixes = ROLE_PREFIXES[role] || []
    const pathOk = allowedPrefixes.some(prefix => to.path.startsWith(prefix))
    if (role !== to.meta.requiredRole || !pathOk) {
      const home = (mobile && ROLE_HOME_MOBILE[role]) ? ROLE_HOME_MOBILE[role] : ROLE_HOME[role]
      if (!home) {
        localStorage.removeItem('token')
        localStorage.removeItem('user')
        next('/login')
        return
      }
      next(home)
      return
    }
  }

  // 移动端学生访问桌面学生路由 → 移动端
  if (to.path.startsWith('/student') && mobile && role === 'student') {
    next('/m/home')
    return
  }

  // 移动端班委访问桌面班委路由 → 移动端
  if (to.path.startsWith('/committee') && mobile && role === 'class_committee') {
    next('/m/committee/home')
    return
  }

  // 移动端辅导员访问桌面辅导员路由 → 移动端
  if (to.path.startsWith('/counselor') && mobile && role === 'counselor') {
    next('/m/counselor/home')
    return
  }

  // 桌面端访问移动端路由 → 桌面首页
  if (to.path.startsWith('/m') && !mobile) {
    next(ROLE_HOME[role] || '/login')
    return
  }

  // 院/校学工办不走移动端
  if (to.path.startsWith('/m') && ['college_admin', 'school_admin'].includes(role)) {
    next(ROLE_HOME[role])
    return
  }

  next()
})

export default router
