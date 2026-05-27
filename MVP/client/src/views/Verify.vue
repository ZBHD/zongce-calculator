<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const route = useRoute()
const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const status = ref('loading') // loading | success | error
const message = ref('')

onMounted(async () => {
  const token = route.query.token
  if (!token) {
    status.value = 'error'
    message.value = '缺少验证参数'
    return
  }
  try {
    const { data } = await axios.get(`${API}/auth/verify?token=${token}`)
    if (data.success) {
      status.value = 'success'
      message.value = '邮箱验证成功！现在可以登录了。'
    } else {
      status.value = 'error'
      message.value = data.message || '验证失败'
    }
  } catch (e) {
    status.value = 'error'
    message.value = e.response?.data?.message || '验证链接无效或已过期'
  }
})
</script>

<template>
  <div class="verify-root">
    <div class="verify-card">
      <div v-if="status === 'loading'" class="verify-icon loading">⏳</div>
      <div v-else-if="status === 'success'" class="verify-icon success">✓</div>
      <div v-else class="verify-icon error">✗</div>

      <h2 class="verify-title">
        {{ status === 'loading' ? '正在验证...' : status === 'success' ? '验证成功' : '验证失败' }}
      </h2>
      <p class="verify-msg">{{ message }}</p>

      <button v-if="status !== 'loading'" class="verify-btn" @click="router.push('/login')">
        去登录
      </button>
    </div>
  </div>
</template>

<style scoped>
.verify-root { min-height: 100vh; display: flex; align-items: center; justify-content: center; background: var(--bg); }
.verify-card { text-align: center; padding: 60px 48px; max-width: 400px; animation: pageFadeUp 0.4s ease both; }
@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
.verify-icon { width: 64px; height: 64px; border-radius: 50%; font-size: 32px; display: flex; align-items: center; justify-content: center; margin: 0 auto 24px; color: #fff; }
.verify-icon.success { background: #4CAF50; }
.verify-icon.error { background: #C8392B; }
.verify-icon.loading { background: #999; }
.verify-title { font-size: 22px; font-weight: 700; margin-bottom: 12px; }
.verify-msg { font-size: 14px; color: var(--text-muted); line-height: 1.8; margin-bottom: 32px; }
.verify-btn { padding: 12px 48px; background: #C8392B; color: #fff; border: none; font-size: 15px; letter-spacing: 4px; cursor: pointer; }
.verify-btn:hover { background: #a82e24; }
</style>
