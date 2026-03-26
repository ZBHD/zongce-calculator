import { createRouter, createWebHistory } from 'vue-router'
import Login from '../views/Login.vue'
import Home from '../views/Home.vue'

const adminMeta = (panel) => ({ requiresAuth: true, requiresAdmin: true, panel })
const studentMeta = (panel) => ({ requiresAuth: true, panel })

const routes = [
  {
    path: '/',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      return ['admin', 'class_committee'].includes(user.role) ? '/admin/dashboard' : '/student/welcome'
    },
  },
  { path: '/login', component: Login },
  {
    path: '/home',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      return ['admin', 'class_committee'].includes(user.role) ? '/admin/dashboard' : '/student/welcome'
    },
  },

  // 管理员面板
  { path: '/admin/dashboard', component: Home, meta: adminMeta('admin-home') },
  { path: '/admin/audit',     component: Home, meta: adminMeta('audit') },
  { path: '/admin/users',     component: Home, meta: adminMeta('users') },
  { path: '/admin/metrics',   component: Home, meta: adminMeta('metrics') },
  { path: '/admin/semesters', component: Home, meta: adminMeta('semesters') },
  { path: '/admin/standards', component: Home, meta: adminMeta('standards') },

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

  if (to.meta.requiresAuth && !token) {
    next('/login')
    return
  }
  if (to.path === '/login' && token) {
    next(isAdmin ? '/admin/dashboard' : '/student/welcome')
    return
  }
  if (to.path.startsWith('/admin') && token && !isAdmin) {
    next('/student/welcome')
    return
  }
  if (to.path.startsWith('/student') && token && isAdmin) {
    next('/admin/dashboard')
    return
  }
  if (to.meta.requiresAdmin && !isAdmin) {
    next('/student/welcome')
    return
  }
  next()
})

export default router
