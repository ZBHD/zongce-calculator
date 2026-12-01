<script setup>
import { ref, onMounted } from 'vue'
import { tierOptionKeyOfExtra, TIER_LABELS } from '../utils/tierOptions'
import { fetchProtectedAsset, parseAttachmentUrls, revokeProtectedAsset } from '../utils/protectedAsset'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'
import { readStoredUser } from '../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const user = readStoredUser()
const token = () => localStorage.getItem('token')

const myApps = ref([])
const loading = ref(false)
const revoking = ref(null)
const semId = ref(null)
const pdfDownloading = ref(false)

/** 审核时间精确到分钟：同一天多名班委审同一条，只显示日期分不清先后。 */
function fmtDateTime(s) {
  if (!s) return ''
  const d = new Date(String(s).replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return String(s).slice(0, 16)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// 时间线
const timelineVisible = ref(false)
const timelineApp = ref(null)
const timelineLogs = ref([])
const timelineLoading = ref(false)

const statusMap = {
  pending:   { label: '待审核', color: '#E6A23C' },
  approved:  { label: '已通过', color: 'var(--green)' },
  rejected:  { label: '已驳回', color: 'var(--accent)' },
  appealing: { label: '申诉中', color: '#F59E0B' },
}

// 申诉
const appealVisible = ref(false)
const appealApp = ref(null)
const appealType = ref('')
const appealReason = ref('')
const appealing = ref(false)
const APPEAL_TYPES = ['评分有误', '材料已补充', '规则理解差异', '其他']

function openAppeal(app) {
  appealApp.value = app
  appealType.value = ''
  appealReason.value = ''
  appealVisible.value = true
}

async function submitAppeal() {
  if (!appealType.value) { ElMessage.warning('请选择申诉类型'); return }
  if (!appealReason.value.trim()) { ElMessage.warning('请填写申诉理由'); return }
  appealing.value = true
  try {
    await axios.post(`${API}/appeals`, {
      application_id: appealApp.value.id,
      user_id: user.id,
      reason: `【${appealType.value}】${appealReason.value.trim()}`,
      attachment_urls: [],
    }, { headers: { Authorization: `Bearer ${token()}` } })
    ElMessage.success('申诉已提交，等待复核')
    appealVisible.value = false
    await loadApps()
  } catch (e) {
    ElMessage.error('申诉失败：' + (e.response?.data?.message || e.message))
  } finally {
    appealing.value = false
  }
}

async function loadApps() {
  if (!user.id) return
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` },
    }).catch(() => ({ data: {} }))
    const _semId = semRes.data?.data?.id
    semId.value = _semId ?? null
    const url = _semId
      ? `${API}/applications?user_id=${user.id}&semester_id=${_semId}`
      : `${API}/applications?user_id=${user.id}`
    const { data } = await axios.get(url, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    myApps.value = data.data
  } catch {
    ElMessage.error('加载申请记录失败')
  } finally {
    loading.value = false
  }
}

// ── 认定档位与证明材料 ──────────────────────────────────────────────
// 学生此前看不到自己申报/最终认定的档位，也无法回看上传的证明材料。
function tierLabelOf(app) {
  const e = app?.extra_data || {}
  if (e.tiered_label) return e.tiered_label
  const key = tierOptionKeyOfExtra(e)
  if (!key) return ''
  const [configKey, rank] = String(key).split('#')
  const level = TIER_LABELS[configKey] ?? configKey
  return rank ? `${level}·第${rank}名` : level
}

const attachmentPreview = ref({})
let previewGeneration = 0
function attachmentSrc(url) { return attachmentPreview.value[url] || '' }
function attachmentsOf(app) { return parseAttachmentUrls(app?.attachment_urls) }

async function loadAttachment(url) {
  if (!url || attachmentPreview.value[url]) return attachmentPreview.value[url] || ''
  const generation = previewGeneration
  try {
    // 走预览图（长边 1600 的 JPEG），原图常有 6MB，直接取要等十几秒
    const objectUrl = await fetchProtectedAsset(url)
    if (generation !== previewGeneration) { revokeProtectedAsset(objectUrl); return '' }
    attachmentPreview.value = { ...attachmentPreview.value, [url]: objectUrl }
    return objectUrl
  } catch { return '' }
}
function clearAttachmentPreview() {
  previewGeneration += 1
  Object.values(attachmentPreview.value).forEach(revokeProtectedAsset)
  attachmentPreview.value = {}
}
const imageVisible = ref(false)
const currentImage = ref('')
async function openImage(url) {
  const src = await loadAttachment(url)
  if (!src) { ElMessage.error('附件加载失败'); return }
  currentImage.value = src
  imageVisible.value = true
}
const attachVisible = ref(false)
const attachApp = ref(null)
function openAttachments(app) {
  clearAttachmentPreview()
  attachApp.value = app
  attachVisible.value = true
  attachmentsOf(app).forEach(u => { void loadAttachment(u) })
}

async function revokeApp(app) {
  try {
    await ElMessageBox.confirm(`确认撤回「${app.metric_name}」申请？`, '撤回申请', {
      confirmButtonText: '撤回', cancelButtonText: '取消', type: 'warning',
    })
  } catch { return }
  revoking.value = app.id
  try {
    await axios.delete(`${API}/applications/${app.id}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    ElMessage.success('已撤回申请')
    await loadApps()
  } catch (e) {
    ElMessage.error('撤回失败：' + (e.response?.data?.message || e.message))
  } finally {
    revoking.value = null
  }
}

async function openTimeline(app) {
  timelineApp.value = app
  timelineVisible.value = true
  timelineLogs.value = []
  timelineLoading.value = true
  try {
    const { data } = await axios.get(`${API}/applications/${app.id}/logs`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    timelineLogs.value = data.data || []
  } catch {
    ElMessage.error('加载时间线失败')
  } finally {
    timelineLoading.value = false
  }
}

async function downloadPDF() {
  if (!semId.value) { ElMessage.warning('暂无活跃学期'); return }
  pdfDownloading.value = true
  try {
    const res = await axios.get(
      `${API}/export/report/${user.id}/${semId.value}`,
      { headers: { Authorization: `Bearer ${token()}` }, responseType: 'blob' }
    )
    const url = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = url
    a.download = `综测报告.pdf`
    a.click()
    URL.revokeObjectURL(url)
  } catch {
    ElMessage.error('下载失败，请稍后重试')
  } finally {
    pdfDownloading.value = false
  }
}

onMounted(loadApps)
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <span class="panel-title">我的申请记录</span>
      <span class="panel-sub">查看申报状态、发起申诉或撤回待审核申请</span>
      <button
        class="pdf-dl-btn"
        :disabled="pdfDownloading || !semId"
        @click="downloadPDF"
      >
        <svg v-if="!pdfDownloading" class="dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        {{ pdfDownloading ? '生成中…' : '下载综测报告' }}
      </button>
    </div>
    <div class="divider"></div>

    <div v-if="loading" class="state-center">加载中…</div>
    <div v-else-if="myApps.length === 0" class="state-center muted">暂无申请记录</div>

    <div v-else class="app-list">
      <div
        v-for="app in myApps"
        :key="app.id"
        class="app-row"
      >
        <div class="app-main">
          <span class="app-name">{{ app.metric_name }}</span>
          <div class="app-right">
            <span
              v-if="app.status === 'rejected' && app.review_remark"
              style="color:var(--accent);font-size:13px;margin-right:6px"
            >{{ app.review_remark.slice(0, 50) }}{{ app.review_remark.length > 50 ? '…' : '' }}</span>
            <span
              class="app-status"
              :class="app.status"
            >{{ statusMap[app.status]?.label }}</span>
            <button class="timeline-btn" @click="openTimeline(app)">时间线</button>
            <button v-if="attachmentsOf(app).length" class="timeline-btn" @click="openAttachments(app)">查看材料（{{ attachmentsOf(app).length }}）</button>
            <button
              v-if="app.status === 'pending'"
              class="revoke-btn"
              :disabled="revoking === app.id"
              @click="revokeApp(app)"
            >{{ revoking === app.id ? '…' : '撤回' }}</button>
            <button
              v-if="app.status === 'rejected'"
              class="appeal-btn"
              @click="openAppeal(app)"
            >申诉</button>
          </div>
        </div>
        <div class="app-meta">
          <span>申报 <b>{{ app.score_claimed }}</b> 分</span>
          <span v-if="app.status === 'approved'"> · 批准 <b>{{ app.score_approved }}</b> 分</span>
          <!-- 审核人之前只在时间线弹窗里能看到，列表上完全没有 —— 学生拿到结果的第一眼
               就该知道「是谁审的、什么时候审的」。接口一直在返回 reviewer_name/reviewed_at，
               只是没渲染。撤回/申诉的入口仍然在右侧按钮区，不受影响。 -->
          <span v-if="app.reviewer_name || app.reviewed_at" class="app-reviewer">
             · 审核人 <b>{{ app.reviewer_name || '—' }}</b>
            <span v-if="app.reviewed_at"> · {{ fmtDateTime(app.reviewed_at) }}</span>
          </span>
          <span v-if="app.review_remark" class="remark"> · {{ app.review_remark }}</span>
          <span class="time">{{ new Date(app.created_at).toLocaleDateString('zh-CN') }}</span>
        </div>
      </div>
    </div>
  </div>

  <!-- 证明材料弹窗 -->
  <div v-if="attachVisible" class="tl-mask" @click.self="attachVisible = false">
    <div class="tl-modal">
      <div class="tl-head">
        <span class="tl-title">{{ attachApp?.metric_name }} · 证明材料</span>
        <button class="tl-close" @click="attachVisible = false">×</button>
      </div>
      <div class="att-grid">
        <div v-for="url in attachmentsOf(attachApp)" :key="url" class="att-cell">
          <img v-if="attachmentSrc(url)" :src="attachmentSrc(url)" class="att-img" alt="证明材料" @click="openImage(url)" />
          <div v-else class="att-img att-loading" @click="openImage(url)">加载中…</div>
        </div>
      </div>
    </div>
  </div>

  <!-- 图片大图 -->
  <div v-if="imageVisible" class="tl-mask img-mask" @click="imageVisible = false">
    <img :src="currentImage" class="img-full" alt="证明材料大图" />
  </div>

  <!-- 时间线弹窗 -->
  <div v-if="timelineVisible" class="tl-mask" @click.self="timelineVisible = false">
    <div class="tl-panel">
      <div class="tl-head">
        <span class="tl-title">{{ timelineApp?.metric_name }} · 审核进度</span>
        <button class="tl-close" @click="timelineVisible = false">×</button>
      </div>
      <div class="tl-divider"></div>
      <div v-if="timelineLoading" class="tl-loading">加载中…</div>
      <div v-else-if="!timelineLogs.length" class="tl-loading">暂无记录</div>
      <div v-else class="tl-list">
        <div v-for="(log, i) in timelineLogs" :key="i" class="tl-item">
          <div class="tl-dot" :class="log.status"></div>
          <div class="tl-line" v-if="i < timelineLogs.length - 1"></div>
          <div class="tl-content">
            <div class="tl-row">
              <span class="tl-status-tag" :class="log.status">{{ { pending: '待审核', approved: '已通过', rejected: '已驳回', submitted: '已提交' }[log.status] || log.status }}</span>
              <span class="tl-time">{{ new Date(log.created_at).toLocaleString('zh-CN', { hour12: false }) }}</span>
            </div>
            <div class="tl-remark" v-if="log.comment">{{ log.comment }}</div>
            <div class="tl-remark" v-else style="color:var(--text-muted)">该用户未提供理由</div>
            <div class="tl-operator" v-if="log.operator_name">操作人：{{ log.operator_name }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 申诉对话框 -->
  <div v-if="appealVisible" class="tl-mask" @click.self="appealVisible = false">
    <div class="tl-panel" style="max-width:420px">
      <div class="tl-head">
        <span class="tl-title">申诉 · {{ appealApp?.metric_name }}</span>
        <button class="tl-close" @click="appealVisible = false">×</button>
      </div>
      <div style="padding:20px 24px 24px;display:flex;flex-direction:column;gap:14px">
        <div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;letter-spacing:0.5px">申诉类型</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button
              v-for="t in APPEAL_TYPES" :key="t"
              class="appeal-type-btn"
              :class="{ active: appealType === t }"
              @click="appealType = t"
            >{{ t }}</button>
          </div>
        </div>
        <div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;letter-spacing:0.5px">申诉理由</div>
          <textarea
            v-model="appealReason"
            class="appeal-textarea"
            placeholder="请详细说明申诉理由…"
            rows="4"
          />
        </div>
        <button class="appeal-submit-btn" :disabled="appealing" @click="submitAppeal">
          {{ appealing ? '提交中…' : '提交申诉' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');
* { box-sizing: border-box; }

.panel { padding: 40px 48px; font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.panel-head { display: flex; align-items: baseline; gap: 16px; margin-bottom: 20px; }
.pdf-dl-btn {
  margin-left: auto;
  padding: 6px 14px 6px 11px;
  font-size: 13px;
  font-weight: 500;
  color: var(--accent);
  background: transparent;
  border: 1.5px solid var(--accent);
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  line-height: 1;
}
.pdf-dl-btn .dl-icon {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
  display: block;
}
.pdf-dl-btn:hover:not(:disabled) { background: var(--accent); color: #fff; }
.pdf-dl-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.panel-sub { font-size: 12px; color: var(--text-faint); letter-spacing: 0.5px; }
.report-btn {
  margin-left: auto;
  background: var(--accent); color: #fff; border: none;
  font-size: 12px; padding: 5px 14px; cursor: pointer;
  letter-spacing: 1px; font-family: inherit; transition: background 0.15s;
}
.report-btn:hover:not(:disabled) { background: #a82e24; }
.report-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.panel-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 24px;
  font-weight: 700;
  color: var(--text);
}
.divider { height: 1px; background: var(--border); margin-bottom: 32px; }
.state-center { padding: 60px 0; text-align: center; font-size: 14px; color: var(--text-faint); }
.app-list { display: flex; flex-direction: column; gap: 0; }
.app-row {
  padding: 18px 0;
  border-bottom: 1px solid var(--border-light);
  transition: background 0.15s;
}
.app-row:last-child { border-bottom: none; }
.app-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.app-right { display: flex; align-items: center; gap: 10px; }
.app-name { font-size: 15px; color: var(--text); font-weight: 500; }
.app-status { font-size: 11px; font-weight: 600; padding: 2px 8px; letter-spacing: 0.5px; border-radius: 2px; flex-shrink: 0; }
.app-status.pending   { color: #92600A; background: #FEF3C7; border: 1px solid #F59E0B; }
.app-status.approved  { color: #14532D; background: #DCFCE7; border: 1px solid var(--green); }
.app-status.rejected  { color: #7F1D1D; background: #FEE2E2; border: 1px solid var(--accent); }
.app-status.appealing { color: #78350F; background: #FFF7ED; border: 1px solid #F59E0B; }
.dark .app-status.pending   { color: #FCD34D; background: rgba(245,158,11,0.15); border-color: rgba(245,158,11,0.4); }
.dark .app-status.approved  { color: #86EFAC; background: rgba(76,175,125,0.15); border-color: rgba(76,175,125,0.4); }
.dark .app-status.rejected  { color: #FCA5A5; background: rgba(224,90,74,0.15); border-color: rgba(224,90,74,0.4); }
.dark .app-status.appealing { color: #FCD34D; background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.35); }
.app-meta { font-size: 12px; color: var(--text-muted); display: flex; gap: 0; flex-wrap: wrap; align-items: center; }
.app-meta span { margin-right: 4px; }
.app-meta b { color: var(--text); }
.remark { color: var(--accent); }
.time { margin-left: auto; color: var(--text-faint); }
.app-reviewer { color: var(--text-muted); }
.revoke-btn {
  background: none;
  border: 1px solid rgba(200,57,43,0.4);
  color: var(--accent);
  font-size: 11px;
  padding: 3px 9px;
  cursor: pointer;
  letter-spacing: 0.5px;
  transition: all 0.15s;
  font-family: inherit;
}
.revoke-btn:hover:not(:disabled) { background: var(--accent); color: var(--bg); }
.revoke-btn:disabled { opacity: 0.4; cursor: not-allowed; }

.appeal-btn {
  background: none;
  border: 1px solid rgba(245,158,11,0.5);
  color: #F59E0B;
  font-size: 11px;
  padding: 3px 9px;
  cursor: pointer;
  letter-spacing: 0.5px;
  transition: all 0.15s;
  font-family: inherit;
}
.appeal-btn:hover { background: #F59E0B; color: #fff; }

.appeal-type-btn {
  background: none;
  border: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 12px;
  padding: 4px 12px;
  cursor: pointer;
  font-family: inherit;
  transition: all 0.15s;
}
.appeal-type-btn.active { background: #F59E0B; color: #fff; border-color: #F59E0B; }
.appeal-type-btn:hover:not(.active) { border-color: #F59E0B; color: #F59E0B; }

.appeal-textarea {
  width: 100%;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-family: inherit;
  font-size: 13px;
  padding: 8px 10px;
  resize: vertical;
  outline: none;
  transition: border-color 0.15s;
}
.appeal-textarea:focus { border-color: #F59E0B; }

.appeal-submit-btn {
  background: #F59E0B;
  color: #fff;
  border: none;
  font-size: 13px;
  padding: 8px 0;
  cursor: pointer;
  font-family: inherit;
  letter-spacing: 1px;
  transition: background 0.15s;
}
.appeal-submit-btn:hover:not(:disabled) { background: #d97706; }
.appeal-submit-btn:disabled { opacity: 0.4; cursor: not-allowed; }

/* 档位标签 */
.tier-tag {
  display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 9px;
  background: rgba(200,57,43,0.1); color: var(--accent); font-size: 11px; font-weight: 600;
}
/* 证明材料 */
.att-grid { display: flex; flex-wrap: wrap; gap: 10px; padding: 16px 20px; }
.att-cell { width: 96px; height: 96px; border-radius: 8px; overflow: hidden; }
.att-img { width: 100%; height: 100%; object-fit: cover; display: block; cursor: zoom-in; }
.att-loading { display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.04); color: var(--text-faint); font-size: 12px; }
.img-mask { background: rgba(0,0,0,0.88); display: flex; align-items: center; justify-content: center; }
.img-full { max-width: 92vw; max-height: 92vh; object-fit: contain; }
/* 时间线按钮 */
.timeline-btn {
  background: none;
  border: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 11px;
  padding: 3px 9px;
  cursor: pointer;
  letter-spacing: 0.5px;
  transition: all 0.15s;
  font-family: inherit;
}
.timeline-btn:hover { border-color: var(--text); color: var(--text); }

/* 时间线弹窗 */
.tl-mask {
  position: fixed; inset: 0; background: rgba(26,26,26,0.4);
  z-index: 600; display: flex; justify-content: flex-end;
  backdrop-filter: blur(2px);
}
.tl-panel {
  width: 380px; height: 100vh; background: var(--bg);
  overflow-y: auto; padding: 40px 32px;
  animation: tlSlideIn 0.22s ease;
}
@keyframes tlSlideIn { from { transform: translateX(40px); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
.tl-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; }
.tl-title { font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text); }
.tl-close { background: none; border: none; font-size: 22px; color: var(--text-faint); cursor: pointer; transition: color 0.15s; line-height: 1; }
.tl-close:hover { color: var(--text); }
.tl-divider { height: 1px; background: var(--border); margin-bottom: 28px; }
.tl-loading { font-size: 13px; color: var(--text-faint); text-align: center; padding: 40px 0; }
.tl-list { display: flex; flex-direction: column; }
.tl-item { display: flex; gap: 16px; position: relative; padding-bottom: 28px; }
.tl-item:last-child { padding-bottom: 0; }
.tl-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; margin-top: 4px; background: var(--border); }
.tl-dot.approved { background: var(--green); }
.tl-dot.rejected { background: var(--accent); }
.tl-dot.pending { background: #E6A23C; }
.tl-dot.submitted { background: var(--text-muted); }
.tl-line { position: absolute; left: 4px; top: 16px; bottom: 0; width: 1px; background: var(--border-light); }
.tl-content { flex: 1; }
.tl-row { display: flex; align-items: center; gap: 10px; margin-bottom: 4px; }
.tl-status-tag { font-size: 11px; padding: 1px 7px; letter-spacing: 0.5px; }
.tl-status-tag.approved { color: var(--green); border: 1px solid rgba(46,125,82,0.3); }
.tl-status-tag.rejected { color: var(--accent); border: 1px solid rgba(200,57,43,0.3); }
.tl-status-tag.pending { color: #E6A23C; border: 1px solid rgba(230,162,60,0.3); }
.tl-status-tag.submitted { color: var(--text-muted); border: 1px solid var(--border); }
.tl-time { font-size: 11px; color: var(--text-faint); margin-left: auto; }
.tl-remark { font-size: 12px; color: var(--accent); margin-top: 2px; }
.tl-operator { font-size: 11px; color: var(--text-faint); margin-top: 2px; }

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.panel-head { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.apps-list  { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }</style>
