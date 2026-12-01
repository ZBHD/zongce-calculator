<script setup>
import { ref, reactive } from 'vue'
import { writeStoredUser } from '../utils/safeUser'
import BeianFooter from '../components/BeianFooter.vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import api from '../services/apiClient'

const router = useRouter()
const loginForm = reactive({ student_id: '', password: '' })
const loading = ref(false)

const pwdDialog = ref(false)
const pwdForm = reactive({ new_password: '', confirm_password: '' })
const pwdLoading = ref(false)
const newPasswordInput = ref(null)
let pendingToken = null
let pendingUser = null

async function handleLogin() {
  if (!loginForm.student_id || !loginForm.password) {
    ElMessage.warning('请输入学号和密码')
    return
  }
  loading.value = true
  try {
    // Prevent a previous account's bearer token from shadowing the new cookie session.
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    const { data } = await api.post('/auth/login', {
      student_id: loginForm.student_id,
      password: loginForm.password,
    })
    if (!data.success) {
      ElMessage.error(data.message || '登录失败')
      return
    }
    if (data.is_first_login) {
      pendingToken = data.token
      pendingUser = data.user
      pwdDialog.value = true
      requestAnimationFrame(() => newPasswordInput.value?.focus())
    } else {
      if (data.token) localStorage.setItem('token', data.token)
      else localStorage.removeItem('token')
      writeStoredUser(data.user)
      ElMessage.success('登录成功')
      const role = data.user.role
      const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.innerWidth < 768
      const ROLE_HOME_MOBILE = { student: '/m/home', class_committee: '/m/committee/home', counselor: '/m/counselor/home' }
      const ROLE_HOME = { student: '/student/welcome', class_committee: '/committee/dashboard', counselor: '/counselor/dashboard', college_admin: '/college/dashboard', school_admin: '/school/dashboard', super_admin: '/platform/dashboard' }
      if (isMobile && ROLE_HOME_MOBILE[role]) { router.push(ROLE_HOME_MOBILE[role]); return }
      router.push(ROLE_HOME[role] || '/student/welcome')
    }
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '服务器错误，请检查后端是否启动')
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
    const authHeader = pendingToken ? { Authorization: `Bearer ${pendingToken}` } : {}
    const cpRes = await api.post('/auth/change-password',
      { old_password: loginForm.password, new_password: pwdForm.new_password },
      { headers: authHeader }
    )
    const finalToken = cpRes.data?.token || pendingToken
    if (finalToken) localStorage.setItem('token', finalToken)
    else localStorage.removeItem('token')
    writeStoredUser(pendingUser)
    ElMessage.success('密码已更新，欢迎使用')
    pwdDialog.value = false
    const role = pendingUser.role
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.innerWidth < 768
    const ROLE_HOME_MOBILE = { student: '/m/home', class_committee: '/m/committee/home', counselor: '/m/counselor/home' }
    const ROLE_HOME = { student: '/student/welcome', class_committee: '/committee/dashboard', counselor: '/counselor/dashboard', college_admin: '/college/dashboard', school_admin: '/school/dashboard', super_admin: '/platform/dashboard' }
    if (isMobile && ROLE_HOME_MOBILE[role]) { router.push(ROLE_HOME_MOBILE[role]); return }
    router.push(ROLE_HOME[role] || '/student/welcome')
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
        <p class="brand-sub">邯郸学院 · 信息工程学院</p>

        <div class="feature-list">
          <div class="feature-item">
            <span class="feature-dot"></span>
            <span>在线申报 · 一站式提交成果材料</span>
          </div>
          <div class="feature-item">
            <span class="feature-dot"></span>
            <span>实时计算 · 自动核算综测总分</span>
          </div>
          <div class="feature-item">
            <span class="feature-dot"></span>
            <span>冲刺模拟 · 预估综测排名目标</span>
          </div>
        </div>
      </div>

      <div class="year-badge">2026 · v1.7.0</div>
    </div>

    <!-- 右侧登录区 -->
    <div class="login-right">
      <div class="login-box">
        <div class="login-header">
          <span class="login-label">账号登录</span>
          <div class="login-divider"></div>
        </div>

        <form @submit.prevent="handleLogin">
        <div class="field-group">
          <label class="field-label">学号</label>
          <input
            v-model="loginForm.student_id"
            class="field-input"
            autocomplete="username"
            inputmode="numeric"
            aria-label="学号"
            placeholder="请输入学号"
          />
        </div>

        <div class="field-group">
          <label class="field-label">密码</label>
          <input
            v-model="loginForm.password"
            class="field-input"
            type="password"
            autocomplete="current-password"
            aria-label="密码"
            placeholder="请输入密码"
          />
        </div>

        <button
          type="submit"
          class="login-btn"
          :class="{ loading }"
          :disabled="loading"
        >
          <span v-if="!loading">登 录</span>
          <span v-else class="btn-loading">···</span>
        </button>
        </form>

      </div>
      <BeianFooter class="login-beian" />
    </div>

    <!-- 首次登录改密弹窗 -->
    <div v-if="pwdDialog" class="modal-mask" role="presentation">
      <div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="pwd-dialog-title">
        <div id="pwd-dialog-title" class="modal-title">首次登录 · 请修改密码</div>
        <p class="modal-desc">为保障账号安全，请设置一个包含大小写字母及特殊符号的密码（≥8位）</p>

        <div class="field-group">
          <label class="field-label">新密码</label>
          <input ref="newPasswordInput" v-model="pwdForm.new_password" class="field-input" type="password" autocomplete="new-password" aria-label="新密码" placeholder="至少8位，含大小写和特殊符号" />
        </div>
        <div class="field-group">
          <label class="field-label">确认密码</label>
          <input
            v-model="pwdForm.confirm_password"
            class="field-input"
            type="password"
            autocomplete="new-password"
            aria-label="确认密码"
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
  padding-bottom: env(safe-area-inset-bottom);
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
  color: rgba(250,250,248,0.68);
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
  color: rgba(250,250,248,0.78);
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
  color: rgba(250,250,248,0.5);
  letter-spacing: 3px;
}

/* ── 右侧 ── */
.login-right {
  flex: 1;
  min-width: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: max(60px, env(safe-area-inset-top)) 48px max(40px, env(safe-area-inset-bottom));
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

.login-hint {
  margin-top: 16px;
  font-size: 11px;
  color: var(--text-faint, #BEBEBB);
  text-align: center;
  letter-spacing: 0.5px;
}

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
      max-width: calc(100vw - 32px);
      padding: 52px;
  border-top: 2px solid #C8392B;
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
    .login-right { padding: 40px 28px; min-width: 0; width: auto; flex: 1 1 0; overflow-x: hidden; }
    .login-box { max-width: 100%; min-width: 0; }
      .modal-box { padding: 28px; max-height: calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 32px); overflow-y: auto; }
    }
</style>
