<script setup>
import { ref, reactive } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'
import BeianFooter from '../components/BeianFooter.vue'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'

// 判断是班委登录还是学生登录
const loginMode = ref('committee') // 'committee' | 'student'
const loginForm = reactive({ email: '', student_id: '', password: '' })
const loading = ref(false)

// 首次登录改密
const pwdDialog = ref(false)
const pwdForm = reactive({ new_password: '', confirm_password: '' })
const pwdLoading = ref(false)
let pendingToken = null
let pendingUser = null

async function handleLogin() {
  if (loginMode.value === 'committee') {
    if (!loginForm.email || !loginForm.password) {
      ElMessage.warning('请输入邮箱和密码')
      return
    }
  } else {
    if (!loginForm.student_id || !loginForm.password) {
      ElMessage.warning('请输入学号和密码')
      return
    }
  }

  loading.value = true
  try {
    const endpoint = loginMode.value === 'committee'
      ? `${API}/auth/login`
      : `${API}/student/login`

    const payload = loginMode.value === 'committee'
      ? { email: loginForm.email, password: loginForm.password }
      : { student_id: loginForm.student_id, password: loginForm.password }

    const { data } = await axios.post(endpoint, payload)

    if (!data.success) {
      ElMessage.error(data.message || '登录失败')
      return
    }

    if (data.is_first_login) {
      pendingToken = data.token
      pendingUser = data.user
      pwdDialog.value = true
    } else {
      localStorage.setItem('token', data.token)
      localStorage.setItem('user', JSON.stringify(data.user))
      ElMessage.success('登录成功')
      const role = data.user.role
      const ROLE_HOME = { student: '/student/welcome', class_committee: '/committee/dashboard' }
      router.push(ROLE_HOME[role] || '/login')
    }
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '服务器错误')
  } finally {
    loading.value = false
  }
}

const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).*$/

function blockPaste(e) {
  e.preventDefault()
  ElMessage.warning('确认密码框不允许粘贴，请手动输入')
}

async function handleChangePassword() {
  if (!pwdForm.new_password || !pwdForm.confirm_password) {
    ElMessage.warning('请填写新密码')
    return
  }
  if (pwdForm.new_password.length < 8) {
    ElMessage.warning('密码不能少于8位')
    return
  }
  if (!pwdRegex.test(pwdForm.new_password)) {
    ElMessage.warning('密码须包含大小写字母和特殊符号')
    return
  }
  if (pwdForm.new_password !== pwdForm.confirm_password) {
    ElMessage.error('两次密码不一致')
    return
  }

  pwdLoading.value = true
  try {
    const endpoint = pendingUser.role === 'class_committee'
      ? `${API}/auth/change-password`
      : `${API}/student/change-password`

    const { data } = await axios.post(endpoint,
      { old_password: loginForm.password || 'Zongce@123', new_password: pwdForm.new_password },
      { headers: { Authorization: `Bearer ${pendingToken}` } }
    )

    const finalToken = data.token || pendingToken
    localStorage.setItem('token', finalToken)
    localStorage.setItem('user', JSON.stringify(pendingUser))
    ElMessage.success('密码已更新，欢迎使用')
    pwdDialog.value = false
    router.push(pendingUser.role === 'class_committee' ? '/class-setup' : '/student/submission')
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '修改失败')
  } finally {
    pwdLoading.value = false
  }
}
</script>

