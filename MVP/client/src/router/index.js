import { createRouter, createWebHistory } from 'vue-router'

const Login = () => import('../views/Login.vue')
const Register = () => import('../views/Register.vue')
const Verify = () => import('../views/Verify.vue')
const ClassSetup = () => import('../views/ClassSetup.vue')
const Home = () => import('../views/Home.vue')
const UserManage = () => import('../views/UserManage.vue')
const Audit = () => import('../views/Audit.vue')
const Submission = () => import('../views/Submission.vue')
const MyApps = () => import('../views/MyApps.vue')
const MetricsManage = () => import('../views/MetricsManage.vue')
const SemesterManage = () => import('../views/SemesterManage.vue')

const routes = [
  { path: '/', redirect: '/login' },
  { path: '/login', component: Login },
  { path: '/register', component: Register },
  { path: '/verify', component: Verify },
  { path: '/class-setup', component: ClassSetup, meta: { requiresAuth: true } },
  // 班委端
  { path: '/home', component: Home, meta: { requiresAuth: true } },
  { path: '/users', component: UserManage, meta: { requiresAuth: true } },
  { path: '/audit', component: Audit, meta: { requiresAuth: true } },
  { path: '/metrics', component: MetricsManage, meta: { requiresAuth: true } },
  { path: '/semesters', component: SemesterManage, meta: { requiresAuth: true } },
  // 学生端
  { path: '/submit', component: Submission, meta: { requiresAuth: true } },
  { path: '/my-apps', component: MyApps, meta: { requiresAuth: true } },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach((to, from, next) => {
  if (to.meta.requiresAuth) {
    const token = localStorage.getItem('token')
    if (!token) return next('/login')

    // 班委首次登录必须设置班级
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    if (user.role === 'committee' && user.is_first_login && to.path !== '/class-setup') {
      return next('/class-setup')
    }
  }
  next()
})

export default router
