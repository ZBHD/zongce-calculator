import { createApp } from 'vue'
import './style.css'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import router from './router'
import App from './App.vue'
import axios from 'axios'
import { sanitizeStoredUser } from './utils/safeUser'

// 必须在 router 首次导航之前清理：localStorage.user 若是坏值（例如被写成字符串
// "undefined"），路由守卫里的 JSON.parse 会抛异常并中断导航，页面直接白屏。
// 全仓另有 30 余处读取该键，这一处兜底即可覆盖它们。
sanitizeStoredUser()

const app = createApp(App)
app.use(ElementPlus)
app.use(router)
// Legacy direct axios calls still receive a consistent session-expiry response.
axios.defaults.timeout = 20000
axios.defaults.withCredentials = true
axios.interceptors.request.use(config => {
  config.withCredentials = true
  const headers = config.headers || (config.headers = {})
  const authorization = headers.Authorization || headers.authorization
  if (authorization && /^Bearer\s+(?:null|undefined)$/i.test(String(authorization).trim())) {
    delete headers.Authorization
    delete headers.authorization
  }
  const method = String(config.method || '').toLowerCase()
  if (['post', 'put', 'patch', 'delete'].includes(method) && typeof document !== 'undefined') {
    const match = document.cookie.match(/(?:^|; )zongce_csrf=([^;]*)/)
    if (match) {
      config.headers = config.headers || {}
      if (!config.headers['X-CSRF-Token']) config.headers['X-CSRF-Token'] = decodeURIComponent(match[1])
    }
  }
  return config
})
axios.interceptors.response.use(
  response => response,
  error => {
    if (error?.response?.status === 401) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      window.dispatchEvent(new CustomEvent('auth:expired'))
    }
    return Promise.reject(error)
  },
)
for (const [name, comp] of Object.entries(ElementPlusIconsVue)) {
  app.component(name, comp)
}
app.mount('#app')