<template>
  <div class="login-root">
    <!-- 左侧装饰区 -->
    <div class="login-left">
      <!-- 网格背景 -->
      <svg class="grid-bg" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.04)" stroke-width="1"/>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid)"/>
      </svg>

      <!-- 红色装饰块 -->
      <div class="deco-rect deco-rect-1"></div>
      <div class="deco-rect deco-rect-2"></div>

      <div class="left-inner">
        <!-- Logo -->
        <div class="brand-logo-wrap">
          <svg viewBox="0 0 44 44" width="44" height="44" xmlns="http://www.w3.org/2000/svg">
            <rect width="44" height="44" fill="#C8392B"/>
            <line x1="12" y1="13" x2="32" y2="13" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="31" y1="13" x2="13" y2="31" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
            <line x1="12" y1="31" x2="32" y2="31" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>
            <rect x="25" y="23" width="8" height="8" rx="1.2" fill="none" stroke="#fff" stroke-width="1.8"/>
            <line x1="29" y1="25.5" x2="29" y2="28.5" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>
            <line x1="26.5" y1="27" x2="31.5" y2="27" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>
          </svg>
        </div>

        <h1 class="brand-title">综测智评平台</h1>
        <p class="brand-sub">社区版 · 多租户独立管理</p>

        <div class="feature-list">
          <div class="feature-item">
            <span class="feature-dot"></span>
            <span>班委注册即用 · Excel批量导入学生</span>
          </div>
          <div class="feature-item">
            <span class="feature-dot"></span>
            <span>在线申报 · 一站式提交成果材料</span>
          </div>
          <div class="feature-item">
            <span class="feature-dot"></span>
            <span>数据隔离 · 每班独立数据库</span>
          </div>
        </div>
      </div>

      <div class="year-badge">2026 · v1.0.0</div>
    </div>

    <!-- 右侧登录区 -->
    <div class="login-right">
      <div class="login-box">
        <div class="login-header">
          <span class="login-label">账号登录</span>
          <div class="login-divider"></div>
        </div>

        <!-- 登录模式切换 -->
        <div class="mode-switch">
          <button :class="['mode-btn', { active: loginMode === 'committee' }]" @click="loginMode = 'committee'">班委登录</button>
          <button :class="['mode-btn', { active: loginMode === 'student' }]" @click="loginMode = 'student'">学生登录</button>
        </div>

        <!-- 班委登录表单 -->
        <div v-if="loginMode === 'committee'">
          <div class="field-group">
            <label class="field-label">邮箱</label>
            <input v-model="loginForm.email" class="field-input" placeholder="请输入邮箱" @keyup.enter="handleLogin" />
          </div>
          <div class="field-group">
            <label class="field-label">密码</label>
            <input v-model="loginForm.password" class="field-input" type="password" placeholder="请输入密码" @keyup.enter="handleLogin" />
          </div>
        </div>

        <!-- 学生登录表单 -->
        <div v-else>
          <div class="field-group">
            <label class="field-label">学号</label>
            <input v-model="loginForm.student_id" class="field-input" placeholder="请输入学号" @keyup.enter="handleLogin" />
          </div>
          <div class="field-group">
            <label class="field-label">密码</label>
            <input v-model="loginForm.password" class="field-input" type="password" placeholder="请输入密码" @keyup.enter="handleLogin" />
          </div>
        </div>

        <button class="login-btn" :class="{ loading }" :disabled="loading" @click="handleLogin">
          <span v-if="!loading">登 录</span>
          <span v-else class="btn-loading">···</span>
        </button>

        <div class="login-footer">
          <span v-if="loginMode === 'committee'" class="footer-link" @click="router.push('/register')">还没有账号？立即注册</span>
          <span v-else class="footer-link" @click="router.push('/register')">还没有账号？班委注册</span>
        </div>
      </div>
      <BeianFooter class="login-beian" />
    </div>

    <!-- 首次登录改密弹窗 -->
    <div v-if="pwdDialog" class="modal-mask">
      <div class="modal-box">
        <div class="modal-title">首次登录 · 请修改密码</div>
        <p class="modal-desc">为保障账号安全，请设置一个包含大小写字母及特殊符号的密码（≥8位）</p>

        <div class="field-group">
          <label class="field-label">新密码</label>
          <input v-model="pwdForm.new_password" class="field-input" type="password" placeholder="至少8位，含大小写和特殊符号" />
        </div>
        <div class="field-group">
          <label class="field-label">确认密码</label>
          <input
            v-model="pwdForm.confirm_password"
            class="field-input"
            type="password"
            placeholder="请手动输入（不可粘贴）"
            @paste.prevent="blockPaste"
          />
        </div>

        <button class="login-btn" :class="{ loading: pwdLoading }" :disabled="pwdLoading" @click="handleChangePassword">
          <span v-if="!pwdLoading">确认修改并进入系统</span>
          <span v-else class="btn-loading">···</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');

* { box-sizing: border-box; margin: 0; padding: 0; }

