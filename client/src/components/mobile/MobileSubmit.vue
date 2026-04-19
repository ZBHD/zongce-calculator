<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')

const categories = ref([])
const loading = ref(false)
const submitting = ref(false)
// metric_id -> { checked, count, avgInput, uploadUrls, uploading }
const formState = ref({})
const expandedL1 = ref({})   // l1.id -> boolean
const expandedL2 = ref({})   // l2.id -> boolean
const cadreState = ref({})   // l2.id -> { expanded: { [groupKey]: bool }, selected: { [groupKey]: metricId|null } }
const submittedMetricIds = ref(new Set())
const approvedMetricIds = ref(new Set())
const submittedApps = ref({})
const SEMESTER_ID = ref(null)

const CADRE_GROUPS = [
  { key: 'class',   label: '班级干部',      note: '担任多职只计最高分', metricNames: ['班长/团支书','学委','其他班委/宿舍长','课代表/通信员'] },
  { key: 'union',   label: '学院学生会干部', note: '担任多职只计最高分', metricNames: ['学生会第一负责人','学生会第二/三负责人','学生会部门负责人','学生会干事'] },
  { key: 'society', label: '学院社团干部',   note: '担任多职只计最高分', metricNames: ['社团第一负责人','社团第二负责人','学院社团干事'] },
  { key: 'school',  label: '学校干部',       note: '担任多职只计最高分', metricNames: ['学校干部（部长及以上）','学校干部（委员）'] },
  { key: 'club',    label: '学生社团',       note: '担任多职只计最高分', metricNames: ['学生社团负责人'] },
]
function isCadreCat(l2) { return l2.name === '学生干部' }

const submitDeadline = ref(null)
const now = ref(Date.now())
let timer = null

const deadlinePassed = computed(() =>
  submitDeadline.value && now.value > new Date(submitDeadline.value).getTime()
)
const countdownText = computed(() => {
  if (!submitDeadline.value) return ''
  const diff = new Date(submitDeadline.value).getTime() - now.value
  if (diff <= 0) return '填报已截止'
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  const mins = Math.floor((diff % 3600000) / 60000)
  if (days > 0) return `距截止 ${days} 天 ${hours} 小时`
  if (hours > 0) return `距截止 ${hours} 小时 ${mins} 分钟`
  return `距截止 ${mins} 分钟`
})

const pendingCount = computed(() => {
  let n = 0
  for (const l1 of categories.value) {
    for (const l2 of l1.children) {
      if (isCadreCat(l2)) {
        const cs = cadreState.value[l2.id]
        if (!cs) continue
        for (const grp of CADRE_GROUPS) {
          const selId = cs.selected[grp.key]
          if (selId && !submittedMetricIds.value.has(selId) && !approvedMetricIds.value.has(selId)) n++
        }
        continue
      }
      for (const m of l2.metrics) {
        const fs = formState.value[m.id]
        if (!fs) continue
        if (submittedMetricIds.value.has(m.id) || approvedMetricIds.value.has(m.id)) continue
        if (m.score_type === 'formula') {
          if (fs.avgInput && parseFloat(fs.avgInput) > 0) n++
        } else {
          if (fs.checked) n++
        }
      }
    }
  }
  return n
})

