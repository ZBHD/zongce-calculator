<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const className = ref('')
const loading = ref(false)

async function handleSetup() {
  if (!className.value.trim()) {
    ElMessage.warning('请输入班级名称')
    return
  }
  loading.value = true
  try {
    const token = localStorage.getItem('token')
    const { data } = await axios.post(`${API}/auth/setup-class`,
      { class_name: className.value.trim() },
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (data.success) {
      if (data.token) localStorage.setItem('token', data.token)
      const user = JSON.parse(localStorage.getItem('user') || '{}')
      user.class_name = className.value.trim()
      user.is_first_login = false
      localStorage.setItem('user', JSON.stringify(user))
      ElMessage.success('班级设置成功')
      router.push('/home')
    } else {
      ElMessage.error(data.message || '设置失败')
    }
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '设置失败')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="setup-root">
    <div class="setup-card">
      <h2 class="setup-title">设置班级</h2>
      <p class="setup-desc">请输入您管理的班级名称，设置后不可修改。</p>
      <div class="field-group">
        <label class="field-label">班级名称</label>
        <input v-model="className" class="field-input" placeholder="例如：2024级计算机1班" @keyup.enter="handleSetup" />
      </div>
      <button class="setup-btn" :class="{ loading }" :disabled="loading" @click="handleSetup">
        <span v-if="!loading">确认设置</span>
        <span v-else class="btn-loading">···</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.setup-root { min-height: 100vh; display: flex; align-items: center; justify-content: center; background: var(--bg); }
.setup-card { width: 100%; max-width: 420px; padding: 52px; border-left: 3px solid #C8392B; animation: pageFadeUp 0.4s ease both; }
@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
.setup-title { font-size: 22px; font-weight: 700; margin-bottom: 12px; }
.setup-desc { font-size: 13px; color: var(--text-muted); line-height: 1.8; margin-bottom: 36px; }
.field-group { margin-bottom: 24px; }
.field-label { display: block; font-size: 10px; letter-spacing: 3px; text-transform: uppercase; color: var(--text-muted); margin-bottom: 8px; }
.field-input { width: 100%; padding: 12px 0; background: transparent; border: none; border-bottom: 1px solid var(--border); font-size: 15px; color: var(--text); outline: none; transition: border-color 0.2s; }
.field-input::placeholder { color: var(--text-faint); font-size: 13px; }
.field-input:focus { border-bottom-color: #C8392B; }
.setup-btn { width: 100%; margin-top: 32px; padding: 14px; background: #C8392B; color: #fff; border: none; font-size: 15px; letter-spacing: 6px; cursor: pointer; transition: background 0.2s; }
.setup-btn:hover:not(:disabled) { background: #a82e24; }
.setup-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-loading { display: inline-block; animation: pulse 1s infinite; }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
</style>
