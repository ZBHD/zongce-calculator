import { createRouter, createWebHistory } from 'vue-router'

const Login = () => import('../views/Login.vue')
const Register = () => import('../views/Register.vue')
const Verify = () => import('../views/Verify.vue')
const ClassSetup = () => import('../views/ClassSetup.vue')
const Home = () => import('../views/Home.vue')

const ROLE_HOME = {
  student: '/student/welcome',
  class_committee: '/committee/dashboard',
}

const routes = [
  {
    path: '/',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      return ROLE_HOME[user.role] || '/login'
    },
  },
  {
    path: '/home',
    redirect: () => {
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      return ROLE_HOME[user.role] || '/login'
    },
  },
  { path: '/login', component: Login },
  { path: '/register', component: Register },
  { path: '/verify', component: Verify },
  { path: '/class-setup', component: ClassSetup, meta: { requiresAuth: true } },

  // 班委端
  { path: '/committee/dashboard', component: Home, meta: { requiresAuth: true, panel: 'committee-home' } },
  { path: '/committee/audit', component: Home, meta: { requiresAuth: true, panel: 'committee-audit' } },
  { path: '/committee/users', component: Home, meta: { requiresAuth: true, panel: 'committee-users' } },
  { path: '/committee/metrics', component: Home, meta: { requiresAuth: true, panel: 'committee-metrics' } },
  { path: '/committee/semesters', component: Home, meta: { requiresAuth: true, panel: 'committee-semesters' } },
  { path: '/committee/standards', component: Home, meta: { requiresAuth: true, panel: 'committee-standards' } },
  { path: '/committee/progress', component: Home, meta: { requiresAuth: true, panel: 'committee-progress' } },
  { path: '/committee/welcome', component: Home, meta: { requiresAuth: true, panel: 'committee-welcome' } },
  { path: '/committee/submission', component: Home, meta: { requiresAuth: true, panel: 'committee-submission' } },
  { path: '/committee/applications', component: Home, meta: { requiresAuth: true, panel: 'committee-applications' } },
  { path: '/committee/simulate', component: Home, meta: { requiresAuth: true, panel: 'committee-simulate' } },

  // 学生端
  { path: '/student/welcome', component: Home, meta: { requiresAuth: true, panel: 'welcome' } },
  { path: '/student/submission', component: Home, meta: { requiresAuth: true, panel: 'submission' } },
  { path: '/student/applications', component: Home, meta: { requiresAuth: true, panel: 'applications' } },
  { path: '/student/simulate', component: Home, meta: { requiresAuth: true, panel: 'simulate' } },
  { path: '/student/standards', component: Home, meta: { requiresAuth: true, panel: 'standards' } },
]

const router = createRouter({
  history: createWebHistory('/zongceMVP/'),
  routes,
})

router.beforeEach((to, _from, next) => {
  const token = localStorage.getItem('token')
  const user = JSON.parse(localStorage.getItem('user') || '{}')
  const role = user.role || ''

  if (to.meta.requiresAuth && !token) {
    next('/login')
    return
  }

  if (to.path === '/login' && token && role) {
    next(ROLE_HOME[role] || '/login')
    return
  }

  // 首次登录班委必须先完成班级设置
  if (token && user.role === 'class_committee' && user.is_first_login && to.path !== '/class-setup') {
    next('/class-setup')
    return
  }

  // 已完成班级设置的班委不能再访问 /class-setup
  if (to.path === '/class-setup' && token) {
    if (user.role === 'class_committee' && !user.is_first_login) {
      next(ROLE_HOME[role] || '/login')
      return
    }
  }

  next()
})

export default router
