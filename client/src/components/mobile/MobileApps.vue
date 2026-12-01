<script setup>
// computed 漏 import 会让整个「记录」页在 setup 阶段抛 ReferenceError，
// 底部导航还渲染得出来，但页面内容永远是一片空白 —— 打包不会报错，只能靠实机发现。
import { ref, computed, onMounted } from 'vue'
import { fetchProtectedAsset, parseAttachmentUrls, revokeProtectedAsset } from '../../utils/protectedAsset'
import { tierOptionKeyOfExtra, TIER_LABELS } from '../../utils/tierOptions'
import axios from 'axios'
import { readStoredUser } from '../../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()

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
  clearAttachmentPreview()
  detail.value = app
  // 预加载证明材料（走预览图，秒开）
  setTimeout(() => { parseAttachmentUrls(app.attachment_urls).forEach(u => { void loadAttachment(u) }) }, 0)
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
    ElMessage.success('已撤回申请')
  } catch (e) {
    // 此前失败完全静默：学生会以为撤回成功，实际上记录还在
    ElMessage.error('撤回失败：' + (e.response?.data?.message || e.message))
  }
  revoking.value = null
}

const APPEAL_TYPES = ['评分有误', '材料已补充', '规则理解差异', '其他']
const appealType = ref('')

async function submitAppeal() {
  const reason = appealReason.value.trim()
  // 服务端要求 10-500 字；不足 10 字会被 400 拒绝，此前移动端毫无反馈，
  // 学生以为已提交成功。这里前置校验并给出明确提示。
  if (reason.length < 10 || reason.length > 500) {
    ElMessage.warning('申诉理由需为 10 至 500 字')
    return
  }
  const app = appealApp.value
  appealing.value = true
  try {
    await axios.post(`${API}/appeals`, {
      application_id: app.id,
      // 与桌面端一致：把申诉类型拼进理由，便于审核人快速判断
      reason: appealType.value ? `【${appealType.value}】${reason}` : reason,
    }, { headers: { Authorization: `Bearer ${token()}` } })
    appealApp.value = null
    appealReason.value = ''
    appealType.value = ''
    await load()
    ElMessage.success('申诉已提交')
  } catch (e) {
    ElMessage.error('申诉提交失败：' + (e.response?.data?.message || e.message))
  }
  appealing.value = false
}

// ── 档位标签与证明材料 ──────────────────────────────────────────────
/** 学生申报/最终认定的是哪一档，例如「国家级·第3名」。 */
function tierLabelOf(app) {
  const e = app?.extra_data || {}
  if (e.tiered_label) return e.tiered_label
  const key = tierOptionKeyOfExtra(e)
  if (!key) return ''
  const [configKey, rank] = String(key).split('#')
  const level = TIER_LABELS[configKey] ?? configKey
  return rank ? `${level}·第${rank}名` : level
}

const attachmentUrls = computed(() => parseAttachmentUrls(detail.value?.attachment_urls))
const attachmentPreview = ref({})
let previewGeneration = 0

function attachmentSrc(url) { return attachmentPreview.value[url] || '' }

