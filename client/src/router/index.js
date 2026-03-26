import { createRouter, createWebHistory } from 'vue-router'
import Login from '../views/Login.vue'
import Home from '../views/Home.vue'

const routes = [
  { path: '/', redirect: '/login' },
  { path: '/login', component: Login },
  {
    path: '/home',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      const isAdmin = ['admin', 'class_committee'].includes(user.role)
      return isAdmin ? '/admin/dashboard' : '/student/welcome'
    },
  },
  {
    path: '/admin',
    component: Home,
    meta: { requiresAuth: true, requiresAdmin: true },
    children: [
      { path: '', redirect: 'dashboard' },
      { path: 'dashboard', meta: { panel: 'admin-home' } },
      { path: 'audit', meta: { panel: 'audit' } },
      { path: 'users', meta: { panel: 'users' } },
      { path: 'metrics', meta: { panel: 'metrics' } },
      { path: 'semesters', meta: { panel: 'semesters' } },
      { path: 'standards', meta: { panel: 'standards' } },
    ],
  },
  {
    path: '/student',
    component: Home,
    meta: { requiresAuth: true },
    children: [
      { path: '', redirect: 'welcome' },
      { path: 'welcome', meta: { panel: 'welcome' } },
      { path: 'submission', meta: { panel: 'submission' } },
      { path: 'applications', meta: { panel: 'applications' } },
      { path: 'simulate', meta: { panel: 'simulate' } },
      { path: 'standards', meta: { panel: 'standards' } },
    ],
  },
]

const router = createRouter({
  history: createWebHistory('/project/zongce/'),
  routes,
})

router.beforeEach((to, from, next) => {
  const token = localStorage.getItem('token')
  const user = JSON.parse(localStorage.getItem('user') || '{}')
  const isAdmin = ['admin', 'class_committee'].includes(user.role)

  // 未登录
  if (to.meta.requiresAuth && !token) {
    next('/login')
    return
  }

  // 已登录访问 /login
  if (to.path === '/login' && token) {
    next(isAdmin ? '/admin/dashboard' : '/student/welcome')
    return
  }

  // 学生访问 /admin/*
  if (to.path.startsWith('/admin') && token && !isAdmin) {
    next('/student/welcome')
    return
  }

  // 管理员访问 /student/*
  if (to.path.startsWith('/student') && token && isAdmin) {
    next('/admin/dashboard')
    return
  }

  next()
})

export default router
