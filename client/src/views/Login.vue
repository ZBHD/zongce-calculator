<script setup>
import { ref, reactive } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'

const loginForm = reactive({ student_id: '', password: '' })
const loading = ref(false)

const pwdDialog = ref(false)
const pwdForm = reactive({ new_password: '', confirm_password: '' })
const pwdLoading = ref(false)
let pendingUserId = null
let pendingToken = null
let pendingUser = null

async function handleLogin() {
  if (!loginForm.student_id || !loginForm.password) {
    ElMessage.warning('请输入学号和密码')
    return
  }
  loading.value = true
  try {
    const { data } = await axios.post(`${API}/auth/login`, {
      student_id: loginForm.student_id,
      password: loginForm.password,
    })
    if (!data.success) {
      ElMessage.error(data.message || '登录失败')
      return
    }
    if (data.is_first_login) {
      pendingUserId = data.user.id
      pendingToken = data.token
      pendingUser = data.user
      pwdDialog.value = true
    } else {
      localStorage.setItem('token', data.token)
      localStorage.setItem('user', JSON.stringify(data.user))
      ElMessage.success('登录成功')
      router.push('/home')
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
    await axios.post(`${API}/auth/change-password`,
      { user_id: pendingUserId, new_password: pwdForm.new_password },
      { headers: { Authorization: `Bearer ${pendingToken}` } }
    )
    localStorage.setItem('token', pendingToken)
    localStorage.setItem('user', JSON.stringify(pendingUser))
    ElMessage.success('密码已更新，欢迎使用')
    pwdDialog.value = false
    router.push('/home')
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
      <div class="left-inner">
        <div class="brand-mark">综测</div>
        <h1 class="brand-title">综合测评系统</h1>
        <p class="brand-sub">邯郸学院 · 信息工程学院</p>
        <div class="deco-line"></div>
        <p class="brand-desc">学业成绩、思想素质、体美劳育<br/>一站式综测评分与申报管理平台</p>
      </div>
      <div class="year-badge">2026 · v0.0.1</div>
    </div>

    <!-- 右侧登录区 -->
    <div class="login-right">
      <div class="login-box">
        <div class="login-header">
          <span class="login-label">学生登录</span>
          <div class="login-divider"></div>
        </div>

        <div class="field-group">
          <label class="field-label">学号</label>
          <input
            v-model="loginForm.student_id"
            class="field-input"
            placeholder="请输入学号"
            @keyup.enter="handleLogin"
          />
        </div>

        <div class="field-group">
          <label class="field-label">密码</label>
          <input
            v-model="loginForm.password"
            class="field-input"
            type="password"
            placeholder="请输入密码"
            @keyup.enter="handleLogin"
          />
        </div>

        <button
          class="login-btn"
          :class="{ loading }"
          :disabled="loading"
          @click="handleLogin"
        >
          <span v-if="!loading">登 录</span>
          <span v-else class="btn-loading">···</span>
        </button>

      </div>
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

/* 左侧 */
.login-left {
  width: 42%;
  background: #1A1A1A;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 60px 56px;
  position: relative;
  overflow: hidden;
}
.login-left::before {
  content: '';
  position: absolute;
  top: -120px;
  right: -80px;
  width: 360px;
  height: 360px;
  border-radius: 50%;
  border: 1px solid rgba(200,57,43,0.15);
}
.login-left::after {
  content: '';
  position: absolute;
  bottom: 60px;
  left: -60px;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  border: 1px solid rgba(200,57,43,0.1);
}
.left-inner { position: relative; z-index: 1; }
.brand-mark {
  font-family: 'Noto Serif SC', serif;
  font-size: 13px;
  letter-spacing: 6px;
  color: #C8392B;
  text-transform: uppercase;
  margin-bottom: 28px;
}
.brand-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 38px;
  font-weight: 700;
  color: #FAFAF8;
  line-height: 1.2;
  letter-spacing: 2px;
  margin-bottom: 12px;
}
.brand-sub {
  font-size: 13px;
  color: rgba(250,250,248,0.4);
  letter-spacing: 2px;
  margin-bottom: 40px;
}
.deco-line {
  width: 40px;
  height: 1px;
  background: #C8392B;
  margin-bottom: 28px;
}
.brand-desc {
  font-size: 14px;
  color: rgba(250,250,248,0.55);
  line-height: 2;
  letter-spacing: 0.5px;
}
.year-badge {
  position: relative;
  z-index: 1;
  font-family: 'Noto Serif SC', serif;
  font-size: 12px;
  font-weight: 400;
  color: rgba(250,250,248,0.38);
  letter-spacing: 4px;
  text-transform: uppercase;
}

/* 右侧 */
.login-right {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 60px 40px;
}
.login-box { width: 100%; max-width: 360px; }
.login-header { margin-bottom: 40px; }
.login-label {
  font-family: 'Noto Serif SC', serif;
  font-size: 22px;
  font-weight: 700;
  color: var(--text);
  display: block;
  margin-bottom: 16px;
}
.login-divider {
  width: 100%;
  height: 1px;
  background: var(--border);
}

/* 字段 */
.field-group { margin-bottom: 24px; }
.field-label {
  display: block;
  font-size: 11px;
  letter-spacing: 2px;
  color: var(--text-muted);
  margin-bottom: 8px;
  text-transform: uppercase;
}
.field-input {
  width: 100%;
  border: none;
  border-bottom: 1px solid var(--border);
  background: transparent;
  padding: 10px 0;
  font-size: 15px;
  color: var(--text);
  outline: none;
  transition: border-color 0.2s;
  font-family: inherit;
}
.field-input::placeholder { color: var(--text-faint); }
.field-input:focus { border-bottom-color: var(--text); }

/* 按钮 */
.login-btn {
  width: 100%;
  padding: 14px;
  background: var(--text);
  color: var(--bg);
  border: none;
  font-size: 13px;
  letter-spacing: 4px;
  cursor: pointer;
  margin-top: 8px;
  transition: background 0.2s, transform 0.1s;
  font-family: inherit;
}
.login-btn:hover:not(:disabled) { background: #C8392B; }
.login-btn:active:not(:disabled) { transform: scale(0.99); }
.login-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-loading { display: inline-block; animation: pulse 1s infinite; }
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}
.login-hint {
  margin-top: 16px;
  font-size: 11px;
  color: #BEBEBB;
  text-align: center;
  letter-spacing: 0.5px;
}

/* 弹窗 */
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(26,26,26,0.6);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  backdrop-filter: blur(4px);
}
.modal-box {
  background: var(--bg);
  width: 420px;
  padding: 48px;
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
  color: var(--text-muted);
  line-height: 1.7;
  margin-bottom: 32px;
}

@media (max-width: 768px) {
  .login-left { display: none; }
  .login-right { padding: 40px 28px; }
}
</style>