async function loadAttachment(url) {
  if (!url) return ''
  if (attachmentPreview.value[url]) return attachmentPreview.value[url]
  const generation = previewGeneration
  try {
    // 走预览图（长边 1600 的 JPEG）：原图常有 6MB，移动网络下要等十几秒
    const objectUrl = await fetchProtectedAsset(url)
    if (generation !== previewGeneration) { revokeProtectedAsset(objectUrl); return '' }
    attachmentPreview.value = { ...attachmentPreview.value, [url]: objectUrl }
    return objectUrl
  } catch {
    return ''
  }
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

function fmtDateTime(s) {
  if (!s) return ''
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return String(s).slice(0, 10)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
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
          <!-- 审核人：学生拿到结果的第一眼就该知道是谁审的。接口一直返回 reviewer_name，
               此前只有「记录」页列表不渲染，非要点进详情或翻时间线才看得到。 -->
          <span v-if="app.reviewer_name" class="map-reviewer">审核人 {{ app.reviewer_name }}</span>
          <span class="map-date">{{ fmtDate(app.reviewed_at || app.created_at) }}</span>
        </div>
      </div>
    </div>

    <!-- 详情 Sheet -->
    <transition name="sheet">
      <div v-if="detail" class="map-overlay" @click.self="detail = null">
        <div class="map-sheet">
          <div class="map-sheet-tag">申报详情</div>
          <div class="map-sheet-title">{{ detail.metric_name }}</div>
          <!-- 认定档位：此前学生看不到自己报的是哪一档 -->
          <div class="map-tier-tag" v-if="tierLabelOf(detail)">{{ tierLabelOf(detail) }}</div>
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

          <!-- 审核人：一个班有多名班委，谁审的、什么时候审的必须能查到 -->
          <div class="map-sheet-remark" v-if="detail.reviewer_name || detail.reviewed_at">
            <div class="map-remark-label">审核人</div>
            <div class="map-remark-text">
              {{ detail.reviewer_name || '—' }}
              <span v-if="detail.reviewed_at" class="map-reviewer-time">{{ fmtDateTime(detail.reviewed_at) }}</span>
            </div>
          </div>

          <!-- 证明材料：学生回看自己上传的佐证 -->
          <div class="map-att" v-if="attachmentUrls.length">
            <div class="map-remark-label">证明材料（{{ attachmentUrls.length }}）</div>
            <div class="map-att-list">
              <div v-for="url in attachmentUrls" :key="url" class="map-att-item">
                <img
                  v-if="attachmentSrc(url)"
                  :src="attachmentSrc(url)"
                  class="map-att-img"
                  alt="证明材料"
                  @click="openImage(url)"
                />
                <div v-else class="map-att-img map-att-loading" @click="openImage(url)">加载中…</div>
              </div>
            </div>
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
                <span class="map-tl-time">{{ fmtDateTime(lg.created_at) }}</span>
                <!-- 每一步的审核意见：此前只渲染状态，学生看不到驳回理由 -->
                <div class="map-tl-comment">{{ lg.comment || '该环节未提供理由' }}</div>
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

    <!-- 图片查看器 -->
    <transition name="sheet">
      <div v-if="imageVisible" class="map-viewer" @click="imageVisible = false">
        <img :src="currentImage" class="map-viewer-img" alt="证明材料大图" />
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
          <!-- 申诉类型：与桌面端一致，便于审核人快速判断 -->
          <div class="map-appeal-types">
            <button
              v-for="t in APPEAL_TYPES" :key="t"
              class="map-appeal-type"
              :class="{ active: appealType === t }"
              @click="appealType = appealType === t ? '' : t"
            >{{ t }}</button>
          </div>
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
/* 认定档位标签 */
.map-tier-tag {
  display: inline-block; margin-top: 6px; padding: 2px 10px; border-radius: 10px;
  background: rgba(200,57,43,0.1); color: var(--m-accent);
  font-size: 12px; font-weight: 600;
}
/* 时间线里的审核意见 */
.map-tl-comment { font-size: 12px; color: var(--m-text-muted); margin-top: 2px; line-height: 1.4; }
/* 证明材料 */
.map-att { margin-top: 12px; }
.map-att-list { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.map-att-item { width: 84px; height: 84px; border-radius: 8px; overflow: hidden; }
.map-att-img { width: 100%; height: 100%; object-fit: cover; display: block; }
.map-att-loading {
  display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,0.04); color: var(--m-text-faint); font-size: 11px;
}
.map-viewer {
  position: fixed; inset: 0; z-index: 999; background: rgba(0,0,0,0.9);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.map-viewer-img { max-width: 100%; max-height: 100%; object-fit: contain; }
/* 申诉类型 */
.map-appeal-types { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.map-appeal-type {
  padding: 6px 12px; border: 1px solid var(--border); border-radius: 14px;
  background: transparent; color: var(--m-text); font-size: 12px; min-height: 32px;
}
.map-appeal-type.active { border-color: var(--m-accent); color: var(--m-accent); font-weight: 600; }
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
  gap: 6px;
}
.map-score {
  font-size: 12px;
  color: var(--text-faint);
}
/* 审核人紧跟在分数后面、日期之前；日期仍顶到最右 */
.map-reviewer {
  font-size: 11px;
  color: var(--text-faint);
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}
.map-reviewer-time { margin-left: 8px; font-size: 12px; color: var(--text-faint); }
.map-date {
  font-size: 11px;
  color: var(--text-faint);
  flex: none;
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
