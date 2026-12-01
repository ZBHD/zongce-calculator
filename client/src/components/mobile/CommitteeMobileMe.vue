<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { readStoredUser } from '../../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()

// ── tabs ─────────────────────────────────────────────────
const activeTab = ref('apps')
const tabs = [
  { key: 'apps',     label: '我的申请' },
  { key: 'progress', label: '填报进度' },
  { key: 'submit',   label: '提交辅导员' },
]

// ── 我的申请 ──────────────────────────────────────────────
const apps = ref([])
const appsLoading = ref(false)
const appDetail = ref(null)
const revoking = ref(null)
const confirmRevoke = ref(null)
const appealApp = ref(null)
const appealReason = ref('')
const appealing = ref(false)

const statusMap = {
  pending:   { label: '待审核', color: '#C8392B', bg: 'rgba(200,57,43,0.10)' },
  approved:  { label: '已通过', color: '#2E7D52', bg: 'rgba(46,125,82,0.10)' },
  rejected:  { label: '已驳回', color: '#777',    bg: 'rgba(120,120,120,0.10)' },
  appealing: { label: '申诉中', color: '#1A6EA8', bg: 'rgba(26,110,168,0.10)' },
}

async function loadApps() {
  appsLoading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` }
    }).catch(() => ({ data: {} }))
    const semId = semRes.data?.data?.id
    const url = semId
      ? `${API}/applications?user_id=${user.id}&semester_id=${semId}`
      : `${API}/applications?user_id=${user.id}`
    const { data } = await axios.get(url, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    if (data.success) apps.value = data.data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  appsLoading.value = false
}

async function doRevoke() {
  const app = confirmRevoke.value
  confirmRevoke.value = null
  revoking.value = app.id
  try {
    await axios.delete(`${API}/applications/${app.id}`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    appDetail.value = null
    await loadApps()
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
    await loadApps()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  appealing.value = false
  appealReason.value = ''
}

// ── 填报进度 ──────────────────────────────────────────────
const progressList = ref([])
const progressLoading = ref(false)

const stageLabel = {
  student_filling:     '填报中',
  class_submitted:     '班委已提交',
  counselor_confirmed: '辅导员已确认',
  college_submitted:   '院已提交',
  finalized:           '已完成',
}
const stageOrder = ['student_filling','class_submitted','counselor_confirmed','college_submitted','finalized']
function stagePercent(stage) {
  const idx = stageOrder.indexOf(stage)
  return Math.round(((idx < 0 ? 0 : idx) / (stageOrder.length - 1)) * 100)
}

async function loadProgress() {
  progressLoading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` }
    }).catch(() => ({ data: {} }))
    const semId = semRes.data?.data?.id
    if (!semId) return
    const { data } = await axios.get(`${API}/workflow/overview?semester_id=${semId}`, {
      headers: { Authorization: `Bearer ${token()}` }
    })
    progressList.value = (data.data || []).filter(r => r.class_name && r.class_name.trim())
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  progressLoading.value = false
}

// ── 提交辅导员 ────────────────────────────────────────────
const wf = ref(null)
const semId = ref(null)
const submitLoading = ref(false)
const submitMsg = ref('')
const submitConfirm = ref(false)

const submitStageLabel = {
  student_filling:     '填报中（可提交）',
  class_submitted:     '已提交给辅导员',
  counselor_confirmed: '辅导员已确认',
  college_submitted:   '院已提交',
  finalized:           '已完成',
}

