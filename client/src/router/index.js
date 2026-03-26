import { createRouter, createWebHistory } from 'vue-router'
import Login from '../views/Login.vue'
import Home from '../views/Home.vue'
import MobileApp from '../views/MobileApp.vue'

function isMobile() {
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.innerWidth < 768
}

const adminMeta = (panel) => ({ requiresAuth: true, requiresAdmin: true, panel })
const studentMeta = (panel) => ({ requiresAuth: true, panel })

const routes = [
  {
    path: '/',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      const isAdmin = ['admin', 'class_committee'].includes(user.role)
      if (!isAdmin && isMobile()) return '/m/home'
      return isAdmin ? '/admin/dashboard' : '/student/welcome'
    },
  },
  { path: '/login', component: Login },
  {
    path: '/home',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      const isAdmin = ['admin', 'class_committee'].includes(user.role)
      if (!isAdmin && isMobile()) return '/m/home'
      return isAdmin ? '/admin/dashboard' : '/student/welcome'
    },
  },

  // 管理员面板
  { path: '/admin/dashboard', component: Home, meta: adminMeta('admin-home') },
  { path: '/admin/audit',     component: Home, meta: adminMeta('audit') },
  { path: '/admin/users',     component: Home, meta: adminMeta('users') },
  { path: '/admin/metrics',   component: Home, meta: adminMeta('metrics') },
  { path: '/admin/semesters', component: Home, meta: adminMeta('semesters') },
  { path: '/admin/standards', component: Home, meta: adminMeta('standards') },

  // 移动端面板
  { path: '/m/home',     component: MobileApp, meta: { requiresAuth: true, mobileTab: 'home' } },
  { path: '/m/submit',   component: MobileApp, meta: { requiresAuth: true, mobileTab: 'submit' } },
  { path: '/m/apps',     component: MobileApp, meta: { requiresAuth: true, mobileTab: 'apps' } },
  { path: '/m/simulate', component: MobileApp, meta: { requiresAuth: true, mobileTab: 'simulate' } },

  // 学生面板
  { path: '/student/welcome',      component: Home, meta: studentMeta('welcome') },
  { path: '/student/submission',   component: Home, meta: studentMeta('submission') },
  { path: '/student/applications', component: Home, meta: studentMeta('applications') },
  { path: '/student/simulate',     component: Home, meta: studentMeta('simulate') },
  { path: '/student/standards',    component: Home, meta: studentMeta('standards') },
]

const router = createRouter({
  history: createWebHistory('/project/zongce/'),
  routes,
})

router.beforeEach((to, from, next) => {
  const token = localStorage.getItem('token')
  const user = JSON.parse(localStorage.getItem('user') || '{}')
  const isAdmin = ['admin', 'class_committee'].includes(user.role)
  const mobile = isMobile()

  if (to.meta.requiresAuth && !token) {
    next('/login')
    return
  }
  if (to.path === '/login' && token) {
    if (mobile && !isAdmin) { next('/m/home'); return }
    next(isAdmin ? '/admin/dashboard' : '/student/welcome')
    return
  }
  // 移动端学生访问桌面路由时重定向
  if (to.path.startsWith('/student') && token && !isAdmin && mobile) {
    next('/m/home')
    return
  }
  // 桌面端访问移动端路由时重定向
  if (to.path.startsWith('/m') && token && !mobile) {
    next(isAdmin ? '/admin/dashboard' : '/student/welcome')
    return
  }
  // 移动端管理员不走移动端路由
  if (to.path.startsWith('/m') && token && isAdmin) {
    next('/admin/dashboard')
    return
  }
  if (to.path.startsWith('/admin') && token && !isAdmin) {
    next(mobile ? '/m/home' : '/student/welcome')
    return
  }
  if (to.path.startsWith('/student') && token && isAdmin) {
    next('/admin/dashboard')
    return
  }
  if (to.meta.requiresAdmin && !isAdmin) {
    next(mobile ? '/m/home' : '/student/welcome')
    return
  }
  next()
})

export default router
