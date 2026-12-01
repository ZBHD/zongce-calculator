import axios from 'axios'

// Production is served at the domain root; keep the API same-origin by default.
const viteEnv = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : {}
export const API_BASE_URL = String(viteEnv.VITE_API_URL || '/api').replace(/\/$/, '')

export const token = () => {
  try { return localStorage.getItem('token') || '' } catch { return '' }
}

export const authHeaders = (extra = {}) => {
  const value = token()
  return value ? { ...extra, Authorization: `Bearer ${value}` } : { ...extra }
}

export const installApiInterceptors = (client) => {
  client.interceptors.request.use((config) => {
    config.headers = config.headers || {}
    config.withCredentials = true
    // Cookie-only sessions must not be shadowed by legacy "Bearer null" headers.
    const authorization = config.headers.Authorization || config.headers.authorization
    if (authorization && /^Bearer\s+(?:null|undefined)$/i.test(String(authorization).trim())) {
      delete config.headers.Authorization
      delete config.headers.authorization
    }
    if (['post', 'put', 'patch', 'delete'].includes(String(config.method || '').toLowerCase()) && typeof document !== 'undefined') {
      const match = document.cookie.match(/(?:^|; )zongce_csrf=([^;]*)/)
      if (match && !config.headers['X-CSRF-Token']) config.headers['X-CSRF-Token'] = decodeURIComponent(match[1])
    }
    const value = token()
    if (value && !config.headers.Authorization) config.headers.Authorization = `Bearer ${value}`
    return config
  })

  let handlingExpiredSession = false
  client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 && !handlingExpiredSession) {
      handlingExpiredSession = true
      try {
        localStorage.removeItem('token')
        localStorage.removeItem('user')
        window.dispatchEvent(new CustomEvent('auth:expired'))
      } finally {
        setTimeout(() => { handlingExpiredSession = false }, 0)
      }
    }
    return Promise.reject(error)
  },
  )
  return client
}

export const createApiClient = (baseURL = API_BASE_URL) => installApiInterceptors(axios.create({
  baseURL,
  timeout: 20_000,
  withCredentials: true,
  headers: { Accept: 'application/json' },
}))

export const api = createApiClient()

export const clearClientSession = () => {
  try {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    sessionStorage.removeItem('zongce-admin-tabs-school_admin')
    sessionStorage.removeItem('zongce-admin-tabs-college_admin')
    sessionStorage.removeItem('zongce-admin-tabs-super_admin')
  } catch {
    // 存储不可用时忽略
  }
}

export const logoutSession = async () => {
  try {
    await api.post('/auth/logout')
  } catch {
    // 即使网络异常或会话已过期，也必须继续清理本地状态
  } finally {
    clearClientSession()
  }
}

export default api
