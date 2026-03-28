<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')

const apps = ref([])
const loading = ref(false)
const detail = ref(null)
const logs = ref([])
const logsLoading = ref(false)
const confirmApp = ref(null)
const revoking = ref(null)
const appealApp = ref(null)
const appealReason = ref('')
const appealing = ref(false)
const semId = ref(null)
const pdfDownloading = ref(false)

const statusMap = {
  pending:   { label: '待审核', color: '#C8392B', bg: 'rgba(200,57,43,0.10)' },
  approved:  { label: '已通过', color: '#2E7D52', bg: 'rgba(46,125,82,0.10)' },
  rejected:  { label: '已驳回', color: '#777',    bg: 'rgba(120,120,120,0.10)' },
  appealing: { label: '申诉中', color: '#1A6EA8', bg: 'rgba(26,110,168,0.10)' },
}

async function load() {
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` }
    }).catch(() => ({ data: {} }))
    const _semId = semRes.data?.data?.id
    semId.value = _semId ?? null
    const url = semId.value
      ? `${API}/applications?user_id=${user.id}&semester_id=${semId.value}`
      : `${API}/applications?user_id=${user.id}`
    const { data } = await axios.get(url, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    if (data.success) apps.value = data.data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  loading.value = false
}

async function openDetail(app) {
  detail.value = app
  logs.value = []
  logsLoading.value = true
  try {
    const { data } = await axios.get(`${API}/applications/${app.id}/logs`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    if (data.success) logs.value = data.data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  logsLoading.value = false
}

async function confirmRevoke() {
  const app = confirmApp.value
  confirmApp.value = null
  revoking.value = app.id
  try {
    await axios.delete(`${API}/applications/${app.id}`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    detail.value = null
    await load()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  revoking.value = null
}

async function submitAppeal() {
  if (!appealReason.value.trim()) return
  const app = appealApp.value
  appealApp.value = null
  appealing.value = true
  try {
    await axios.post(`${API}/appeals`, {
      application_id: app.id,
      reason: appealReason.value.trim()
    }, { headers: { Authorization: `Bearer ${token()}` } })
    await load()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  appealing.value = false
  appealReason.value = ''
}

function fmtDate(s) {
  if (!s) return ''
  return s.slice(0, 10)
}

async function downloadPDF() {
  if (!semId.value) { alert('暂无活跃学期'); return }
  pdfDownloading.value = true
  try {
    const res = await axios.get(
      `${API}/export/report/${user.id}/${semId.value}`,
      { headers: { Authorization: `Bearer ${token()}` }, responseType: 'blob' }
    )
    const url = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = url
    a.download = '综测报告.pdf'
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    alert('下载失败，请稍后重试')
  } finally {
    pdfDownloading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="map-root">
    <header class="map-header">
      <h1 class="map-title">申请记录</h1>
      <button
        class="map-pdf-btn"
        :disabled="pdfDownloading || !semId"
        @click="downloadPDF"
      >
        <svg v-if="!pdfDownloading" class="map-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        {{ pdfDownloading ? '生成中…' : '综测报告' }}
      </button>
    </header>
    <div class="map-divider"></div>

    <div v-if="loading" class="map-empty">加载中…</div>
    <div v-else-if="!apps.length" class="map-empty">暂无申请记录</div>

    <div v-else class="map-list">
      <div
        v-for="(app, i) in apps"
        :key="app.id"
        class="map-row"
        :style="{ animationDelay: (i * 0.03) + 's' }"
        @click="openDetail(app)"
      >
        <div class="map-row-main">
          <div class="map-metric">{{ app.metric_name }}</div>
          <div
            class="map-status"
            :style="{ color: statusMap[app.status]?.color, background: statusMap[app.status]?.bg }"
          >{{ statusMap[app.status]?.label || app.status }}</div>
        </div>
        <div class="map-row-sub">
          <span class="map-score">申报 {{ app.score_claimed }} 分
            <span v-if="app.score_approved != null"> → 通过 {{ app.score_approved }} 分</span>
          </span>
          <span class="map-date">{{ fmtDate(app.created_at) }}</span>
        </div>
      </div>
    </div>

    <!-- 详情 Sheet -->
    <transition name="sheet">
      <div v-if="detail" class="map-overlay" @click.self="detail = null">
        <div class="map-sheet">
          <div class="map-sheet-tag">申报详情</div>
          <div class="map-sheet-title">{{ detail.metric_name }}</div>
          <div class="map-sheet-scores">
            <div class="map-score-item">
              <div class="map-score-val">{{ detail.score_claimed }}</div>
              <div class="map-score-lbl">申报分</div>
            </div>
            <div class="map-score-sep" v-if="detail.score_approved != null"></div>
            <div class="map-score-item" v-if="detail.score_approved != null">
              <div class="map-score-val map-score-approved">{{ detail.score_approved }}</div>
              <div class="map-score-lbl">通过分</div>
            </div>
          </div>

          <!-- 审核意见 -->
          <div class="map-sheet-remark" v-if="detail.review_remark">
            <div class="map-remark-label">审核意见</div>
            <div class="map-remark-text">{{ detail.review_remark }}</div>
          </div>

          <!-- 时间线 -->
          <div class="map-tl" v-if="logs.length">
            <div class="map-tl-label">操作记录</div>
            <div v-for="(lg, i) in logs" :key="lg.id" class="map-tl-item">
              <div class="map-tl-dot" :class="'dot-' + lg.status"></div>
              <div class="map-tl-line" v-if="i < logs.length - 1"></div>
              <div class="map-tl-body">
                <span class="map-tl-status">{{ { pending:'提交',approved:'通过',rejected:'驳回' }[lg.status] || lg.status }}</span>
                <span class="map-tl-who" v-if="lg.operator_name"> · {{ lg.operator_name }}</span>
                <span class="map-tl-time">{{ fmtDate(lg.created_at) }}</span>
              </div>
            </div>
          </div>
          <div v-else-if="logsLoading" class="map-tl-loading">加载中…</div>

          <!-- 操作按钮 -->
          <div class="map-sheet-actions">
            <button
              v-if="detail.status === 'pending'"
              class="map-btn map-btn-danger"
              :disabled="revoking === detail.id"
              @click="confirmApp = detail"
            >撤回申请</button>
            <button
              v-if="detail.status === 'rejected' && !detail.appeal_reason"
              class="map-btn map-btn-appeal"
              @click="appealApp = detail; appealReason = ''"
            >发起申诉</button>
            <button class="map-btn" @click="detail = null">关闭</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 撤回确认 -->
    <transition name="sheet">
      <div v-if="confirmApp" class="map-overlay" @click.self="confirmApp = null">
        <div class="map-sheet map-sheet-sm">
          <div class="map-sheet-title">确认撤回？</div>
          <div class="map-sheet-hint">撤回后申请将被删除，需重新提交。</div>
          <div class="map-sheet-actions">
            <button class="map-btn map-btn-danger" @click="confirmRevoke">确认撤回</button>
            <button class="map-btn" @click="confirmApp = null">取消</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 申诉 Sheet -->
    <transition name="sheet">
      <div v-if="appealApp" class="map-overlay" @click.self="appealApp = null">
        <div class="map-sheet">
          <div class="map-sheet-tag">发起申诉</div>
          <div class="map-sheet-title">{{ appealApp.metric_name }}</div>
          <textarea
            class="map-appeal-input"
            v-model="appealReason"
            placeholder="请描述申诉理由…"
            rows="4"
          ></textarea>
          <div class="map-sheet-actions">
            <button class="map-btn map-btn-primary" :disabled="appealing" @click="submitAppeal">提交申诉</button>
            <button class="map-btn" @click="appealApp = null">取消</button>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');

@keyframes fadeUp {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes rowIn {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
}

.map-root {
  min-height: 100%;
  background: var(--bg);
  padding-bottom: 24px;
}
.map-header {
  padding: 24px 20px 14px;
  animation: fadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}
.map-pdf-btn {
  margin-left: auto;
  margin-top: 6px;
  padding: 6px 14px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.5px;
  color: #C8392B;
  background: transparent;
  border: 1.5px solid #C8392B;
  border-radius: 20px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  line-height: 1;
}
.map-dl-icon {
  width: 11px;
  height: 11px;
  flex-shrink: 0;
  display: block;
}
.map-pdf-btn:active:not(:disabled) { background: #C8392B; color: #fff; }
.map-pdf-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.map-title {
  font-family: 'Lora', serif;
  font-size: 26px;
  font-weight: 400;
  color: var(--text);
  margin: 0;
}
.map-divider {
  height: 1px;
  background: var(--border);
  margin: 0 20px;
}
.map-empty {
  padding: 40px 20px;
  text-align: center;
  color: var(--text-faint);
  font-size: 14px;
}
.map-list { padding: 8px 20px 0; }
.map-row {
  padding: 14px 0;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  animation: rowIn 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.map-row:active { opacity: 0.6; }
.map-row-main {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 5px;
  gap: 8px;
}
.map-metric {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.map-status {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
  font-weight: 600;
  flex-shrink: 0;
}
.map-row-sub {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.map-score {
  font-size: 12px;
  color: var(--text-faint);
}
.map-date {
  font-size: 11px;
  color: var(--text-faint);
}

/* Sheet */
.map-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 100;
  display: flex;
  align-items: flex-end;
}
.map-sheet {
  width: 100%;
  background: var(--bg);
  border-radius: 18px 18px 0 0;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 80vh;
  overflow-y: auto;
}
.map-sheet-sm { max-height: 50vh; }
.map-sheet-tag {
  font-size: 9px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-faint);
}
.map-sheet-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.3;
}
.map-sheet-hint {
  font-size: 13px;
  color: var(--text-faint);
  line-height: 1.6;
}
.map-sheet-scores {
  display: flex;
  align-items: center;
  gap: 16px;
}
.map-score-item { text-align: center; }
.map-score-val {
  font-family: 'DM Serif Display', serif;
  font-size: 36px;
  line-height: 1;
  color: var(--text);
}
.map-score-approved { color: #2E7D52; }
.map-score-lbl {
  font-size: 11px;
  color: var(--text-faint);
  margin-top: 4px;
}
.map-score-sep {
  width: 1px;
  height: 36px;
  background: var(--border);
}
.map-sheet-remark {}
.map-remark-label {
  font-size: 10px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: var(--text-faint);
  margin-bottom: 6px;
}
.map-remark-text {
  font-size: 13px;
  color: var(--text-muted);
  line-height: 1.6;
  padding: 10px 12px;
  background: var(--border);
  border-radius: 8px;
}

/* 时间线 */
.map-tl { display: flex; flex-direction: column; gap: 0; }
.map-tl-label {
  font-size: 10px;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: var(--text-faint);
  margin-bottom: 10px;
}
.map-tl-item {
  display: flex;
  gap: 10px;
  position: relative;
  padding-bottom: 10px;
}
.map-tl-dot {
  width: 8px; height: 8px;
  border-radius: 50%;
  margin-top: 3px;
  flex-shrink: 0;
  background: var(--text-faint);
  position: relative;
  z-index: 1;
}
.dot-approved { background: #2E7D52; }
.dot-rejected { background: #C8392B; }
.map-tl-line {
  position: absolute;
  left: 3.5px; top: 11px; bottom: 0;
  width: 1px;
  background: var(--border);
}
.map-tl-body {
  display: flex;
  align-items: baseline;
  gap: 4px;
  flex: 1;
  flex-wrap: wrap;
}
.map-tl-status { font-size: 12px; color: var(--text-muted); }
.map-tl-who { font-size: 11px; color: var(--text-faint); }
.map-tl-time { font-size: 11px; color: var(--text-faint); margin-left: auto; }
.map-tl-loading { font-size: 12px; color: var(--text-faint); }

/* 操作按钮 */
.map-sheet-actions { display: flex; flex-direction: column; gap: 8px; }
.map-btn {
  width: 100%;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  font-size: 14px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
  transition: background 0.15s;
}
.map-btn:active { background: var(--border); }
.map-btn-danger { border-color: #C8392B; color: #C8392B; }
.map-btn-danger:active { background: rgba(200,57,43,0.10); }
.map-btn-appeal { border-color: #1A6EA8; color: #1A6EA8; }
.map-btn-primary { border-color: var(--text); color: var(--text); background: var(--text); color: var(--bg); }
.map-appeal-input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  font-size: 14px;
  color: var(--text);
  background: var(--bg);
  resize: none;
  line-height: 1.6;
  box-sizing: border-box;
}
.map-appeal-input:focus { outline: none; border-color: var(--text-muted); }

.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .map-sheet { transition: transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .map-sheet { transition: transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .map-sheet, .sheet-leave-to .map-sheet { transform: translateY(100%); }
</style>
