<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')

async function axiosDownload(url, filename) {
  const r = await axios.get(url, {
    headers: { Authorization: `Bearer ${token()}` },
    responseType: 'blob',
  })
  // 检查是否返回了 JSON 错误（content-type 不是 octet/zip/excel）
  const ct = r.headers['content-type'] || ''
  if (ct.includes('application/json')) {
    const text = await r.data.text()
    const j = JSON.parse(text)
    throw new Error(j.message || '下载失败')
  }
  const blobUrl = URL.createObjectURL(r.data)
  const a = document.createElement('a')
  a.href = blobUrl; a.download = filename; a.click()
  URL.revokeObjectURL(blobUrl)
}

const classes = ref([])
const semId = ref(null)
const loading = ref(false)
const expandedReturn = ref(null)
const returnReason = ref('')
const actionMsg = ref('')
const submittingClass = ref(null)

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '待确认',
  counselor_confirmed: '已确认',
  college_submitted: '院已提交',
  finalized: '已完成',
}

const stageKey = {
  student_filling: 'filling',
  class_submitted: 'pending',
  counselor_confirmed: 'confirmed',
  college_submitted: 'submitted',
  finalized: 'done',
}

async function fetchData() {
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` },
    }).catch(() => ({ data: {} }))
    semId.value = semRes.data?.data?.id
    if (!semId.value) return
    const { data } = await axios.get(
      `${API}/workflow/overview?semester_id=${semId.value}`,
      { headers: { Authorization: `Bearer ${token()}` } }
    )
    classes.value = data.data || []
  } finally {
    loading.value = false
  }
}

async function confirmClass(class_name) {
  if (!window.confirm(`确认提交「${class_name}」给院学工办？`)) return
  submittingClass.value = class_name
  try {
    await axios.post(
      `${API}/workflow/counselor-confirm`,
      { semester_id: semId.value, class_name },
      { headers: { Authorization: `Bearer ${token()}` } }
    )
    actionMsg.value = `「${class_name}」已提交给院学工办`
    await fetchData()
  } catch (e) {
    actionMsg.value = e.response?.data?.message || '提交失败'
  } finally {
    submittingClass.value = null
  }
}

async function doReturn(class_name) {
  if (!returnReason.value.trim()) {
    actionMsg.value = '请填写退回原因'
    return
  }
  try {
    await axios.post(
      `${API}/workflow/return`,
      { semester_id: semId.value, class_name, return_reason: returnReason.value },
      { headers: { Authorization: `Bearer ${token()}` } }
    )
    actionMsg.value = `「${class_name}」已退回给班委`
    expandedReturn.value = null
    returnReason.value = ''
    await fetchData()
  } catch (e) {
    actionMsg.value = e.response?.data?.message || '退回失败'
  }
}

function toggleReturn(class_name) {
  if (expandedReturn.value === class_name) {
    expandedReturn.value = null
    returnReason.value = ''
  } else {
    expandedReturn.value = class_name
    returnReason.value = ''
  }
}

const summary = computed(() => {
  const total = classes.value.length
  const pending = classes.value.filter(c => c.stage === 'class_submitted').length
  const confirmed = classes.value.filter(c => ['counselor_confirmed','college_submitted','finalized'].includes(c.stage)).length
  return { total, pending, confirmed }
})

function downloadUrl(url) {
  const a = document.createElement('a')
  a.href = url
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

async function downloadRanking(class_name) {
  if (!semId.value) { actionMsg.value = '当前无激活学期'; return }
  try {
    await axiosDownload(`${API}/export/ranking/${semId.value}?class_name=${encodeURIComponent(class_name)}`, `${class_name}综合测评排名.xlsx`)
  } catch (e) { actionMsg.value = e.message || '下载失败' }
}

async function downloadAcademic(class_name) {
  if (!semId.value) { actionMsg.value = '当前无激活学期'; return }
  try {
    await axiosDownload(`${API}/export/academic/${semId.value}?class_name=${encodeURIComponent(class_name)}`, `${class_name}学习成绩排名.xlsx`)
  } catch (e) { actionMsg.value = e.message || '下载失败' }
}

async function downloadClassFiles(class_name) {
  if (!semId.value) { actionMsg.value = '当前无激活学期'; return }
  actionMsg.value = `正在打包「${class_name}」…`
  try {
    await axiosDownload(`${API}/export/counselor-class-package/${semId.value}?class_name=${encodeURIComponent(class_name)}`, `${class_name}_材料包.zip`)
    actionMsg.value = `「${class_name}」下载完成`
  } catch (e) { actionMsg.value = e.message || '下载失败' }
}

async function downloadPackage() {
  if (!semId.value) { actionMsg.value = '当前无激活学期'; return }
  if (!classes.value.length) { actionMsg.value = '暂无班级数据'; return }
  actionMsg.value = `开始下载全部 ${classes.value.length} 个班级…`
  let done = 0
  for (const cls of classes.value) {
    try {
      await axiosDownload(`${API}/export/counselor-class-package/${semId.value}?class_name=${encodeURIComponent(cls.class_name)}`, `${cls.class_name}_材料包.zip`)
      done++
      actionMsg.value = `已下载 ${done}/${classes.value.length}：${cls.class_name}`
    } catch (e) {
      actionMsg.value = `「${cls.class_name}」下载失败：${e.message}`
    }
  }
  actionMsg.value = `全部下载完成（${done}/${classes.value.length} 个班级）`
}

onMounted(fetchData)
</script>

<template>
  <div class="ch-root">
    <div class="ch-header">
      <div class="ch-header-inner">
        <div class="ch-eyebrow">COUNSELOR DASHBOARD</div>
        <h1 class="ch-title">管辖班级</h1>
        <p class="ch-sub">进度总览 · 审核管理 · 提交确认</p>
      </div>
      <div class="ch-stats">
        <div class="ch-stat">
          <div class="ch-stat-num">{{ summary.total }}</div>
          <div class="ch-stat-label">管辖班级</div>
        </div>
        <div class="ch-stat accent">
          <div class="ch-stat-num">{{ summary.pending }}</div>
          <div class="ch-stat-label">待确认</div>
        </div>
        <div class="ch-stat green">
          <div class="ch-stat-num">{{ summary.confirmed }}</div>
          <div class="ch-stat-label">已确认</div>
        </div>
        <button v-if="semId" class="ch-pkg-btn" @click="downloadPackage">打包全部材料</button>
      </div>
    </div>

    <div class="ch-msg" v-if="actionMsg" @click="actionMsg = ''">
      {{ actionMsg }} <span class="ch-msg-close">×</span>
    </div>

    <div class="ch-body">
      <div v-if="loading" class="ch-loading">加载中…</div>
      <div v-else-if="!classes.length" class="ch-empty">
        暂无班级数据，请联系管理员配置辅导员–班级关系
      </div>

      <div v-else class="ch-grid">
        <div
          v-for="cls in classes"
          :key="cls.class_name"
          class="ch-card"
          :class="'card-' + (stageKey[cls.stage] || 'filling')"
        >
          <!-- 卡片顶行 -->
          <div class="ch-card-top">
            <div class="ch-card-left">
              <div class="ch-card-name">{{ cls.class_name }}</div>
              <div class="ch-stage-badge" :class="'badge-' + (stageKey[cls.stage] || 'filling')">
                {{ stageLabel[cls.stage] || '填报中' }}
              </div>
            </div>
            <div class="ch-card-right">
              <div class="ch-progress-num">
                <span class="ch-prog-main">{{ cls.submitted_students }}</span>
                <span class="ch-prog-sep">/</span>
                <span class="ch-prog-total">{{ cls.total_students }}</span>
              </div>
              <div class="ch-prog-unit">人已填报</div>
            </div>
          </div>

          <!-- 进度条 -->
          <div class="ch-bar-track">
            <div
              class="ch-bar-fill"
              :class="'fill-' + (stageKey[cls.stage] || 'filling')"
              :style="{ width: cls.total_students ? (cls.submitted_students / cls.total_students * 100) + '%' : '0%' }"
            ></div>
          </div>

          <!-- 退回原因提示 -->
          <div v-if="cls.return_reason" class="ch-return-info">
            <span class="ch-return-icon">↩</span>
            上次退回：{{ cls.return_reason }}
          </div>

          <!-- 操作区：仅班委已提交时显示 -->
          <div v-if="cls.stage === 'class_submitted'" class="ch-actions">
            <button
              class="ch-btn ch-btn-confirm"
              :disabled="submittingClass === cls.class_name"
              @click="confirmClass(cls.class_name)"
            >
              {{ submittingClass === cls.class_name ? '提交中…' : '确认提交院学工办' }}
            </button>
            <button
              class="ch-btn ch-btn-return"
              :class="{ active: expandedReturn === cls.class_name }"
              @click="toggleReturn(cls.class_name)"
            >
              退回班委
            </button>
          </div>

          <!-- 退回表单 -->
          <div v-if="expandedReturn === cls.class_name" class="ch-return-form">
            <textarea
              v-model="returnReason"
              class="ch-textarea"
              placeholder="请说明退回原因（必填）…"
              rows="2"
            ></textarea>
            <div class="ch-return-actions">
              <button class="ch-btn ch-btn-do-return" @click="doReturn(cls.class_name)">确认退回</button>
              <button class="ch-btn ch-btn-cancel" @click="toggleReturn(cls.class_name)">取消</button>
            </div>
          </div>

          <!-- 文件下载区 -->
          <div v-if="semId" class="ch-downloads">
            <button class="ch-dl-btn" @click="downloadRanking(cls.class_name)">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              综测排名
            </button>
            <button class="ch-dl-btn" @click="downloadAcademic(cls.class_name)">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              学习成绩
            </button>
            <button class="ch-dl-btn ch-dl-all" @click="downloadClassFiles(cls.class_name)">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              材料包
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&display=swap');

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes cardIn {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: translateY(0); }
}

.ch-root {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg);
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

/* ── Header ── */
.ch-header {
  flex-shrink: 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 44px 56px 28px;
  border-bottom: 1px solid var(--border);
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.ch-header-inner {}
.ch-eyebrow {
  font-size: 9px;
  letter-spacing: 4px;
  color: var(--text-faint);
  text-transform: uppercase;
  margin-bottom: 8px;
}
.ch-title {
  font-family: 'DM Serif Display', serif;
  font-size: 38px;
  font-weight: 400;
  color: var(--text);
  line-height: 1;
  margin-bottom: 6px;
}
.ch-sub {
  font-size: 12px;
  color: var(--text-muted);
  letter-spacing: 0.5px;
}

/* 统计数字 */
.ch-stats {
  display: flex;
  gap: 32px;
  align-items: flex-end;
}
.ch-stat {
  text-align: right;
}
.ch-stat-num {
  font-family: 'DM Serif Display', serif;
  font-size: 36px;
  color: var(--text-muted);
  line-height: 1;
}
.ch-stat.accent .ch-stat-num { color: #D4892A; }
.ch-stat.green  .ch-stat-num { color: var(--green); }
.ch-stat-label {
  font-size: 10px;
  letter-spacing: 1.5px;
  color: var(--text-faint);
  text-transform: uppercase;
  margin-top: 3px;
}

/* ── Toast ── */
.ch-msg {
  flex-shrink: 0;
  margin: 0 56px;
  margin-top: 16px;
  padding: 10px 16px;
  background: var(--bg-sub);
  border-left: 3px solid var(--accent);
  font-size: 13px;
  color: var(--text);
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  animation: pageFadeUp 0.2s ease both;
}
.ch-msg-close { color: var(--text-faint); font-size: 16px; }

/* ── Body ── */
.ch-body {
  flex: 1;
  overflow-y: auto;
  padding: 28px 56px 48px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.06s both;
}
.ch-body::-webkit-scrollbar { width: 3px; }
.ch-body::-webkit-scrollbar-track { background: transparent; }
.ch-body::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }

.ch-loading, .ch-empty {
  font-size: 14px;
  color: var(--text-faint);
  padding: 60px 0;
  text-align: center;
}

/* ── Grid ── */
.ch-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}

/* ── Card ── */
.ch-card {
  background: var(--bg-card, var(--bg-sub));
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 20px 22px 18px;
  animation: cardIn 0.38s cubic-bezier(0.22,1,0.36,1) both;
  transition: border-color 0.2s;
}
.ch-card:nth-child(1) { animation-delay: 0.10s; }
.ch-card:nth-child(2) { animation-delay: 0.16s; }
.ch-card:nth-child(3) { animation-delay: 0.22s; }
.ch-card:nth-child(4) { animation-delay: 0.28s; }
.ch-card:nth-child(5) { animation-delay: 0.34s; }
.ch-card:nth-child(6) { animation-delay: 0.40s; }
.ch-card:nth-child(n+7) { animation-delay: 0.44s; }
.ch-card:hover { border-color: var(--text-muted); }

/* 左侧边框颜色按状态 */
.card-filling   { border-left: 3px solid var(--border); }
.card-pending   { border-left: 3px solid #D4892A; }
.card-confirmed { border-left: 3px solid var(--green); }
.card-submitted { border-left: 3px solid var(--green); }
.card-done      { border-left: 3px solid var(--green); }

/* 卡片顶行 */
.ch-card-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 14px;
}
.ch-card-left { display: flex; flex-direction: column; gap: 6px; }
.ch-card-name {
  font-size: 16px;
  font-weight: 600;
  color: var(--text);
  letter-spacing: 0.3px;
}
.ch-card-right { text-align: right; }
.ch-progress-num { line-height: 1; }
.ch-prog-main { font-family: 'DM Serif Display', serif; font-size: 26px; color: var(--text); }
.ch-prog-sep  { font-size: 14px; color: var(--text-faint); margin: 0 1px; }
.ch-prog-total{ font-size: 14px; color: var(--text-muted); }
.ch-prog-unit { font-size: 10px; color: var(--text-faint); letter-spacing: 1px; margin-top: 2px; }

/* 状态徽章 */
.ch-stage-badge {
  display: inline-block;
  font-size: 11px;
  padding: 2px 9px;
  border-radius: 20px;
  letter-spacing: 0.5px;
}
.badge-filling   { background: var(--bg-hover); color: var(--text-muted); }
.badge-pending   { background: #D4892A1A; color: #D4892A; }
.badge-confirmed { background: #2A7D4F1A; color: var(--green); }
.badge-submitted { background: #2A7D4F1A; color: var(--green); }
.badge-done      { background: #2A7D4F1A; color: var(--green); }

/* 进度条 */
.ch-bar-track {
  height: 2px;
  background: var(--border);
  border-radius: 2px;
  overflow: hidden;
  margin-bottom: 12px;
}
.ch-bar-fill {
  height: 100%;
  border-radius: 2px;
  transition: width 0.5s ease;
}
.fill-filling   { background: var(--text-muted); }
.fill-pending   { background: #D4892A; }
.fill-confirmed { background: var(--green); }
.fill-submitted { background: var(--green); }
.fill-done      { background: var(--green); }

/* 退回信息 */
.ch-return-info {
  font-size: 11px;
  color: var(--text-faint);
  background: var(--bg-hover);
  padding: 6px 10px;
  border-radius: 2px;
  margin-bottom: 10px;
  line-height: 1.5;
}
.ch-return-icon { margin-right: 4px; }

/* 操作区 */
.ch-actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}
.ch-btn {
  padding: 7px 14px;
  font-size: 12px;
  border: none;
  border-radius: 2px;
  cursor: pointer;
  transition: opacity 0.15s, transform 0.1s;
  letter-spacing: 0.3px;
}
.ch-btn:active { transform: scale(0.97); }
.ch-btn:disabled { opacity: 0.5; cursor: not-allowed; }

.ch-btn-confirm {
  background: #2A7D4F;
  color: #fff;
  flex: 1;
  font-weight: 600;
  letter-spacing: 0.5px;
}
.ch-btn-confirm:not(:disabled):hover { background: #236640; }

.ch-btn-return {
  background: transparent;
  color: #C8392B;
  border: 1.5px solid #C8392B66;
  font-weight: 500;
}
.ch-btn-return.active,
.ch-btn-return:hover {
  background: #C8392B12;
  border-color: #C8392B;
}

/* 退回表单 */
.ch-return-form {
  margin-top: 10px;
  border-top: 1px solid var(--border);
  padding-top: 12px;
  animation: pageFadeUp 0.2s ease both;
}
.ch-textarea {
  width: 100%;
  padding: 8px 10px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 2px;
  color: var(--text);
  font-size: 13px;
  resize: none;
  font-family: inherit;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.15s;
}
.ch-textarea:focus { border-color: var(--text-muted); }
.ch-return-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.ch-btn-do-return {
  background: #C8392B;
  color: #fff;
  flex: 1;
  font-weight: 600;
}
.ch-btn-do-return:hover { background: #a82e23; }
.ch-btn-cancel {
  background: transparent;
  color: var(--text-muted);
  border: 1px solid var(--border);
}

/* 打包按钮 */
.ch-pkg-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  font-size: 12px;
  letter-spacing: 0.5px;
  background: transparent;
  color: var(--text-muted);
  border: 1.5px solid var(--border);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
  white-space: nowrap;
  align-self: flex-end;
}
.ch-pkg-btn:hover {
  background: var(--bg-sub);
  color: var(--text);
  border-color: var(--text-muted);
}

/* 卡片内下载区 */
.ch-downloads {
  display: flex;
  gap: 6px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-light, var(--border));
}
.ch-dl-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 7px 0;
  font-size: 12px;
  font-family: inherit;
  letter-spacing: 0.3px;
  background: var(--bg-hover);
  color: var(--text-muted);
  border: 1px solid var(--border);
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s, transform 0.1s;
}
.ch-dl-btn:hover {
  background: var(--bg-sub);
  color: var(--text);
  border-color: var(--text-muted);
  transform: translateY(-1px);
}
.ch-dl-btn:active { transform: translateY(0); }
.ch-dl-all {
  background: var(--text);
  color: var(--bg);
  border-color: var(--text);
  font-weight: 500;
}
.ch-dl-all:hover {
  opacity: 0.85;
  color: var(--bg);
  transform: translateY(-1px);
}
</style>