async function loadWorkflow() {
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` }
    }).catch(() => ({ data: {} }))
    semId.value = semRes.data?.data?.id
    if (!semId.value || !user.class_name) return
    const { data } = await axios.get(
      `${API}/workflow/status?semester_id=${semId.value}&class_name=${encodeURIComponent(user.class_name)}`,
      { headers: { Authorization: `Bearer ${token()}` } }
    )
    wf.value = data.data
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function doSubmit() {
  submitConfirm.value = false
  submitLoading.value = true
  try {
    await axios.post(`${API}/workflow/submit`,
      { semester_id: semId.value },
      { headers: { Authorization: `Bearer ${token()}` } }
    )
    submitMsg.value = '已成功提交给辅导员！'
    await loadWorkflow()
  } catch (e) {
    submitMsg.value = e.response?.data?.message || '提交失败，请重试'
  }
  submitLoading.value = false
}

// ── 切换 tab 时懒加载 ─────────────────────────────────────
function switchTab(key) {
  activeTab.value = key
  if (key === 'apps' && !apps.value.length) loadApps()
  if (key === 'progress' && !progressList.value.length) loadProgress()
  if (key === 'submit' && wf.value === null) loadWorkflow()
}

function fmtDate(s) { return s ? s.slice(0, 10) : '' }
/** 审核时间精确到分钟：同一天多名班委审同一条，只显示日期分不清先后。 */
function fmtDateTime(s) {
  if (!s) return ''
  const d = new Date(String(s).replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return String(s).slice(0, 16)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

onMounted(() => { loadApps() })
</script>

<template>
  <div class="cmm-root">
    <!-- 顶部 -->
    <header class="cmm-header">
      <h1 class="cmm-title">申报记录</h1>
    </header>
    <div class="cmm-divider"></div>

    <!-- Tabs -->
    <div class="cmm-tabs">
      <button
        v-for="t in tabs" :key="t.key"
        class="cmm-tab" :class="{ active: activeTab === t.key }"
        @click="switchTab(t.key)"
      >{{ t.label }}</button>
    </div>

    <!-- ── 我的申请 ── -->
    <div v-if="activeTab === 'apps'">
      <div v-if="appsLoading" class="cmm-empty">加载中…</div>
      <div v-else-if="!apps.length" class="cmm-empty">暂无申请记录</div>
      <div v-else class="cmm-list">
        <div
          v-for="(app, i) in apps" :key="app.id"
          class="cmm-row" :style="{ animationDelay: (i * 0.03) + 's' }"
          @click="appDetail = app"
        >
          <div class="cmm-row-main">
            <div class="cmm-metric">{{ app.metric_name }}</div>
            <div class="cmm-status-chip"
              :style="{ color: statusMap[app.status]?.color, background: statusMap[app.status]?.bg }"
            >{{ statusMap[app.status]?.label || app.status }}</div>
          </div>
          <div class="cmm-row-sub">
            <span>申报 {{ app.score_claimed }} 分
              <span v-if="app.score_approved != null"> → 通过 {{ app.score_approved }} 分</span>
            </span>
            <!-- 班委自己也走审批流程，同样要知道是谁审的（可能是别的班委） -->
            <span v-if="app.reviewer_name" class="cmm-reviewer">审核人 {{ app.reviewer_name }}</span>
            <span class="cmm-date">{{ fmtDate(app.reviewed_at || app.created_at) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ── 填报进度 ── -->
    <div v-else-if="activeTab === 'progress'">
      <div v-if="progressLoading" class="cmm-empty">加载中…</div>
      <div v-else-if="!progressList.length" class="cmm-empty">暂无进度数据</div>
      <div v-else class="cmm-list">
        <div v-for="item in progressList" :key="item.class_name" class="cmm-progress-row">
          <div class="cmm-progress-top">
            <div class="cmm-progress-class">{{ item.class_name }}</div>
            <div class="cmm-progress-stage">{{ stageLabel[item.stage] || item.stage }}</div>
          </div>
          <div class="cmm-progress-track">
            <div class="cmm-progress-fill" :style="{ '--progress': stagePercent(item.stage) + '%' }"></div>
          </div>
          <div class="cmm-progress-pct">{{ stagePercent(item.stage) }}%</div>
        </div>
      </div>
    </div>

    <!-- ── 提交辅导员 ── -->
    <div v-else-if="activeTab === 'submit'" class="cmm-submit-wrap">
      <div v-if="submitMsg" class="cmm-submit-msg" :class="{ error: submitMsg.includes('失败') }">{{ submitMsg }}</div>

      <div v-if="wf" class="cmm-wf-card">
        <div class="cmm-wf-row">
          <span class="cmm-wf-label">当前阶段</span>
          <span class="cmm-wf-val">{{ submitStageLabel[wf.stage] || wf.stage }}</span>
        </div>
        <div v-if="wf.returned_to === 'class' && wf.return_reason" class="cmm-wf-return">
          <div class="cmm-return-dot">!</div>
          <div>
            <div class="cmm-return-title">已退回</div>
            <div class="cmm-return-text">{{ wf.return_reason }}</div>
          </div>
        </div>
        <p class="cmm-wf-desc">班委确认本班所有同学的申报均已完成审核后，点击下方按钮将结果提交给辅导员。</p>
        <button
          class="cmm-wf-btn"
          :class="{ disabled: wf.stage !== 'student_filling' }"
          :disabled="wf.stage !== 'student_filling' || submitLoading"
          @click="submitConfirm = true"
        >{{ submitLoading ? '提交中…' : wf.stage === 'student_filling' ? '提交给辅导员' : '暂不可提交' }}</button>
      </div>
      <div v-else class="cmm-empty">加载中…</div>
    </div>

    <!-- 申请详情 Sheet -->
    <transition name="sheet">
      <div v-if="appDetail" class="cmm-overlay" @click.self="appDetail = null">
        <div class="cmm-sheet">
          <div class="cmm-sheet-tag">申报详情</div>
          <div class="cmm-sheet-title">{{ appDetail.metric_name }}</div>
          <div class="cmm-sheet-scores">
            <div class="cmm-score-item">
              <div class="cmm-score-val">{{ appDetail.score_claimed }}</div>
              <div class="cmm-score-lbl">申报分</div>
            </div>
            <div class="cmm-score-sep" v-if="appDetail.score_approved != null"></div>
            <div class="cmm-score-item" v-if="appDetail.score_approved != null">
              <div class="cmm-score-val" style="color:#2E7D52">{{ appDetail.score_approved }}</div>
              <div class="cmm-score-lbl">通过分</div>
            </div>
          </div>
          <div v-if="appDetail.review_remark" class="cmm-remark-block">
            <div class="cmm-remark-label">审核意见</div>
            <div class="cmm-remark-text">{{ appDetail.review_remark }}</div>
          </div>
          <!-- 审核人：班委本人也走审批流程，谁审的、什么时候审的同样要能查到 -->
          <div v-if="appDetail.reviewer_name || appDetail.reviewed_at" class="cmm-remark-block">
            <div class="cmm-remark-label">审核人</div>
            <div class="cmm-remark-text">
              {{ appDetail.reviewer_name || '—' }}
              <span v-if="appDetail.reviewed_at" class="cmm-reviewer-time">{{ fmtDateTime(appDetail.reviewed_at) }}</span>
            </div>
          </div>
          <div class="cmm-sheet-actions">
            <button
              v-if="appDetail.status === 'pending'"
              class="cmm-btn cmm-btn-danger"
              :disabled="revoking === appDetail.id"
              @click="confirmRevoke = appDetail"
            >撤回申请</button>
            <button
              v-if="appDetail.status === 'rejected' && !appDetail.appeal_reason"
              class="cmm-btn cmm-btn-appeal"
              @click="appealApp = appDetail; appealReason = ''"
            >发起申诉</button>
            <button class="cmm-btn" @click="appDetail = null">关闭</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 撤回确认 Sheet -->
    <transition name="sheet">
      <div v-if="confirmRevoke" class="cmm-overlay" @click.self="confirmRevoke = null">
        <div class="cmm-sheet cmm-sheet-sm">
          <div class="cmm-sheet-title">确认撤回？</div>
          <div class="cmm-sheet-hint">撤回后申请将被删除，需重新提交。</div>
          <div class="cmm-sheet-actions">
            <button class="cmm-btn cmm-btn-danger" @click="doRevoke">确认撤回</button>
            <button class="cmm-btn" @click="confirmRevoke = null">取消</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 申诉 Sheet -->
    <transition name="sheet">
      <div v-if="appealApp" class="cmm-overlay" @click.self="appealApp = null">
        <div class="cmm-sheet">
          <div class="cmm-sheet-tag">发起申诉</div>
          <div class="cmm-sheet-title">{{ appealApp.metric_name }}</div>
          <textarea class="cmm-appeal-input" v-model="appealReason" placeholder="请描述申诉理由…" rows="4"></textarea>
          <div class="cmm-sheet-actions">
            <button class="cmm-btn cmm-btn-primary" :disabled="appealing" @click="submitAppeal">提交申诉</button>
            <button class="cmm-btn" @click="appealApp = null">取消</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- 提交确认 Sheet -->
    <transition name="sheet">
      <div v-if="submitConfirm" class="cmm-overlay" @click.self="submitConfirm = false">
        <div class="cmm-sheet cmm-sheet-sm">
          <div class="cmm-sheet-title">确认提交？</div>
          <div class="cmm-sheet-hint">提交后班委不可撤回，辅导员将收到本班审核结果。</div>
          <div class="cmm-sheet-actions">
            <button class="cmm-btn cmm-btn-primary" :disabled="submitLoading" @click="doSubmit">确认提交</button>
            <button class="cmm-btn" @click="submitConfirm = false">取消</button>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');

@keyframes fadeUp { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
@keyframes rowIn  { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:translateY(0); } }

.cmm-root { min-height:100%; background:var(--bg); padding-bottom:32px; }

.cmm-header { padding:24px 20px 14px; animation:fadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both; }
.cmm-title { font-family:'Lora',serif; font-size:26px; font-weight:400; color:var(--text); margin:0; }
.cmm-divider { height:1px; background:var(--border); margin:0 20px; }

/* Tabs */
.cmm-tabs {
  display:flex; padding:0 20px;
  border-bottom:1px solid var(--border); margin-bottom:4px;
  animation:fadeUp 0.32s cubic-bezier(0.22,1,0.36,1) 0.04s both;
}
.cmm-tab {
  flex:1; padding:12px 0; background:none; border:none;
  border-bottom:2px solid transparent; margin-bottom:-1px;
  font-size:13px; color:var(--text-faint); cursor:pointer; transition:all 0.15s;
}
.cmm-tab.active { color:var(--text); border-bottom-color:var(--text); font-weight:600; }

/* 空态 */
.cmm-empty { padding:48px 20px; text-align:center; color:var(--text-faint); font-size:14px; }

/* 申请列表 */
.cmm-list { padding:0 20px; }
.cmm-row { padding:14px 0; border-bottom:1px solid var(--border); cursor:pointer; animation:rowIn 0.36s cubic-bezier(0.22,1,0.36,1) both; }
.cmm-row:active { opacity:0.6; }
.cmm-row-main { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:5px; }
.cmm-metric { font-size:14px; font-weight:600; color:var(--text); flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.cmm-status-chip { font-size:11px; padding:2px 8px; border-radius:20px; flex-shrink:0; font-weight:600; }
.cmm-row-sub { display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:12px; color:var(--text-faint); }
.cmm-date { font-size:11px; flex:none; }
/* 审核人占满中间剩余宽度，姓名过长时省略而不是把日期挤下去 */
.cmm-reviewer { flex:1; min-width:0; text-align:right; font-size:11px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.cmm-reviewer-time { margin-left:8px; font-size:12px; color:var(--text-faint); }

/* 进度 */
.cmm-progress-row { padding:14px 20px; border-bottom:1px solid var(--border); }
.cmm-progress-top { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }
.cmm-progress-class { font-size:14px; font-weight:600; color:var(--text); }
.cmm-progress-stage { font-size:11px; color:var(--text-faint); }
.cmm-progress-track { height:4px; background:var(--border); border-radius:2px; overflow:hidden; margin-bottom:4px; }
.cmm-progress-fill { width:100%; height:100%; background:#C8392B; border-radius:2px; transform:scaleX(var(--progress, 0%)); transform-origin:left center; transition:transform 0.6s cubic-bezier(0.22,1,0.36,1); will-change:transform; }
.cmm-progress-pct { font-size:11px; color:var(--text-faint); text-align:right; }

/* 提交辅导员 */
.cmm-submit-wrap { padding:20px; }
.cmm-submit-msg {
  padding:10px 14px; border-radius:8px;
  background:rgba(46,125,82,0.10); color:#2E7D52;
  font-size:13px; margin-bottom:16px;
}
.cmm-submit-msg.error { background:rgba(200,57,43,0.08); color:#C8392B; }
.cmm-wf-card { border:1px solid var(--border); border-radius:12px; padding:20px; display:flex; flex-direction:column; gap:14px; }
.cmm-wf-row { display:flex; align-items:center; gap:12px; }
.cmm-wf-label { font-size:12px; color:var(--text-faint); }
.cmm-wf-val { font-size:14px; font-weight:600; color:var(--text); }
.cmm-wf-return { display:flex; align-items:flex-start; gap:10px; padding:10px 12px; background:rgba(200,57,43,0.08); border:1px solid rgba(200,57,43,0.35); border-radius:8px; }
.cmm-return-dot { width:16px; height:16px; border-radius:50%; background:#C8392B; color:#fff; font-size:10px; font-weight:700; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.cmm-return-title { font-size:12px; font-weight:600; color:#C8392B; }
.cmm-return-text  { font-size:12px; color:#C8392B; line-height:1.5; margin-top:2px; }
.cmm-wf-desc { font-size:13px; color:var(--text-muted); line-height:1.6; margin:0; }
.cmm-wf-btn {
  width:100%; padding:14px; background:var(--text); color:var(--bg);
  border:none; border-radius:10px; font-size:15px; font-weight:600;
  cursor:pointer; transition:opacity 0.15s;
}
.cmm-wf-btn:active { opacity:0.8; }
.cmm-wf-btn.disabled { background:var(--border); color:var(--text-faint); cursor:default; }

/* Sheets */
.cmm-overlay { position:fixed; inset:0; background:rgba(0,0,0,0.4); z-index:100; display:flex; align-items:flex-end; }
.cmm-sheet {
  width:100%; background:var(--bg); border-radius:18px 18px 0 0;
  padding:24px 20px calc(20px + env(safe-area-inset-bottom));
  display:flex; flex-direction:column; gap:14px;
  max-height:80vh; overflow-y:auto;
}
.cmm-sheet-sm { max-height:50vh; }
.cmm-sheet-tag { font-size:9px; letter-spacing:3px; text-transform:uppercase; color:var(--text-faint); }
.cmm-sheet-title { font-size:18px; font-weight:700; color:var(--text); line-height:1.3; }
.cmm-sheet-hint { font-size:13px; color:var(--text-faint); line-height:1.6; }
.cmm-sheet-scores { display:flex; align-items:center; gap:16px; }
.cmm-score-item { text-align:center; }
.cmm-score-val { font-family:'DM Serif Display',serif; font-size:36px; line-height:1; color:var(--text); }
.cmm-score-lbl { font-size:11px; color:var(--text-faint); margin-top:4px; }
.cmm-score-sep { width:1px; height:36px; background:var(--border); }
.cmm-remark-block {}
.cmm-remark-label { font-size:10px; letter-spacing:2px; text-transform:uppercase; color:var(--text-faint); margin-bottom:6px; }
.cmm-remark-text { font-size:13px; color:var(--text-muted); line-height:1.6; padding:10px 12px; background:var(--border); border-radius:8px; }
.cmm-sheet-actions { display:flex; flex-direction:column; gap:8px; }
.cmm-btn {
  width:100%; padding:13px; border:1px solid var(--border); border-radius:10px;
  font-size:14px; background:none; color:var(--text-muted); cursor:pointer;
  transition:background 0.15s; font-family:inherit;
}
.cmm-btn:active { background:var(--border); }
.cmm-btn:disabled { opacity:0.4; cursor:not-allowed; }
.cmm-btn-danger  { border-color:#C8392B; color:#C8392B; }
.cmm-btn-danger:active { background:rgba(200,57,43,0.08); }
.cmm-btn-appeal  { border-color:#1A6EA8; color:#1A6EA8; }
.cmm-btn-primary { background:var(--text); color:var(--bg); border-color:var(--text); font-weight:600; }
.cmm-btn-primary:active { opacity:0.8; }
.cmm-appeal-input {
  width:100%; border:1px solid var(--border); border-radius:10px;
  padding:12px; font-size:14px; color:var(--text); background:var(--bg);
  resize:none; line-height:1.6; box-sizing:border-box; font-family:inherit;
}
.cmm-appeal-input:focus { outline:none; border-color:var(--text-muted); }

.sheet-enter-active, .sheet-leave-active { transition:opacity 0.22s ease; }
.sheet-enter-active .cmm-sheet { transition:transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .cmm-sheet { transition:transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity:0; }
.sheet-enter-from .cmm-sheet, .sheet-leave-to .cmm-sheet { transform:translateY(100%); }
</style>