async function load() {
  loading.value = true
  try {
    const headers = { Authorization: `Bearer ${token()}` }
    const { data: semData } = await axios.get(`${API}/semesters/active`, { headers })
    if (semData.data) {
      SEMESTER_ID.value = semData.data.id
      if (semData.data.submit_deadline) {
        submitDeadline.value = semData.data.submit_deadline
        timer = setInterval(() => { now.value = Date.now() }, 30000)
      }
    }
    const { data } = await axios.get(`${API}/metrics`, { headers })
    categories.value = data.data
    for (const l1 of data.data) {
      expandedL1.value[l1.id] = false
      for (const l2 of l1.children) {
        expandedL2.value[l2.id] = false
        if (isCadreCat(l2)) {
          cadreState.value[l2.id] = { expanded: {}, selected: {} }
          for (const grp of CADRE_GROUPS) {
            cadreState.value[l2.id].expanded[grp.key] = false
            cadreState.value[l2.id].selected[grp.key] = null
          }
        }
        for (const m of l2.metrics) {
          formState.value[m.id] = { checked: false, count: 1, avgInput: '', uploadUrls: [], uploading: false }
        }
      }
    }
    // 加载已提交申请
    if (SEMESTER_ID.value) {
      const { data: appsData } = await axios.get(
        `${API}/applications?user_id=${user.id}&semester_id=${SEMESTER_ID.value}`,
        { headers }
      )
      if (appsData.success) {
        const map = {}
        const ids = new Set()
        const approvedIds = new Set()
        for (const app of appsData.data) {
          if (app.status === 'pending' || app.status === 'approved') {
            map[app.metric_id] = app.id
            if (app.status === 'pending') ids.add(app.metric_id)
            if (app.status === 'approved') approvedIds.add(app.metric_id)
            // 恢复 formState
            if (formState.value[app.metric_id]) {
              // 恢复 formula 类型的 avgInput
              if (app.extra_data?.course_avg != null) {
                formState.value[app.metric_id].avgInput = String(app.extra_data.course_avg)
              }
              // 恢复已提交项的附件（仅存储，不设置 checked）
              if (app.status === 'pending' && app.attachment_urls) {
                try {
                  const urls = typeof app.attachment_urls === 'string'
                    ? JSON.parse(app.attachment_urls)
                    : app.attachment_urls
                  if (Array.isArray(urls) && urls.length > 0) {
                    formState.value[app.metric_id].uploadUrls = urls
                  }
                } catch { /* ignore parse error */ }
              }
            }
          }
        }
        submittedApps.value = map
        submittedMetricIds.value = ids
        approvedMetricIds.value = approvedIds
      }
    }
  } catch (e) {
    ElMessage.error('加载失败')
  }
  loading.value = false
}

async function submitAll() {
  if (deadlinePassed.value) { ElMessage.warning('填报已截止'); return }
  const toSubmit = []
  for (const l1 of categories.value) {
    for (const l2 of l1.children) {
      if (isCadreCat(l2)) {
        const cs = cadreState.value[l2.id]
        if (!cs) continue
        let cadreTotal = 0
        for (const grp of CADRE_GROUPS) {
          const selId = cs.selected[grp.key]
          if (!selId) continue
          if (submittedMetricIds.value.has(selId) || approvedMetricIds.value.has(selId)) continue
          const m = l2.metrics.find(x => x.id === selId)
          if (!m) continue
          cadreTotal += parseFloat(m.score_value || 0)
        }
        const cadreCap = 10
        let remaining = cadreCap
        for (const grp of CADRE_GROUPS) {
          const selId = cs.selected[grp.key]
          if (!selId) continue
          if (submittedMetricIds.value.has(selId) || approvedMetricIds.value.has(selId)) continue
          const m = l2.metrics.find(x => x.id === selId)
          if (!m) continue
          const sv = parseFloat(m.score_value || 0)
          const scoreClaimed = parseFloat(Math.min(sv, remaining).toFixed(2))
          remaining -= scoreClaimed
          const fs = formState.value[m.id]
          toSubmit.push({ metric_id: m.id, semester_id: SEMESTER_ID.value, score_claimed: scoreClaimed, attachment_urls: fs?.uploadUrls || [], extra_data: { count: 1 } })
        }
        continue
      }
      for (const m of l2.metrics) {
        const fs = formState.value[m.id]
        if (!fs) continue
        if (submittedMetricIds.value.has(m.id) || approvedMetricIds.value.has(m.id)) continue
        if (m.score_type === 'formula') {
          if (!fs.avgInput && !submittedMetricIds.value.has(m.id) && !approvedMetricIds.value.has(m.id)) continue
          const avg = parseFloat(fs.avgInput)
          if (fs.avgInput && (isNaN(avg) || avg < 0 || avg > 100)) {
            ElMessage.warning(`「${m.name}」请输入 0–100 之间的有效分数`)
            return
          }
          if (!fs.avgInput || avg < 0) continue
          toSubmit.push({ metric_id: m.id, semester_id: SEMESTER_ID.value, score_claimed: parseFloat((avg * 0.5).toFixed(2)), attachment_urls: [], extra_data: { avg_score: avg } })
        } else {
          if (!fs.checked) continue
          const count = fs.count || 1
          const scoreClaimed = m.score_value ? parseFloat((parseFloat(m.score_value) * count).toFixed(2)) : null
          toSubmit.push({ metric_id: m.id, semester_id: SEMESTER_ID.value, score_claimed: scoreClaimed, attachment_urls: fs.uploadUrls || [], extra_data: { count } })
        }
      }
    }
  }
  if (!toSubmit.length) { ElMessage.info('没有新填写的指标'); return }
  submitting.value = true
  try {
    const headers = { Authorization: `Bearer ${token()}` }
    await Promise.all(toSubmit.map(payload =>
      axios.post(`${API}/applications`, payload, { headers })
    ))
    ElMessage.success(`成功提交 ${toSubmit.length} 条申报`)
    await load()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '提交失败')
  }
  submitting.value = false
}