.login-root {
  display: flex;
  min-height: 100vh;
  background: var(--bg);
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.login-beian {
  position: absolute;
  bottom: 20px;
  left: 0;
  right: 0;
}

/* ── 左侧 ── */
.login-left {
  width: 44%;
  background: #111111;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 56px 60px;
  position: relative;
  overflow: hidden;
}

.grid-bg {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.deco-rect {
  position: absolute;
  pointer-events: none;
}
.deco-rect-1 {
  width: 3px;
  top: 0;
  bottom: 0;
  right: 0;
  background: linear-gradient(to bottom, transparent, #C8392B 30%, #C8392B 70%, transparent);
  opacity: 0.6;
}
.deco-rect-2 {
  width: 80px;
  height: 80px;
  border: 1px solid rgba(200,57,43,0.2);
  bottom: 120px;
  right: 60px;
  transform: rotate(15deg);
}

.left-inner {
  position: relative;
  z-index: 1;
  animation: fadeUp 0.6s ease both;
}
@keyframes fadeUp {
  from { opacity: 0; transform: translateY(20px); }
  to   { opacity: 1; transform: translateY(0); }
}

.brand-logo-wrap {
  margin-bottom: 32px;
}

.brand-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 32px;
  font-weight: 700;
  color: #FAFAF8;
  line-height: 1.25;
  letter-spacing: 3px;
  margin-bottom: 10px;
}

.brand-sub {
  font-size: 12px;
  color: rgba(250,250,248,0.35);
  letter-spacing: 3px;
  margin-bottom: 48px;
}

.feature-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.feature-item {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
  color: rgba(250,250,248,0.5);
  letter-spacing: 0.5px;
  animation: fadeUp 0.6s ease both;
}
.feature-item:nth-child(1) { animation-delay: 0.1s; }
.feature-item:nth-child(2) { animation-delay: 0.2s; }
.feature-item:nth-child(3) { animation-delay: 0.3s; }
.feature-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #C8392B;
  flex-shrink: 0;
}

.year-badge {
  position: relative;
  z-index: 1;
  font-family: 'Noto Serif SC', serif;
  font-size: 11px;
  color: rgba(250,250,248,0.22);
  letter-spacing: 3px;
}

/* ── 右侧 ── */
.login-right {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 48px 40px;
  background: var(--bg);
  position: relative;
  animation: fadeIn 0.5s ease 0.15s both;
}
@keyframes fadeIn {
  from { opacity: 0; }
  to   { opacity: 1; }
}

.login-box {
  width: 100%;
  max-width: 360px;
}

.login-header {
  margin-bottom: 40px;
}
.login-label {
  font-family: 'Noto Serif SC', serif;
  font-size: 26px;
  font-weight: 700;
  color: var(--text);
  letter-spacing: 2px;
  display: block;
  margin-bottom: 16px;
}
.login-divider {
  height: 2px;
  width: 32px;
  background: #C8392B;
}

.mode-switch {
  display: flex;
  gap: 0;
  margin-bottom: 28px;
  border: 1px solid var(--border, #E0E0DC);
  border-radius: 4px;
  overflow: hidden;
}
.mode-btn {
  flex: 1;
  padding: 10px;
  border: none;
  background: transparent;
  font-size: 13px;
  cursor: pointer;
  color: var(--text-muted, #999);
  transition: all 0.2s;
}
.mode-btn.active {
  background: #C8392B;
  color: #fff;
}

.field-group {
  margin-bottom: 24px;
}
.field-label {
  display: block;
  font-size: 10px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-muted, #999);
  margin-bottom: 8px;
}
.field-input {
  width: 100%;
  padding: 12px 0;
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--border, #E0E0DC);
  font-size: 15px;
  color: var(--text);
  font-family: inherit;
  outline: none;
  transition: border-color 0.2s;
  border-radius: 0;
}
.field-input::placeholder { color: var(--text-faint, #BEBEBB); font-size: 13px; }
.field-input:focus { border-bottom-color: #C8392B; }

.login-btn {
  width: 100%;
  margin-top: 40px;
  padding: 14px;
  background: #C8392B;
  color: #fff;
  border: none;
  font-family: 'Noto Serif SC', serif;
  font-size: 15px;
  letter-spacing: 6px;
  cursor: pointer;
  transition: background 0.2s, transform 0.1s;
}
.login-btn:hover:not(:disabled) { background: #a82e24; transform: translateY(-1px); }
.login-btn:active:not(:disabled) { transform: translateY(0); }
.login-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-loading { display: inline-block; animation: pulse 1s infinite; }
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

.login-footer {
  text-align: center;
  margin-top: 20px;
}
.footer-link {
  font-size: 13px;
  color: var(--text-muted, #999);
  cursor: pointer;
  transition: color 0.2s;
}
.footer-link:hover { color: #C8392B; }

/* ── 弹窗 ── */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(6px);
}
.modal-box {
  background: var(--bg);
  width: 440px;
  padding: 52px;
  border-left: 3px solid #C8392B;
  animation: fadeUp 0.25s ease;
}
.modal-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 20px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 12px;
}
.modal-desc {
  font-size: 13px;
  color: var(--text-muted, #999);
  line-height: 1.8;
  margin-bottom: 36px;
}

@media (max-width: 768px) {
  .login-left { display: none; }
  .login-right { padding: 40px 28px; }
}
</style>
