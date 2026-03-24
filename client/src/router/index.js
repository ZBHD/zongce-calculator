import { createRouter, createWebHistory } from 'vue-router'
import Login from '../views/Login.vue'
import Home from '../views/Home.vue'
import Submission from '../views/Submission.vue'
import Audit from '../views/Audit.vue'
import UserManage from '../views/UserManage.vue'
import MetricsManage from '../views/MetricsManage.vue'
import SemesterManage from '../views/SemesterManage.vue'

const routes = [
  { path: '/', redirect: '/login' },
  { path: '/login', component: Login },
  {
    path: '/home',
    component: Home,
    meta: { requiresAuth: true },
  },
  {
    path: '/submission',
    component: Submission,
    meta: { requiresAuth: true },
  },
  {
    path: '/audit',
    component: Audit,
    meta: { requiresAuth: true },
  },
  {
    path: '/admin/users',
    component: UserManage,
    meta: { requiresAuth: true, requiresAdmin: true },
  },
  {
    path: '/admin/metrics',
    component: MetricsManage,
    meta: { requiresAuth: true, requiresAdmin: true },
  },
  {
    path: '/admin/semesters',
    component: SemesterManage,
    meta: { requiresAuth: true, requiresAdmin: true },
  },
]

const router = createRouter({
  history: createWebHistory('/projects/zongce/'),
  routes,
})

router.beforeEach((to, from, next) => {
  const token = localStorage.getItem('token')
  if (to.meta.requiresAuth && !token) {
    next('/login')
    return
  }
  if (to.meta.requiresAdmin) {
    const user = JSON.parse(localStorage.getItem('user') || '{}')
    if (!['admin', 'class_committee'].includes(user.role)) {
      next('/home')
      return
    }
  }
  if (to.path === '/login' && token) {
    next('/home')
  } else {
    next()
  }
})

export default router
