<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')

const apps = ref([])
const loading = ref(false)
const revoking = ref(null)
const confirmApp = ref(null)  // 待确认撤销的申报项
const appealApp = ref(null)   // 待申诉的申报项
const appealReason = ref('')
const appealing = ref(false)

const statusMap = {
  pending:   { label: '待审核', color: '#E6A23C', bg: 'rgba(230,162,60,0.12)' },
  approved:  { label: '已通过', color: '#2E7D52', bg: 'rgba(46,125,82,0.12)' },
  rejected:  { label: '已驳回', color: '#C8392B', bg: 'rgba(200,57,43,0.12)' },
  appealing: { label: '申诉中', color: '#1A6EA8', bg: 'rgba(26,110,168,0.12)' },
}

async function load() {
  if (!user.id) return
  loading.value = true
  try {
    const { data } = await axios.get(
      `${API}/applications?user_id=${user.id}&page=1&page_size=50`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (data.success) apps.value = data.data || []
  } catch {}
  loading.value = false
}

function askRevoke(app) {
  confirmApp.value = app
}

async function confirmRevoke() {
  const app = confirmApp.value
  confirmApp.value = null
  revoking.value = app.id
  try {
    await axios.delete(`${API}/applications/${app.id}`, { headers: { Authorization: `Bearer ${token}` } })
    ElMessage.success('已撤销')
    await load()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '撤销失败')
  }
  revoking.value = null
}

onMounted(load)

function askAppeal(app) {
  appealApp.value = app
  appealReason.value = ''
}

async function confirmAppeal() {
  if (!appealReason.value.trim()) {
    ElMessage.warning('请填写申诉理由')
    return
  }
  const app = appealApp.value
  appealApp.value = null
  appealing.value = true
  try {
    await axios.post(`${API}/appeals`, {
      application_id: app.id,
      reason: appealReason.value.trim(),
      attachment_urls: [],
    }, { headers: { Authorization: `Bearer ${token}` } })
    ElMessage.success('申诉已提交')
    await load()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '申诉提交失败')
  }
  appealing.value = false
}
</script>

