<script setup>
import { reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'
import BeianFooter from '../components/BeianFooter.vue'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const form = reactive({ name: '', email: '', password: '', confirm_password: '', school: '' })
const loading = ref(false)
const done = ref(false)

const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).*$/

async function handleRegister() {
  if (!form.name || !form.email || !form.password || !form.school) {
    ElMessage.warning('请填写完整信息')
    return
  }
  if (form.password.length < 8) {
    ElMessage.warning('密码不能少于8位')
    return
  }
  if (!pwdRegex.test(form.password)) {
    ElMessage.warning('密码须包含大小写字母和特殊符号')
    return
  }
  if (form.password !== form.confirm_password) {
    ElMessage.error('两次密码不一致')
    return
  }

  loading.value = true
  try {
    const { data } = await axios.post(`${API}/auth/register`, {
      name: form.name,
      email: form.email,
      password: form.password,
      school: form.school,
    })
    if (data.success) {
      done.value = true
    } else {
      ElMessage.error(data.message || '注册失败')
    }
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '注册失败')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="register-root">
    <div class="login-left">
      <svg class="grid-bg" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
        <defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="1"/></pattern></defs>
        <rect width="100%" height="100%" fill="url(#grid)"/>
      </svg>
      <div class="deco-rect deco-rect-1"></div>
      <div class="left-inner">
        <h1 class="brand-title">综测智评平台</h1>
        <p class="brand-sub">班委注册 · 即刻开始管理</p>
        <div class="feature-list">
          <div class="feature-item"><span class="feature-dot"></span><span>免费注册 · 独立数据库</span></div>
          <div class="feature-item"><span class="feature-dot"></span><span>Excel 导入 · 批量管理学生</span></div>
          <div class="feature-item"><span class="feature-dot"></span><span>自定义指标 · 灵活配置</span></div>
        </div>
      </div>
      <div class="year-badge">2026 · v1.0.0</div>
    </div>

    <div class="login-right">
      <div class="login-box" v-if="!done">
        <div class="login-header">
          <span class="login-label">班委注册</span>
          <div class="login-divider"></div>
        </div>

        <div class="field-group">
          <label class="field-label">姓名</label>
          <input v-model="form.name" class="field-input" placeholder="请输入您的姓名" />
        </div>
        <div class="field-group">
          <label class="field-label">学校</label>
          <input v-model="form.school" class="field-input" placeholder="请输入学校名称" />
        </div>
        <div class="field-group">
          <label class="field-label">邮箱</label>
          <input v-model="form.email" class="field-input" placeholder="用于接收验证邮件" />
        </div>
        <div class="field-group">
          <label class="field-label">密码</label>
          <input v-model="form.password" class="field-input" type="password" placeholder="至少8位，含大小写和特殊符号" />
        </div>
        <div class="field-group">
          <label class="field-label">确认密码</label>
          <input v-model="form.confirm_password" class="field-input" type="password" placeholder="请再次输入密码" />
        </div>

        <button class="login-btn" :class="{ loading }" :disabled="loading" @click="handleRegister">
          <span v-if="!loading">注 册</span>
          <span v-else class="btn-loading">···</span>
        </button>

        <div class="login-footer">
          <span class="footer-link" @click="router.push('/login')">已有账号？去登录</span>
        </div>
      </div>

      <!-- 注册成功 -->
      <div class="login-box" v-else>
        <div class="success-icon">✓</div>
        <h2 class="success-title">注册成功</h2>
        <p class="success-desc">验证邮件已发送到 <strong>{{ form.email }}</strong>，请查收并点击链接完成验证后再登录。</p>
        <button class="login-btn" @click="router.push('/login')">去登录</button>
      </div>
      <BeianFooter />
    </div>
  </div>
</template>

<style scoped>
.register-root { display: flex; min-height: 100vh; background: var(--bg); }
.login-left { width: 44%; background: #111; display: flex; flex-direction: column; justify-content: space-between; padding: 56px 60px; position: relative; overflow: hidden; }
.grid-bg { position: absolute; inset: 0; pointer-events: none; }
.deco-rect { position: absolute; pointer-events: none; }
.deco-rect-1 { width: 3px; top: 0; bottom: 0; right: 0; background: linear-gradient(to bottom, transparent, #C8392B 30%, #C8392B 70%, transparent); opacity: 0.6; }
.left-inner { position: relative; z-index: 1; animation: pageFadeUp 0.6s ease both; }
.brand-title { font-size: 32px; font-weight: 700; color: #FAFAF8; letter-spacing: 3px; margin-bottom: 10px; }
.brand-sub { font-size: 13px; color: rgba(250,250,248,0.35); letter-spacing: 2px; margin-bottom: 48px; }
.feature-list { display: flex; flex-direction: column; gap: 16px; }
.feature-item { display: flex; align-items: center; gap: 12px; font-size: 13px; color: rgba(250,250,248,0.5); animation: pageFadeUp 0.6s ease both; }
.feature-item:nth-child(1) { animation-delay: 0.1s; }
.feature-item:nth-child(2) { animation-delay: 0.2s; }
.feature-item:nth-child(3) { animation-delay: 0.3s; }
.feature-dot { width: 4px; height: 4px; border-radius: 50%; background: #C8392B; flex-shrink: 0; }
.year-badge { position: relative; z-index: 1; font-size: 11px; color: rgba(250,250,248,0.22); letter-spacing: 3px; }

.login-right { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 48px; background: var(--bg); animation: fadeIn 0.5s ease 0.15s both; }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
.login-box { width: 100%; max-width: 360px; }
.login-header { margin-bottom: 32px; }
.login-label { font-size: 26px; font-weight: 700; color: var(--text); letter-spacing: 2px; display: block; margin-bottom: 16px; }
.login-divider { height: 2px; width: 32px; background: #C8392B; }
.field-group { margin-bottom: 20px; }
.field-label { display: block; font-size: 10px; letter-spacing: 3px; text-transform: uppercase; color: var(--text-muted); margin-bottom: 8px; }
.field-input { width: 100%; padding: 12px 0; background: transparent; border: none; border-bottom: 1px solid var(--border); font-size: 15px; color: var(--text); outline: none; transition: border-color 0.2s; }
.field-input::placeholder { color: var(--text-faint); font-size: 13px; }
.field-input:focus { border-bottom-color: #C8392B; }
.login-btn { width: 100%; margin-top: 32px; padding: 14px; background: #C8392B; color: #fff; border: none; font-size: 15px; letter-spacing: 6px; cursor: pointer; transition: background 0.2s; }
.login-btn:hover:not(:disabled) { background: #a82e24; }
.login-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-loading { display: inline-block; animation: pulse 1s infinite; }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
.login-footer { text-align: center; margin-top: 20px; }
.footer-link { font-size: 13px; color: var(--text-muted); cursor: pointer; }
.footer-link:hover { color: #C8392B; }

.success-icon { width: 64px; height: 64px; border-radius: 50%; background: #C8392B; color: #fff; font-size: 32px; display: flex; align-items: center; justify-content: center; margin-bottom: 24px; }
.success-title { font-size: 22px; font-weight: 700; margin-bottom: 12px; }
.success-desc { font-size: 14px; color: var(--text-muted); line-height: 1.8; margin-bottom: 32px; }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
@media (max-width: 768px) { .login-left { display: none; } .login-right { padding: 40px 28px; } }
</style>