async function handleUpload(metricId, file) {
  const state = formState.value[metricId]
  if (!state) return
  state.uploading = true
  try {
    const fd = new FormData()
    fd.append('file', file.raw || file)
    const { data } = await axios.post(`${API}/upload`, fd, {
      headers: { 'Content-Type': 'multipart/form-data', Authorization: `Bearer ${token()}` },
    })
    if (data.success) {
      state.uploadUrls.push(data.url)
      ElMessage.success(`${file.name} 上传成功`)
    }
  } catch (e) {
    ElMessage.error('上传失败：' + (e.response?.data?.message || e.message))
  } finally {
    state.uploading = false
  }
}

function removeUrl(metricId, idx) {
  formState.value[metricId].uploadUrls.splice(idx, 1)
}

onMounted(load)
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <div class="msub-wrap">
    <!-- 顶部 -->
    <header class="msub-header">
      <div class="msub-title">填报</div>
      <div v-if="countdownText" class="msub-countdown" :class="{ passed: deadlinePassed }">
        {{ countdownText }}
      </div>
    </header>

    <div v-if="loading" class="msub-loading">
      <div class="msub-spinner"></div>
      <span>加载指标中…</span>
    </div>

    <template v-else>
      <!-- 一级分类列表 -->
      <div class="msub-cats">
        <div v-for="l1 in categories" :key="l1.id" class="msub-l1">
          <button class="msub-l1-head" @click="expandedL1[l1.id] = !expandedL1[l1.id]">
            <span class="msub-l1-name">{{ l1.name }}</span>
            <svg class="msub-chevron" :class="{ open: expandedL1[l1.id] }" width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>

          <div v-if="expandedL1[l1.id]" class="msub-l1-body">
            <div v-for="l2 in l1.children" :key="l2.id" class="msub-l2">
              <button class="msub-l2-head" @click="expandedL2[l2.id] = !expandedL2[l2.id]">
                <span class="msub-l2-name">{{ l2.name }}</span>
                <svg class="msub-chevron sm" :class="{ open: expandedL2[l2.id] }" width="14" height="14" viewBox="0 0 24 24" fill="none">
                  <path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>

              <div v-if="expandedL2[l2.id]" class="msub-metrics">

                <!-- 学生干部：分组单选 -->
                <template v-if="isCadreCat(l2) && cadreState[l2.id]">
                  <div class="msub-cadre-total">
                    <span>已选合计</span>
                    <span class="msub-cadre-total-score">
                      {{ CADRE_GROUPS.reduce((s, grp) => {
                        const selId = cadreState[l2.id].selected[grp.key]
                        const m = selId ? l2.metrics.find(x => x.id === selId) : null
                        return s + (m ? parseFloat(m.score_value || 0) : 0)
                      }, 0).toFixed(1) }} / 10 分
                    </span>
                  </div>
                  <div v-for="grp in CADRE_GROUPS" :key="grp.key" class="msub-cadre-group">
                    <button class="msub-cadre-group-head" @click="cadreState[l2.id].expanded[grp.key] = !cadreState[l2.id].expanded[grp.key]">
                      <span class="msub-cadre-group-label">{{ grp.label }}</span>
                      <span v-if="cadreState[l2.id].selected[grp.key]" class="msub-cadre-sel-hint">
                        {{ l2.metrics.find(x => x.id === cadreState[l2.id].selected[grp.key])?.name }}
                      </span>
                      <svg class="msub-chevron sm" :class="{ open: cadreState[l2.id].expanded[grp.key] }" width="14" height="14" viewBox="0 0 24 24" fill="none">
                        <path d="M9 18l6-6-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                      </svg>
                    </button>
                    <div v-if="cadreState[l2.id].expanded[grp.key]" class="msub-cadre-options">
                      <div class="msub-cadre-note">{{ grp.note }}</div>
                      <div
                        v-for="m in l2.metrics.filter(x => grp.metricNames.includes(x.name))" :key="m.id"
                        class="msub-cadre-option"
                        :class="{
                          selected: cadreState[l2.id].selected[grp.key] === m.id,
                          submitted: submittedMetricIds.has(m.id),
                          approved: approvedMetricIds.has(m.id)
                        }"
                        @click="!submittedMetricIds.has(m.id) && !approvedMetricIds.has(m.id) && (cadreState[l2.id].selected[grp.key] = cadreState[l2.id].selected[grp.key] === m.id ? null : m.id)"
                      >
                        <div class="msub-cadre-radio">
                          <div v-if="cadreState[l2.id].selected[grp.key] === m.id || submittedMetricIds.has(m.id) || approvedMetricIds.has(m.id)" class="msub-cadre-radio-dot"></div>
                        </div>
                        <div class="msub-cadre-option-body">
                          <div class="msub-cadre-option-name">{{ m.name }}</div>
                          <div class="msub-cadre-option-score score-add" v-if="m.score_value">+{{ m.score_value }} 分</div>
                        </div>
                        <div v-if="approvedMetricIds.has(m.id)" class="msub-badge approved">已通过</div>
                        <div v-else-if="submittedMetricIds.has(m.id)" class="msub-badge pending">待审</div>
                      </div>
                    </div>
                  </div>
                </template>

                <!-- 普通指标 -->
                <template v-else>
                <div
                  v-for="m in l2.metrics" :key="m.id"
                  class="msub-metric"
                  :class="{
                    'has-input': m.score_type === 'formula',
                    checked: m.score_type !== 'formula' && formState[m.id]?.checked,
                    submitted: submittedMetricIds.has(m.id),
                    approved: approvedMetricIds.has(m.id)
                  }"
                >
                  <!-- formula 类型：平均分输入 -->
                  <template v-if="m.score_type === 'formula'">
                    <div class="msub-metric-body" style="flex:1">
                      <div class="msub-metric-name">{{ m.name }}</div>
                      <div class="msub-metric-info">输入成绩 → 系统自动 × 50%</div>
                      <div class="msub-avg-row" v-if="!submittedMetricIds.has(m.id) && !approvedMetricIds.has(m.id)">
                        <input
                          class="msub-avg-input"
                          type="number"
                          min="0" max="100" step="0.1"
                          placeholder="成绩（如 85.5）"
                          v-model="formState[m.id].avgInput"
                          @click.stop
                        />
                        <span class="msub-avg-result" v-if="formState[m.id]?.avgInput">
                          = {{ (parseFloat(formState[m.id].avgInput) * 0.5).toFixed(2) }} 分
                        </span>
                      </div>
                    </div>
                    <div v-if="approvedMetricIds.has(m.id)" class="msub-badge approved">已通过</div>
                    <div v-else-if="submittedMetricIds.has(m.id)" class="msub-badge pending">待审</div>
                  </template>

                  <!-- fixed/tiered 类型：勾选 + 数量 -->
                  <template v-else>
                    <div
                      class="msub-check-row"
                      @click="!submittedMetricIds.has(m.id) && !approvedMetricIds.has(m.id) && (formState[m.id].checked = !formState[m.id].checked)"
                    >
                      <div class="msub-metric-check">
                        <svg v-if="formState[m.id]?.checked || submittedMetricIds.has(m.id) || approvedMetricIds.has(m.id)" width="12" height="12" viewBox="0 0 14 14" fill="none">
                          <path d="M2.5 7l3.5 3.5 5.5-6" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                        </svg>
                      </div>
                      <div class="msub-metric-body">
                        <div class="msub-metric-name">{{ m.name }}</div>
                        <div class="msub-metric-info">
                          <span v-if="m.score_value" :class="m.is_deduction ? 'score-deduct' : 'score-add'">{{ m.is_deduction ? '' : '+' }}{{ m.score_value }} 分/次</span>
                          <span v-if="m.max_score" class="score-cap"> · 上限 {{ m.max_score }}</span>
                        </div>
                      </div>
                      <div v-if="approvedMetricIds.has(m.id)" class="msub-badge approved">已通过</div>
                      <div v-else-if="submittedMetricIds.has(m.id)" class="msub-badge pending">待审</div>
                    </div>
                    <!-- 数量 +/- 按钮（已勾选且未提交时显示） -->
                    <div
                      v-if="formState[m.id]?.checked && !submittedMetricIds.has(m.id) && !approvedMetricIds.has(m.id)"
                      class="msub-count-row"
                      @click.stop
                    >
                      <span class="msub-count-label">数量</span>
                      <button class="msub-count-btn" @click="formState[m.id].count = Math.max(1, formState[m.id].count - 1)">−</button>
                      <span class="msub-count-num">{{ formState[m.id].count }}</span>
                      <button class="msub-count-btn" :disabled="m.max_score && parseFloat(m.score_value) * formState[m.id].count >= parseFloat(m.max_score)" @click="formState[m.id].count = Math.min(20, formState[m.id].count + 1)">+</button>
                      <span class="msub-count-total" :class="m.is_deduction ? 'score-deduct' : 'score-add'" v-if="m.score_value">= {{ m.is_deduction ? '' : '+' }}{{ (parseFloat(m.score_value) * formState[m.id].count).toFixed(1) }} 分</span>
                    </div>
                  </template>

                  <!-- 上传证明（已勾选且未提交且需要证明材料时显示） -->
                  <div
                    v-if="m.score_type !== 'formula' && m.requires_proof && formState[m.id]?.checked && !submittedMetricIds.has(m.id) && !approvedMetricIds.has(m.id)"
                    class="msub-upload-row"
                    @click.stop
                  >
                    <label class="msub-upload-btn">
                      <input type="file" accept="image/*,.jpg,.jpeg,.png,.heic,.heif,.webp,.pdf" style="display:none" @change="e => e.target.files[0] && handleUpload(m.id, e.target.files[0])" />
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
                      {{ formState[m.id]?.uploading ? '上传中…' : '上传佐证' }}
                    </label>
                    <div v-for="(url, idx) in formState[m.id]?.uploadUrls" :key="idx" class="msub-upload-file">
                      <span>📎 附件{{ idx + 1 }}</span>
                      <button @click="removeUrl(m.id, idx)">×</button>
                    </div>
                  </div>
                </div>
                </template><!-- end v-else ordinary metrics -->
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部提交栏 -->
      <div class="msub-footer">
        <div class="msub-footer-info">
          <span class="msub-sel-count">已选 {{ pendingCount }} 项</span>
        </div>
        <button
          class="msub-submit-btn"
          :disabled="!pendingCount || submitting || deadlinePassed"
          @click="submitAll"
        >
          {{ submitting ? '提交中…' : deadlinePassed ? '已截止' : '提交申报' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Lora:ital@0;1&display=swap');

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.msub-wrap {
  padding: 0 0 100px;
  background: var(--m-bg);
  min-height: 100%;
  box-sizing: border-box;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

.msub-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 20px 20px 16px;
  border-bottom: 1px solid var(--m-border);
  margin-bottom: 4px;
}
.msub-title { font-family: 'Lora', serif; font-size: 26px; font-weight: 400; color: var(--text); margin: 0; }
.msub-countdown {
  font-size: 12px; color: var(--m-text-muted);
  background: var(--m-card); padding: 4px 10px;
  border-radius: 8px;
}
.msub-countdown.passed { color: var(--m-accent); }

.msub-loading {
  display: flex; flex-direction: column; align-items: center;
  gap: 12px; padding-top: 80px; color: var(--m-text-faint); font-size: 14px;
}
.msub-spinner {
  width: 28px; height: 28px; border-radius: 50%;
  border: 2.5px solid var(--m-border);
  border-top-color: var(--m-accent);
  animation: spin 0.7s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }

.msub-cats { padding: 0 16px; display: flex; flex-direction: column; gap: 8px; }

.msub-l1 {
  background: var(--m-card); border-radius: var(--m-radius); overflow: hidden;
}
.msub-l1-head {
  width: 100%; display: flex; align-items: center; justify-content: space-between;
  padding: 16px; background: none; border: none; cursor: pointer;
  text-align: left;
}
.msub-l1-name { font-size: 15px; font-weight: 600; color: var(--m-text); }

.msub-chevron {
  color: var(--m-text-faint); transition: transform 0.2s ease; flex-shrink: 0;
}
.msub-chevron.open { transform: rotate(90deg); }

.msub-l1-body { padding: 0 12px 12px; }

.msub-l2 {
  background: var(--m-bg);
  border-radius: 10px; margin-bottom: 8px; overflow: hidden;
}
.msub-l2-head {
  width: 100%; display: flex; align-items: center; justify-content: space-between;
  padding: 12px; background: none; border: none; cursor: pointer; text-align: left;
}
.msub-l2-name { font-size: 13px; font-weight: 500; color: var(--m-text-muted); }
.msub-chevron.sm { color: var(--m-text-faint); }

.msub-metrics { padding: 0 12px 12px; display: flex; flex-direction: column; gap: 6px; }

.msub-metric {
  display: flex; flex-direction: column; gap: 0;
  padding: 12px; border-radius: 10px;
  background: var(--m-card-solid, #fff);
  transition: background 0.15s;
  border: 1.5px solid transparent;
}
.msub-metric.checked { border-color: var(--m-accent); background: rgba(200,57,43,0.05); }
.msub-metric.submitted { opacity: 0.7; }
.msub-metric.approved { opacity: 0.6; }
.msub-metric.has-input { cursor: default; }

.msub-check-row {
  display: flex; align-items: center; gap: 10px; cursor: pointer;
}

.msub-metric-check {
  width: 18px; height: 18px; border-radius: 5px; flex-shrink: 0;
  border: 1.5px solid var(--m-border);
  display: flex; align-items: center; justify-content: center;
  transition: all 0.15s;
}
.msub-metric.checked .msub-metric-check,
.msub-metric.submitted .msub-metric-check,
.msub-metric.approved .msub-metric-check {
  background: var(--m-accent); border-color: var(--m-accent);
}

.msub-metric-body { flex: 1; }
.msub-metric-name { font-size: 13px; color: var(--m-text); line-height: 1.3; margin-bottom: 2px; }
.msub-metric-info { font-size: 11px; color: var(--m-text-faint); }
.score-add   { color: #2E7D52; font-weight: 600; }
.score-deduct { color: var(--m-accent); font-weight: 600; }
.score-cap   { color: var(--m-text-faint); font-weight: 400; }

/* 平均分输入 */
.msub-avg-row {
  display: flex; align-items: center; gap: 8px; margin-top: 8px;
}
.msub-avg-input {
  flex: 1; padding: 7px 10px;
  background: var(--m-bg); border: 1px solid var(--m-border);
  border-radius: 8px; font-size: 14px; color: var(--m-text);
  outline: none;
}
.msub-avg-input:focus { border-color: var(--m-accent); }
.msub-avg-result { font-size: 12px; color: var(--m-accent); font-weight: 600; white-space: nowrap; }

/* 数量按钮 */
.msub-count-row {
  display: flex; align-items: center; gap: 8px;
  margin-top: 8px; padding-top: 8px;
  border-top: 0.5px solid var(--m-border);
}
.msub-count-label { font-size: 12px; color: var(--m-text-muted); margin-right: 4px; }
.msub-count-btn {
  width: 28px; height: 28px; border-radius: 8px;
  background: var(--m-bg); border: 1px solid var(--m-border);
  font-size: 18px; line-height: 1; color: var(--m-text);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer;
}
.msub-count-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.msub-count-num { font-size: 16px; font-weight: 700; color: var(--m-text); min-width: 24px; text-align: center; }
.msub-count-total { font-size: 12px; color: var(--m-accent); font-weight: 600; margin-left: auto; }

/* 上传区 */
.msub-upload-row {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  margin-top: 8px; padding-top: 8px;
  border-top: 0.5px solid var(--m-border);
}
.msub-upload-btn {
  display: flex; align-items: center; gap: 4px;
  font-size: 12px; color: var(--m-accent);
  background: none; border: 1px solid rgba(200,57,43,0.3);
  padding: 4px 10px; border-radius: 6px; cursor: pointer;
}
.msub-upload-file {
  display: flex; align-items: center; gap: 4px;
  font-size: 12px; color: var(--m-text-muted);
  background: var(--m-bg); padding: 3px 8px; border-radius: 6px;
}
.msub-upload-file button {
  background: none; border: none; color: var(--m-text-faint); cursor: pointer; font-size: 14px; line-height: 1;
}

.msub-badge {
  font-size: 10px; font-weight: 600; padding: 2px 7px;
  border-radius: 5px; white-space: nowrap;
}
.msub-badge.approved { background: rgba(46,125,82,0.12); color: #2E7D52; }
.msub-badge.pending  { background: rgba(230,162,60,0.12); color: #E6A23C; }

.msub-footer {
  position: fixed;
  bottom: calc(56px + env(safe-area-inset-bottom));
  left: 0; right: 0;
  padding: 12px 20px;
  background: var(--m-bg);
  border-top: 0.5px solid var(--m-border);
  display: flex; align-items: center; justify-content: space-between;
  gap: 12px;
  backdrop-filter: blur(12px);
  z-index: 50;
}
.msub-footer-info { flex: 1; }
.msub-sel-count { font-size: 13px; color: var(--m-text-muted); }

.msub-submit-btn {
  background: var(--m-accent); color: #fff;
  border: none; border-radius: 12px;
  padding: 12px 24px;
  font-size: 15px; font-weight: 600;
  cursor: pointer; letter-spacing: 0.2px;
  transition: opacity 0.15s, transform 0.1s;
}
.msub-submit-btn:disabled { opacity: 0.4; cursor: default; }
.msub-submit-btn:not(:disabled):active { transform: scale(0.96); }

/* 学生干部分组 */
.msub-cadre-total {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 14px; margin-bottom: 4px;
  font-size: 12px; color: var(--m-text-muted);
}
.msub-cadre-total-score { font-weight: 600; color: var(--m-accent); }
.msub-cadre-group {
  border-radius: 10px;
  background: var(--m-bg);
  margin-bottom: 6px;
  overflow: hidden;
}
.msub-cadre-group-head {
  width: 100%; display: flex; align-items: center; gap: 8px;
  padding: 12px 14px; background: none; border: none;
  cursor: pointer; text-align: left;
}
.msub-cadre-group-label {
  font-size: 13px; font-weight: 600; color: var(--m-text); flex: 1;
}
.msub-cadre-sel-hint {
  font-size: 11px; color: var(--m-accent); white-space: nowrap;
  max-width: 100px; overflow: hidden; text-overflow: ellipsis;
}
.msub-cadre-options { padding: 0 10px 10px; }
.msub-cadre-note {
  font-size: 11px; color: var(--m-text-faint);
  padding: 2px 4px 8px; line-height: 1.4;
}
.msub-cadre-option {
  display: flex; align-items: center; gap: 10px;
  padding: 11px 10px; border-radius: 8px;
  cursor: pointer; margin-bottom: 4px;
  border: 1.5px solid transparent;
  transition: background 0.12s, border-color 0.12s;
}
.msub-cadre-option.selected {
  border-color: var(--m-accent);
  background: rgba(200,57,43,0.06);
}
.msub-cadre-option.submitted, .msub-cadre-option.approved {
  opacity: 0.7; cursor: default;
}
.msub-cadre-radio {
  width: 18px; height: 18px; border-radius: 50%; flex-shrink: 0;
  border: 1.5px solid var(--m-border);
  display: flex; align-items: center; justify-content: center;
  transition: border-color 0.12s;
}
.msub-cadre-option.selected .msub-cadre-radio,
.msub-cadre-option.submitted .msub-cadre-radio,
.msub-cadre-option.approved .msub-cadre-radio {
  border-color: var(--m-accent);
}
.msub-cadre-radio-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: var(--m-accent);
}
.msub-cadre-option-body { flex: 1; }
.msub-cadre-option-name { font-size: 13px; color: var(--m-text); line-height: 1.3; }
.msub-cadre-option-score { font-size: 12px; font-weight: 600; margin-top: 1px; }
</style>