<template>
  <div class="ma-wrap">
    <header class="ma-header">
      <div class="ma-title">申报记录</div>
      <div class="ma-count" v-if="apps.length">共 {{ apps.length }} 条</div>
    </header>

    <div v-if="loading" class="ma-loading">
      <div class="ma-spinner"></div>
    </div>

    <div v-else-if="!apps.length" class="ma-empty">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" style="opacity:0.25;margin-bottom:12px">
        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      <div>暂无申报记录</div>
    </div>

    <div v-else class="ma-list">
      <div v-for="app in apps" :key="app.id" class="ma-card">
        <div class="ma-card-top">
          <div class="ma-metric-name">{{ app.metric_name }}</div>
          <div class="ma-status-badge" :style="{ color: statusMap[app.status]?.color, background: statusMap[app.status]?.bg }">
            {{ statusMap[app.status]?.label || app.status }}
          </div>
        </div>
        <div class="ma-card-meta">
          <span class="ma-cat">{{ app.category_name || '' }}</span>
          <span class="ma-score" v-if="app.score_value">+{{ app.score_value }} 分</span>
        </div>

        <!-- 时间线 -->
        <div class="ma-timeline">
          <div class="ma-tl-item">
            <div class="ma-tl-dot dot-submit"></div>
            <div class="ma-tl-line" v-if="app.reviewed_at"></div>
            <div class="ma-tl-body">
              <span class="ma-tl-label">提交申报</span>
              <span class="ma-tl-time">{{ app.created_at ? new Date(app.created_at).toLocaleDateString('zh-CN') : '' }}</span>
            </div>
          </div>
          <div class="ma-tl-item" v-if="app.reviewed_at">
            <div class="ma-tl-dot" :class="app.status === 'approved' ? 'dot-approved' : app.status === 'rejected' ? 'dot-rejected' : 'dot-submit'"></div>
            <div class="ma-tl-body">
              <span class="ma-tl-label">{{ app.status === 'approved' ? '审核通过' : app.status === 'rejected' ? '审核驳回' : '已审核' }}<span v-if="app.reviewer_name" class="ma-tl-reviewer"> · {{ app.reviewer_name }}</span></span>
              <span class="ma-tl-time">{{ new Date(app.reviewed_at).toLocaleDateString('zh-CN') }}</span>
            </div>
          </div>
        </div>

        <div class="ma-card-foot">
          <span></span>
          <button
            v-if="app.status === 'pending'"
            class="ma-revoke-btn"
            :disabled="revoking === app.id"
            @click="askRevoke(app)"
          >撤销</button>
          <button
            v-if="app.status === 'rejected'"
            class="ma-appeal-btn"
            @click="askAppeal(app)"
          >申诉</button>
        </div>
        <div v-if="app.review_remark" class="ma-reason">驳回原因：{{ app.review_remark }}</div>
      </div>
    </div>
  </div>

  <!-- 撤销确认 Action Sheet -->
  <Transition name="sheet">
    <div v-if="confirmApp" class="ma-sheet-mask" @click.self="confirmApp = null">
      <div class="ma-sheet">
        <div class="ma-sheet-handle"></div>
        <div class="ma-sheet-title">撤销申报</div>
        <div class="ma-sheet-desc">确认撤销「{{ confirmApp?.metric_name }}」的申报？撤销后可重新提交。</div>
        <button class="ma-sheet-btn danger" @click="confirmRevoke">确认撤销</button>
        <button class="ma-sheet-btn cancel" @click="confirmApp = null">取消</button>
      </div>
    </div>
  </Transition>

  <!-- 申诉 Action Sheet -->
  <Transition name="sheet">
    <div v-if="appealApp" class="ma-sheet-mask" @click.self="appealApp = null">
      <div class="ma-sheet">
        <div class="ma-sheet-handle"></div>
        <div class="ma-sheet-title">发起申诉</div>
        <div class="ma-sheet-desc">「{{ appealApp?.metric_name }}」被驳回，请填写申诉理由，提交后等待管理员重新审核。</div>
        <textarea
          class="ma-sheet-textarea"
          v-model="appealReason"
          placeholder="请说明申诉理由，如：材料已补充、评分标准有误等…"
          rows="3"
          maxlength="200"
          @click.stop
        ></textarea>
        <div class="ma-sheet-char-count">{{ appealReason.length }}/200</div>
        <button class="ma-sheet-btn primary" :disabled="appealing || !appealReason.trim()" @click="confirmAppeal">
          {{ appealing ? '提交中…' : '确认提交申诉' }}
        </button>
        <button class="ma-sheet-btn cancel" @click="appealApp = null">取消</button>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.ma-wrap {
  padding: calc(env(safe-area-inset-top) + 16px) 20px 24px;
  background: var(--m-bg);
  min-height: 100dvh;
  box-sizing: border-box;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

.ma-header {
  display: flex; align-items: baseline; justify-content: space-between;
  margin-bottom: 20px;
}
.ma-title { font-size: 28px; font-weight: 700; color: var(--m-text); letter-spacing: -0.5px; }
.ma-count { font-size: 13px; color: var(--m-text-faint); }

.ma-loading {
  display: flex; justify-content: center; padding-top: 60px;
}
.ma-spinner {
  width: 28px; height: 28px; border-radius: 50%;
  border: 2.5px solid var(--m-border);
  border-top-color: var(--m-accent);
  animation: spin 0.7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.ma-empty {
  display: flex; flex-direction: column; align-items: center;
  padding-top: 80px; color: var(--m-text-faint); font-size: 14px;
}

.ma-list { display: flex; flex-direction: column; gap: 12px; }

.ma-card {
  background: var(--m-card);
  border-radius: var(--m-radius);
  padding: 16px;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

.ma-card-top {
  display: flex; align-items: flex-start; justify-content: space-between;
  gap: 8px; margin-bottom: 6px;
}
.ma-metric-name { font-size: 15px; font-weight: 600; color: var(--m-text); flex: 1; line-height: 1.3; }
.ma-status-badge {
  font-size: 11px; font-weight: 600; padding: 3px 8px;
  border-radius: 6px; white-space: nowrap; flex-shrink: 0;
}

.ma-card-meta {
  display: flex; align-items: center; gap: 8px; margin-bottom: 10px;
}
.ma-cat { font-size: 12px; color: var(--m-text-muted); }
.ma-score { font-size: 12px; color: var(--m-accent); font-weight: 600; }

.ma-card-foot {
  display: flex; align-items: center; justify-content: space-between;
}
.ma-time { font-size: 12px; color: var(--m-text-faint); }
.ma-revoke-btn {
  font-size: 12px; color: var(--m-accent);
  background: none; border: 1px solid rgba(200,57,43,0.3);
  padding: 4px 12px; border-radius: 6px; cursor: pointer;
  transition: opacity 0.15s;
}
.ma-revoke-btn:disabled { opacity: 0.4; }

.ma-appeal-btn {
  font-size: 12px; color: #1A6EA8;
  background: none; border: 1px solid rgba(26,110,168,0.3);
  padding: 4px 12px; border-radius: 6px; cursor: pointer;
  transition: opacity 0.15s;
}
.ma-appeal-btn:active { opacity: 0.7; }

.ma-reason {
  margin-top: 10px; padding-top: 10px;
  border-top: 0.5px solid var(--m-border);
  font-size: 12px; color: var(--m-accent); line-height: 1.5;
}

/* Action Sheet */
.ma-sheet-mask {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.4);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  z-index: 200;
  display: flex; align-items: flex-end;
}
.ma-sheet {
  width: 100%;
  background: var(--m-card);
  border-radius: 20px 20px 0 0;
  padding: 12px 20px calc(env(safe-area-inset-bottom) + 24px);
  display: flex; flex-direction: column; gap: 10px;
}
.ma-sheet-handle {
  width: 36px; height: 4px; border-radius: 2px;
  background: var(--m-border);
  margin: 0 auto 8px;
}
.ma-sheet-title {
  font-size: 17px; font-weight: 700;
  color: var(--m-text); text-align: center;
  letter-spacing: -0.3px;
}
.ma-sheet-desc {
  font-size: 13px; color: var(--m-text-muted);
  text-align: center; line-height: 1.6;
  margin-bottom: 4px;
}
.ma-sheet-btn {
  width: 100%; padding: 15px;
  border: none; border-radius: 14px;
  font-size: 16px; font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
}
.ma-sheet-btn:active { opacity: 0.75; }
.ma-sheet-btn.danger {
  background: var(--m-accent); color: #fff;
}
.ma-sheet-btn.cancel {
  background: var(--m-bg); color: var(--m-text-muted);
}
.ma-sheet-btn.primary {
  background: #1A6EA8; color: #fff;
}
.ma-sheet-btn.primary:disabled { opacity: 0.4; cursor: default; }

.ma-sheet-textarea {
  width: 100%; padding: 12px 14px;
  background: var(--m-bg);
  border: 1px solid var(--m-border);
  border-radius: 12px;
  font-size: 14px; color: var(--m-text);
  font-family: inherit;
  resize: none; outline: none;
  line-height: 1.6;
  transition: border-color 0.15s;
  box-sizing: border-box;
}
.ma-sheet-textarea:focus { border-color: #1A6EA8; }
.ma-sheet-textarea::placeholder { color: var(--m-text-faint); font-size: 13px; }

.ma-sheet-char-count {
  font-size: 11px; color: var(--m-text-faint);
  text-align: right; margin-top: -4px;
}

/* Sheet 动画 */
.sheet-enter-active, .sheet-leave-active { transition: opacity 0.25s ease; }
.sheet-enter-active .ma-sheet, .sheet-leave-active .ma-sheet { transition: transform 0.28s cubic-bezier(0.32,0,0.67,0); }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .ma-sheet, .sheet-leave-to .ma-sheet { transform: translateY(100%); }
/* 时间线 */
.ma-timeline {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 10px 0 4px;
  padding: 0 2px;
}
.ma-tl-item {
  display: flex;
  gap: 10px;
  position: relative;
}
.ma-tl-dot {
  width: 8px; height: 8px;
  border-radius: 50%;
  margin-top: 4px;
  flex-shrink: 0;
  position: relative;
  z-index: 1;
}
.dot-submit  { background: var(--m-text-faint); }
.dot-approved { background: #2E7D52; }
.dot-rejected { background: #C8392B; }
.ma-tl-line {
  position: absolute;
  left: 3.5px; top: 12px;
  width: 1px; bottom: -8px;
  background: var(--m-border);
}
.ma-tl-body {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding-bottom: 10px;
  flex: 1;
}
.ma-tl-label { font-size: 12px; color: var(--m-text-muted); }
.ma-tl-reviewer { color: var(--m-text-faint); font-size: 11px; }
.ma-tl-time  { font-size: 11px; color: var(--m-text-faint); margin-left: auto; }

</style>
