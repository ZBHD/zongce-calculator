<script setup>
import { ref, onMounted, watch, computed, onUnmounted } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const emit = defineEmits(['back'])
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')

// 未登录保护
if (!token()) {
  ElMessage.error('请先登录')
}

const categories = ref([])
const loading = ref(false)
const submitting = ref(false)
const formState = ref({})   // fixed/formula 指标状态
const groupState = ref({})  // l2分类折叠状态

const submittedApps = ref({})   // metric_id -> application_id 映射
const submittedMetricIds = ref(new Set())  // 已提交的 metric_id 集合（pending）
const approvedMetricIds = ref(new Set())   // 已审核通过的 metric_id 集合
const SEMESTER_ID = ref(null)

// 倒计时
const submitDeadline = ref(null)
const now = ref(Date.now())
let countdownTimer = null

const deadlinePassed = computed(() => submitDeadline.value && now.value > new Date(submitDeadline.value).getTime())
const countdownText = computed(() => {
  if (!submitDeadline.value) return ''
  const diff = new Date(submitDeadline.value).getTime() - now.value
  if (diff <= 0) return '填报已截止'
  const days = Math.floor(diff / 86400000)
  const hours = Math.floor((diff % 86400000) / 3600000)
  const mins = Math.floor((diff % 3600000) / 60000)
  if (days > 0) return `距截止还有 ${days} 天 ${hours} 小时`
  if (hours > 0) return `距截止还有 ${hours} 小时 ${mins} 分钟`
  return `距截止还有 ${mins} 分钟`
})

const GROUPED_CATS = ['学科竞赛（团体）','学科竞赛（个人）','创新创业项目','社会实践','论文发表','专利与科研','政治类竞赛','体育竞赛','文艺竞赛','学生干部']
const MULTI_SELECT_CATS = ['学科竞赛（团体）','学科竞赛（个人）','创新创业项目','社会实践','政治类竞赛','体育竞赛','文艺竞赛']

// 学生干部子分组定义（每组独立单选，整体上限10分）
const CADRE_GROUPS = [
  { key: 'class',   label: '班级干部',     note: '担任多职只计最高分', metricNames: ['班长/团支书','学委','其他班委/宿舍长','课代表/通信员'] },
  { key: 'union',   label: '学院学生会干部', note: '担任多职只计最高分', metricNames: ['学生会第一负责人','学生会第二/三负责人','学生会部门负责人','学生会干事'] },
  { key: 'society', label: '学院社团干部',   note: '担任多职只计最高分', metricNames: ['社团第一负责人','社团第二负责人','学院社团干事'] },
  { key: 'school',  label: '学校干部',      note: '担任多职只计最高分', metricNames: ['学校干部（部长及以上）','学校干部（委员）'] },
  { key: 'club',    label: '学生社团',      note: '担任多职只计最高分', metricNames: ['学生社团负责人'] },
]
function isCadreCat(l2) { return l2.name === '学生干部' }

function isGrouped(l2) { return GROUPED_CATS.includes(l2.name) }
function isMultiSelect(l2) { return MULTI_SELECT_CATS.includes(l2.name) }

onMounted(async () => {
  if (!token()) { loading.value = false; return }
  loading.value = true
  // 加载截止日期
  try {
    const { data: semData } = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } })
    if (semData.data) {
      SEMESTER_ID.value = semData.data.id
      if (semData.data.submit_deadline) {
        submitDeadline.value = semData.data.submit_deadline
        countdownTimer = setInterval(() => { now.value = Date.now() }, 30000)
      }
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  try {
    const { data } = await axios.get(`${API}/metrics`, { headers: { Authorization: `Bearer ${token()}` } })
    categories.value = data.data
    for (const l1 of data.data)
      for (const l2 of l1.children) {
        if (isGrouped(l2)) {
          if (isCadreCat(l2)) {
            groupState.value[l2.id] = { expanded: false, cadreSelected: {} }  // cadreSelected: { [groupKey]: metricId }
          } else {
            groupState.value[l2.id] = isMultiSelect(l2)
              ? { expanded: false, selectedIds: [] }
              : { expanded: false, selectedId: null }
          }
        }
        for (const m of l2.metrics) {
          if (m.score_type === 'formula') {
            formState.value[m.id] = { checked: true, avgInput: '', expanded: false, uploadUrls: [], uploading: false }
          } else if (m.score_type === 'tiered') {
            formState.value[m.id] = { checked: false, expanded: false, selectedKey: null, uploadUrls: [], uploading: false }
          } else {
            formState.value[m.id] = { checked: false, count: 1, expanded: false, selectedKey: null, uploadUrls: [], uploading: false }
          }
        }
      }
  } catch (e) {
    ElMessage.error('加载指标失败：' + (e.response?.data?.message || e.message))
    loading.value = false
    return
  }
  // 并行加载已提交申请 + 草稿（独立处理，不影响指标加载）
  try {
    const headers = { Authorization: `Bearer ${token()}` }
    const [appsRes, draftRes] = await Promise.allSettled([
      axios.get(`${API}/applications?user_id=${user.id}&semester_id=${SEMESTER_ID.value}`, { headers }),
      axios.get(`${API}/drafts/${user.id}/${SEMESTER_ID.value}`, { headers }),
    ])
    // 解析已提交申请
    if (appsRes.status === 'fulfilled' && appsRes.value.data.success) {
      const map = {}
      const ids = new Set()
      const approvedIds = new Set()
      for (const app of appsRes.value.data.data) {
        if (app.status === 'pending' || app.status === 'approved') {
          map[app.metric_id] = app.id
          if (app.status === 'pending') ids.add(app.metric_id)
          if (app.status === 'approved') approvedIds.add(app.metric_id)
          // 恢复附件URL到formState
          if (formState.value[app.metric_id] && app.attachment_urls) {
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
      submittedApps.value = map
      submittedMetricIds.value = ids
      approvedMetricIds.value = approvedIds
      // approved 指标强制取消勾选；pending 指标恢复勾选状态和附件
      for (const mid of approvedIds) {
        if (formState.value[mid]) formState.value[mid].checked = false
      }
      for (const mid of ids) {
        if (formState.value[mid]) formState.value[mid].checked = true
        // 恢复 formula 类型的 avgInput（从 extra_data.course_avg 取回）
        const pendingApp = appsRes.value.data.data.find(a => a.metric_id === mid && a.status === 'pending')
        if (pendingApp?.extra_data?.course_avg != null && formState.value[mid]) {
          formState.value[mid].avgInput = String(pendingApp.extra_data.course_avg)
        }
        // 恢复 tiered 类型的 selectedKey
        if (pendingApp?.extra_data?.tiered_key && formState.value[mid]) {
          formState.value[mid].selectedKey = pendingApp.extra_data.tiered_key
          formState.value[mid].checked = true
        }
        // 恢复 grouped multiSelect 的 selectedIds
        for (const l1 of data.data)
          for (const l2 of l1.children) {
            if (isGrouped(l2) && isMultiSelect(l2) && l2.metrics.some(m => m.id === mid))
              if (!groupState.value[l2.id].selectedIds.includes(mid))
                groupState.value[l2.id].selectedIds.push(mid)
            if (isGrouped(l2) && !isMultiSelect(l2) && !isCadreCat(l2) && l2.metrics && l2.metrics.some(m => m.id === mid))
              groupState.value[l2.id].selectedId = mid
            if (isCadreCat(l2) && l2.metrics && l2.metrics.some(m => m.id === mid)) {
              const m = l2.metrics.find(x => x.id === mid)
              const grp = CADRE_GROUPS.find(g => g.metricNames.includes(m?.name))
              if (grp) groupState.value[l2.id].cadreSelected[grp.key] = mid
            }
          }
      }
    }
    // 恢复草稿
    if (draftRes.status === 'fulfilled' && draftRes.value.data.success && draftRes.value.data.data) {
      const draft = draftRes.value.data.data
      if (draft.formState) {
        for (const [k, v] of Object.entries(draft.formState)) {
          if (formState.value[k] && !approvedMetricIds.value.has(Number(k))) Object.assign(formState.value[k], v)
        }
      }
      if (draft.groupState) {
        for (const [k, v] of Object.entries(draft.groupState)) {
          if (groupState.value[k]) {
            Object.assign(groupState.value[k], v)
            // 草稿恢复后移除已审核通过的子项选择
            if (groupState.value[k].selectedIds) {
              groupState.value[k].selectedIds = groupState.value[k].selectedIds.filter(id => !approvedMetricIds.value.has(id))
            }
            if (groupState.value[k].selectedId && approvedMetricIds.value.has(groupState.value[k].selectedId)) {
              groupState.value[k].selectedId = null
            }
          }
        }
      }
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  loading.value = false
})

watch([formState, groupState], scheduleSaveDraft, { deep: true })

onUnmounted(() => { if (countdownTimer) clearInterval(countdownTimer) })

function toggleGroup(l2) {
  const s = groupState.value[l2.id]
  s.expanded = !s.expanded
}

function toggleCadreGroup(l2, groupKey) {
  const s = groupState.value[l2.id]
  if (!s.cadreExpanded) s.cadreExpanded = {}
  s.cadreExpanded[groupKey] = !s.cadreExpanded[groupKey]
}

function selectCadreItem(l2, groupKey, metricId) {
  if (approvedMetricIds.value.has(metricId)) return
  const s = groupState.value[l2.id]
  if (!s.cadreSelected) s.cadreSelected = {}
  s.cadreSelected[groupKey] = s.cadreSelected[groupKey] === metricId ? null : metricId
}

function selectGroupItem(l2, metricId) {
  if (approvedMetricIds.value.has(metricId)) return  // 已审核通过，禁止操作
  const s = groupState.value[l2.id]
  if (isMultiSelect(l2)) {
    const idx = s.selectedIds.indexOf(metricId)
    if (idx === -1) {
      s.selectedIds.push(metricId)
      if (!s.counts) s.counts = {}
      s.counts[metricId] = 1
    } else {
      s.selectedIds.splice(idx, 1)
      if (s.counts) delete s.counts[metricId]
    }
  } else {
    s.selectedId = s.selectedId === metricId ? null : metricId
  }
}

function toggleExpand(m) {
  const s = formState.value[m.id]
  if (!s) return
  s.expanded = !s.expanded
}

function parseTieredOptions(m) {
  try {
    // 数据库中存储在 score_config 字段
    const opts = JSON.parse(m.score_config || m.tiered_options || '[]')
    return Array.isArray(opts) ? opts : []
  } catch {
    return []
  }
}

function selectTieredKey(m, key) {
  if (approvedMetricIds.value.has(m.id)) return
  const s = formState.value[m.id]
  if (!s) return
  s.selectedKey = s.selectedKey === key ? null : key
}

async function handleUpload(metricId, file) {
  const state = formState.value[metricId]
  state.uploading = true
  try {
    const fd = new FormData()
    fd.append('file', file.raw)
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
  return false
}

function removeUrl(metricId, idx) {
  formState.value[metricId].uploadUrls.splice(idx, 1)
}

let draftTimer = null
function isAtCap(m) {
  if (!m.max_score || !m.score_value) return false
  const count = formState.value[m.id]?.count || 1
  return parseFloat(m.score_value) * count >= parseFloat(m.max_score)
}

function isGroupAtCap(mid, metrics) {
  const m = metrics.find(x => x.id === mid)
  if (!m || !m.max_score || !m.score_value) return false
  const count = groupState.value
  // find parent l2
  for (const gs of Object.values(groupState.value)) {
    if (gs.counts?.[mid] !== undefined) {
      return parseFloat(m.score_value) * (gs.counts[mid] || 1) >= parseFloat(m.max_score)
    }
  }
  return false
}

function handlePlusClick(m) {
  if (isAtCap(m)) { ElMessage.warning(`已达到「${m.name}」的分数上限`); return }
  formState.value[m.id].count = Math.min(20, formState.value[m.id].count + 1)
}

function handleGroupPlusClick(mid, l2id, metricsList) {
  const m = metricsList.find(x => x.id === mid)
  const gs = groupState.value[l2id]
  const cur = gs.counts?.[mid] || 1
  if (m && m.max_score && m.score_value && parseFloat(m.score_value) * cur >= parseFloat(m.max_score)) {
    ElMessage.warning(`已达到「${m.name}」的分数上限`); return
  }
  gs.counts[mid] = Math.min(20, cur + 1)
}

function scheduleSaveDraft() {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(async () => {
    try {
      const headers = { Authorization: `Bearer ${token()}` }
      await axios.put(`${API}/drafts/${user.id}/${SEMESTER_ID.value}`,
        { draft_data: { formState: formState.value, groupState: groupState.value } },
        { headers }
      )
    } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  }, 1500)
}

async function revokeApp(metricId) {
  const appId = submittedApps.value[metricId]
  if (!appId) return
  try {
    await axios.delete(`${API}/applications/${appId}`, { headers: { Authorization: `Bearer ${token()}` } })
    const newSet = new Set(submittedMetricIds.value)
    newSet.delete(metricId)
    submittedMetricIds.value = newSet
    const newMap = { ...submittedApps.value }
    delete newMap[metricId]
    submittedApps.value = newMap
    // 清理 formState 残留状态
    if (formState.value[metricId]) {
      formState.value[metricId].checked = false
      formState.value[metricId].uploadUrls = []
      formState.value[metricId].count = 1
      formState.value[metricId].expanded = false
      formState.value[metricId].selectedKey = null
      formState.value[metricId].avgInput = ''
    }
    // 清理 groupState 中对该 metricId 的引用
    for (const l1 of categories.value) {
      for (const l2 of l1.children) {
        if (isGrouped(l2)) {
          const gs = groupState.value[l2.id]
          if (!gs) continue
          if (gs.selectedIds && gs.selectedIds.includes(metricId)) {
            gs.selectedIds = gs.selectedIds.filter(id => id !== metricId)
          }
          if (gs.selectedId === metricId) gs.selectedId = null
          if (gs.cadreSelected) {
            for (const grpKey of Object.keys(gs.cadreSelected)) {
              if (gs.cadreSelected[grpKey] === metricId) gs.cadreSelected[grpKey] = null
            }
          }
        }
      }
    }
    ElMessage.success('已撤回申请')
  } catch (e) {
    ElMessage.error('撤回失败：' + (e.response?.data?.message || e.message))
  }
}

async function handleSubmit() {
  const semesterId = SEMESTER_ID.value
  const selected = []

  for (const l1 of categories.value)
    for (const l2 of l1.children) {
      if (isGrouped(l2)) {
        const gs = groupState.value[l2.id]
        if (!gs) continue
        if (isMultiSelect(l2)) {
          // 多选：每个选中项单独提交，支持多次
          for (const mid of gs.selectedIds) {
            const m = l2.metrics.find(x => x.id === mid)
            if (!m) continue
            if (approvedMetricIds.value.has(m.id)) continue   // 已审核通过跳过
            const s = formState.value[m.id]
            const count = gs.counts?.[mid] || 1
            if (m.requires_proof && s.uploadUrls.length === 0) {
              ElMessage.warning(`「${m.name}」需要上传证明材料`)
              return
            }
            selected.push({ metric_id: m.id, score_claimed: parseFloat(m.score_value) * count, attachment_urls: s.uploadUrls, extra_data: { metric_name: m.name, count, score_each: parseFloat(m.score_value) } })
          }
        } else if (isCadreCat(l2)) {
          // 学生干部：每个子分组独立单选，收集所有子分组已选项
          for (const grp of CADRE_GROUPS) {
            const mid = gs.cadreSelected?.[grp.key]
            if (!mid) continue
            if (approvedMetricIds.value.has(mid)) continue
            if (submittedMetricIds.value.has(mid)) continue
            const m = l2.metrics.find(x => x.id === mid)
            if (!m) continue
            selected.push({ metric_id: m.id, score_claimed: parseFloat(m.score_value), attachment_urls: [], extra_data: { metric_name: m.name, cadre_group: grp.label } })
          }
        } else {
          // 单选
          if (!gs.selectedId) continue
          if (approvedMetricIds.value.has(gs.selectedId)) continue   // 已审核通过跳过
          const m = l2.metrics.find(x => x.id === gs.selectedId)
          if (!m) continue
          const s = formState.value[m.id]
          if (m.requires_proof && s.uploadUrls.length === 0) {
            ElMessage.warning(`「${m.name}」需要上传证明材料`)
            return
          }
          selected.push({ metric_id: m.id, score_claimed: parseFloat(m.score_value), attachment_urls: s.uploadUrls, extra_data: { metric_name: m.name, score: parseFloat(m.score_value) } })
        }
      } else {
        for (const m of l2.metrics) {
          const s = formState.value[m.id]
          if (m.score_type === 'formula') {
            if (approvedMetricIds.value.has(m.id)) continue  // 已审核通过跳过
            if (submittedMetricIds.value.has(m.id)) continue  // 已提交待审核跳过
            const avg = parseFloat(s.avgInput)
            if (isNaN(avg) || avg < 0 || avg > 100) {
              ElMessage.warning(`「${m.name}」请输入 0–100 之间的有效分数`)
              return
            }
            if (m.requires_proof && s.uploadUrls.length === 0) {
              ElMessage.warning(`「${m.name}」需要上传证明材料`)
              return
            }
            selected.push({
              metric_id: m.id,
              score_claimed: parseFloat((avg * 0.5).toFixed(2)),
              attachment_urls: s.uploadUrls,
              extra_data: { course_avg: avg },
            })
          } else if (m.score_type === 'tiered') {
            if (!s.selectedKey) continue
            if (approvedMetricIds.value.has(m.id)) continue  // 已审核通过跳过
            if (submittedMetricIds.value.has(m.id)) continue  // 已提交待审核跳过
            const opt = parseTieredOptions(m).find(o => o.key === s.selectedKey)
            if (!opt) continue
            if (m.requires_proof && s.uploadUrls.length === 0) {
              ElMessage.warning(`「${m.name}」需要上传证明材料`)
              return
            }
            selected.push({
              metric_id: m.id,
              score_claimed: parseFloat(opt.score),
              attachment_urls: s.uploadUrls,
              extra_data: { tiered_key: s.selectedKey, tiered_label: opt.label, score: parseFloat(opt.score) },
            })
          } else {
            if (!s.checked) continue
            if (approvedMetricIds.value.has(m.id)) continue  // 已审核通过跳过
            if (m.requires_proof && s.uploadUrls.length === 0) {
              ElMessage.warning(`「${m.name}」需要上传证明材料`)
              return
            }
            selected.push({
              metric_id: m.id,
              score_claimed: parseFloat(m.score_value) * (s.count || 1),
              attachment_urls: s.uploadUrls,
              extra_data: { count: s.count },
            })
          }
        }
      }
    }

  if (!selected.length) { ElMessage.warning('请至少选择一项加分指标'); return }

  submitting.value = true
  try {
    const headers = { Authorization: `Bearer ${token()}` }
    // 仅撤回本次也选中的同一 metric_id 的 pending 申请（避免覆盖其他已提交项）
    const selectedMetricIds = new Set(selected.map(x => x.metric_id))
    for (const [metricId, appId] of Object.entries(submittedApps.value)) {
      if (submittedMetricIds.value.has(Number(metricId)) && selectedMetricIds.has(Number(metricId))) {
        try { await axios.delete(`${API}/applications/${appId}`, { headers }) } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
      }
    }
    let ok = 0
    for (const item of selected) {
      await axios.post(`${API}/applications`, {
        user_id: user.id,
        semester_id: semesterId,
        metric_id: item.metric_id,
        score_claimed: item.score_claimed,
        attachment_urls: item.attachment_urls,
        extra_data: item.extra_data,
      }, { headers })
      ok++
    }
    ElMessage.success(`成功提交 ${ok} 项申请，等待审核`)
    // 清除草稿，刷新已提交集合
    try {
      const headers = { Authorization: `Bearer ${token()}` }
      await axios.delete(`${API}/drafts/${user.id}/${SEMESTER_ID.value}`, { headers })
      const appsRes = await axios.get(`${API}/applications?user_id=${user.id}&semester_id=${SEMESTER_ID.value}`, { headers })
      if (appsRes.data.success) {
        const map = {}
        const ids = new Set()
        const approvedIds = new Set()
        for (const app of appsRes.data.data) {
          if (app.status === 'pending' || app.status === 'approved') {
            map[app.metric_id] = app.id
            if (app.status === 'pending') ids.add(app.metric_id)
            if (app.status === 'approved') approvedIds.add(app.metric_id)
          }
        }
        submittedApps.value = map
        submittedMetricIds.value = ids
        approvedMetricIds.value = approvedIds
      }
    } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
    for (const key of Object.keys(formState.value)) {
      if (approvedMetricIds.value.has(Number(key))) continue  // 已审核通过保留
      const s = formState.value[key]
      s.checked = false; s.uploadUrls = []; s.count = 1
      s.expanded = false; s.selectedKey = null
      if (!submittedMetricIds.value.has(Number(key))) s.avgInput = ''
    }
    for (const key of Object.keys(groupState.value)) {
      groupState.value[key].expanded = false
      groupState.value[key].selectedId = null
      if (groupState.value[key].selectedIds) {
        groupState.value[key].selectedIds = groupState.value[key].selectedIds.filter(id => approvedMetricIds.value.has(id))
      }
      if (groupState.value[key].cadreSelected) {
        for (const grpKey of Object.keys(groupState.value[key].cadreSelected)) {
          const mid = groupState.value[key].cadreSelected[grpKey]
          if (mid && !approvedMetricIds.value.has(mid) && !submittedMetricIds.value.has(mid)) {
            groupState.value[key].cadreSelected[grpKey] = null
          }
        }
      }
    }
  } catch (e) {
    ElMessage.error('提交失败：' + (e.response?.data?.message || e.message))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="sub-wrap">
    <div class="sub-head">
      <div class="sub-title-row">
        <span class="sub-title">综测填报</span>
        <span class="sub-hint">请勾选本学期取得的成果，上传相应证明材料后提交</span>
      </div>
      <div v-if="countdownText" class="deadline-bar" :class="{ passed: deadlinePassed }">
        {{ countdownText }}
      </div>
    </div>
    <div class="top-divider"></div>

    <div v-if="loading" class="state-center">加载指标中…</div>

    <template v-else>
      <div v-for="l1 in categories" :key="l1.id" class="l1-section">
        <div class="l1-header">
          <span class="l1-name">{{ l1.name }}</span>
        </div>

        <div v-for="l2 in l1.children" :key="l2.id" class="l2-section">
          <div class="l2-name">{{ l2.name }}</div>

          <!-- 分组折叠（竞赛/项目等多选一）-->
          <template v-if="isGrouped(l2)">
            <!-- 学生干部：5个子分组各自独立单选 -->
            <template v-if="isCadreCat(l2)">
              <div class="cadre-note">上限 10 分；各部分中如担任多个职务，只计分数最高的一项</div>
              <div v-for="grp in CADRE_GROUPS" :key="grp.key" class="cadre-group">
                <div
                  class="metric-row tiered-header"
                  :class="{ expanded: groupState[l2.id]?.cadreExpanded?.[grp.key], selected: groupState[l2.id]?.cadreSelected?.[grp.key] }"
                  @click="toggleCadreGroup(l2, grp.key)"
                >
                  <div class="metric-expand-icon">{{ groupState[l2.id]?.cadreExpanded?.[grp.key] ? '▾' : '▸' }}</div>
                  <div class="metric-info">
                    <span class="metric-name">{{ grp.label }}</span>
                    <span class="cadre-note-inline">{{ grp.note }}</span>
                  </div>
                  <div class="metric-selected-label" v-if="groupState[l2.id]?.cadreSelected?.[grp.key]">
                    已选：{{ l2.metrics.find(m => m.id === groupState[l2.id].cadreSelected[grp.key])?.name }}
                    <span class="selected-score">+{{ l2.metrics.find(m => m.id === groupState[l2.id].cadreSelected[grp.key])?.score_value }}</span>
                  </div>
                  <div class="approved-tag" v-if="l2.metrics.filter(m => grp.metricNames.includes(m.name)).some(m => approvedMetricIds.has(m.id))">已通过</div>
                  <div class="submitted-group-tag" v-else-if="l2.metrics.filter(m => grp.metricNames.includes(m.name)).some(m => submittedMetricIds.has(m.id))">审核中</div>
                  <div class="metric-score" v-else-if="!groupState[l2.id]?.cadreSelected?.[grp.key]" style="color:var(--text-faint);font-size:12px">点击选择</div>
                </div>
                <div v-if="groupState[l2.id]?.cadreExpanded?.[grp.key]" class="tiered-panel">
                  <div
                    v-for="m in l2.metrics.filter(m => grp.metricNames.includes(m.name))"
                    :key="m.id"
                    class="tiered-option"
                    :class="{ on: groupState[l2.id].cadreSelected?.[grp.key] === m.id, submitted: submittedMetricIds.has(m.id), approved: approvedMetricIds.has(m.id) }"
                    @click.stop="selectCadreItem(l2, grp.key, m.id)"
                  >
                    <div class="radio-dot" :class="{ on: groupState[l2.id].cadreSelected?.[grp.key] === m.id || approvedMetricIds.has(m.id) }"></div>
                    <span class="opt-label">{{ m.name }}</span>
                    <span class="opt-score">+{{ m.score_value }}</span>
                    <span class="approved-tag" v-if="approvedMetricIds.has(m.id)">已通过</span>
                    <template v-else>
                      <button v-if="submittedMetricIds.has(m.id)" class="revoke-btn" @click.stop="revokeApp(m.id)">撤回</button>
                      <span v-if="submittedMetricIds.has(m.id)" class="submitted-dot">●</span>
                    </template>
                  </div>
                </div>
              </div>
            </template>

            <!-- 普通分组（竞赛/项目等）-->
            <template v-else>
            <div
              class="metric-row tiered-header"
              :class="{ expanded: groupState[l2.id]?.expanded, selected: groupState[l2.id]?.selectedId }"
              @click="toggleGroup(l2)"
            >
              <div class="metric-expand-icon">{{ groupState[l2.id]?.expanded ? '▾' : '▸' }}</div>
              <div class="metric-info">
                <span class="metric-name">{{ l2.name }}
                  <span v-if="l2.metrics[0]?.max_score" class="name-cap">（上限 {{ l2.metrics[0].max_score }} 分）</span>
                </span>
              </div>
              <div class="metric-selected-label" v-if="isMultiSelect(l2) ? groupState[l2.id]?.selectedIds?.length : groupState[l2.id]?.selectedId">
                <span v-if="isMultiSelect(l2)">已选 {{ groupState[l2.id].selectedIds.length }} 项</span>
                <span v-else>已选：{{ l2.metrics.find(m => m.id === groupState[l2.id].selectedId)?.name }}
                  <span class="selected-score">+{{ l2.metrics.find(m => m.id === groupState[l2.id].selectedId)?.score_value }}</span>
                </span>
              </div>
              <div class="approved-tag" v-if="l2.metrics.some(m => approvedMetricIds.has(m.id))">已通过 {{ l2.metrics.filter(m => approvedMetricIds.has(m.id)).length }} 项</div>
              <div class="submitted-group-tag" v-if="l2.metrics.some(m => submittedMetricIds.has(m.id))">
                审核中 {{ l2.metrics.filter(m => submittedMetricIds.has(m.id)).length }} 项
              </div>
              <div class="metric-score" v-if="!l2.metrics.some(m => approvedMetricIds.has(m.id)) && !l2.metrics.some(m => submittedMetricIds.has(m.id)) && !(isMultiSelect(l2) ? groupState[l2.id]?.selectedIds?.length : groupState[l2.id]?.selectedId)" style="color:var(--text-faint);font-size:12px">点击选择</div>
            </div>

            <div v-if="groupState[l2.id]?.expanded" class="tiered-panel">
              <div
                v-for="m in l2.metrics"
                :key="m.id"
                class="tiered-option"
                :class="{ on: isMultiSelect(l2) ? groupState[l2.id].selectedIds.includes(m.id) : groupState[l2.id].selectedId === m.id, submitted: submittedMetricIds.has(m.id), approved: approvedMetricIds.has(m.id) }"
                @click.stop="selectGroupItem(l2, m.id)"
              >
                <!-- 多选用方形checkbox，单选用圆形radio -->
                <div v-if="isMultiSelect(l2)" class="check-box small" :class="{ on: groupState[l2.id].selectedIds.includes(m.id) || approvedMetricIds.has(m.id) }">
                  <svg v-if="groupState[l2.id].selectedIds.includes(m.id) || approvedMetricIds.has(m.id)" viewBox="0 0 12 12" width="9" height="9">
                    <polyline points="1.5,6 4.5,9 10.5,3" stroke="#FAFAF8" stroke-width="1.8" fill="none" stroke-linecap="round"/>
                  </svg>
                </div>
                <div v-else class="radio-dot" :class="{ on: groupState[l2.id].selectedId === m.id || approvedMetricIds.has(m.id) }"></div>
                <span class="opt-label">{{ m.name }}</span>
                <span class="opt-score">+{{ m.score_value }}</span>
                <span class="approved-tag" v-if="approvedMetricIds.has(m.id)">已通过</span>
                <template v-else>
                  <button v-if="submittedMetricIds.has(m.id)" class="revoke-btn" @click.stop="revokeApp(m.id)">撤回</button>
                  <span v-if="submittedMetricIds.has(m.id)" class="submitted-dot">●</span>
                </template>
              </div>

              <!-- 多选：每个已选项单独显示数量和上传区 -->
              <template v-if="isMultiSelect(l2)">
                <div v-for="mid in groupState[l2.id].selectedIds" :key="mid" class="tiered-upload multi-upload">
                  <div class="multi-upload-header">
                    <div class="multi-upload-label">{{ l2.metrics.find(m=>m.id===mid)?.name }}</div>
                    <div class="multi-count">
                      <span style="font-size:11px;color:var(--text-muted);margin-right:8px">获得次数</span>
                      <button class="cnt-btn" @click.stop="groupState[l2.id].counts[mid] = Math.max(1, (groupState[l2.id].counts[mid]||1) - 1)">−</button>
                      <span class="cnt-val">{{ groupState[l2.id].counts?.[mid] || 1 }}</span>
                      <button class="cnt-btn" :disabled="isGroupAtCap(mid, l2.metrics)" @click.stop="handleGroupPlusClick(mid, l2.id, l2.metrics)">+</button>
                    </div>
                  </div>
                  <el-upload :show-file-list="false" :before-upload="() => false" :on-change="(file) => handleUpload(mid, file)" accept="image/*,.pdf">
                    <button class="upload-btn-prominent" :disabled="formState[mid]?.uploading">
                      {{ formState[mid]?.uploading ? '上传中…' : '📎 上传证明材料' }}
                    </button>
                  </el-upload>
                  <div class="uploaded-list">
                    <span v-for="(url, i) in formState[mid]?.uploadUrls || []" :key="i" class="uploaded-item">
                      附件{{ i+1 }}<span class="remove-url" @click="removeUrl(mid, i)">×</span>
                    </span>
                  </div>
                </div>
              </template>

              <!-- 单选上传区 -->
              <div class="tiered-upload" v-if="!isMultiSelect(l2) && groupState[l2.id]?.selectedId">
                <el-upload :show-file-list="false" :before-upload="() => false" :on-change="(file) => handleUpload(groupState[l2.id].selectedId, file)" accept="image/*,.pdf">
                  <button class="upload-btn-prominent" :disabled="formState[groupState[l2.id].selectedId]?.uploading">
                    {{ formState[groupState[l2.id].selectedId]?.uploading ? '上传中…' : '📎 上传证明材料' }}
                  </button>
                </el-upload>
                <div class="uploaded-list">
                  <span v-for="(url, i) in formState[groupState[l2.id].selectedId]?.uploadUrls || []" :key="i" class="uploaded-item">
                    附件{{ i+1 }}<span class="remove-url" @click="removeUrl(groupState[l2.id].selectedId, i)">×</span>
                  </span>
                </div>
              </div>
            </div>
            </template><!-- end 普通分组 -->
          </template>

          <!-- 普通指标逐条展示 -->
          <template v-else>
          <div v-for="m in l2.metrics" :key="m.id">
            <!-- formula 类型：课程平均分输入 -->
            <template v-if="m.score_type === 'formula'">
              <div class="metric-row checked">
                <div class="metric-info">
                  <span class="metric-name">{{ m.name }}</span>
                  <span class="approved-tag" v-if="approvedMetricIds.has(m.id)">已通过</span>
                  <span class="submitted-tag" v-else-if="submittedMetricIds.has(m.id)">审核中</span>
                  <button class="revoke-btn" v-if="submittedMetricIds.has(m.id)" @click.stop="revokeApp(m.id)">撤回</button>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
                  <input
                    v-model="formState[m.id].avgInput"
                    type="number"
                    min="0" max="100" step="0.1"
                    placeholder="输入平均分"
                    class="avg-input"
                    @input="e => { const v=parseFloat(e.target.value); if(v>100) formState[m.id].avgInput='100'; if(v<0) formState[m.id].avgInput='0'; }"
                  />
                  <span class="avg-preview" v-if="formState[m.id].avgInput !== ''">
                    → {{ (parseFloat(formState[m.id].avgInput)||0) > 0 ? ((parseFloat(formState[m.id].avgInput)*0.5).toFixed(2)) : 0 }} 分
                  </span>
                </div>
              </div>
            </template>

            <!-- tiered 类型：可展开折叠 -->
            <template v-else-if="m.score_type === 'tiered'">
              <div
                class="metric-row tiered-header"
                :class="{ expanded: formState[m.id]?.expanded, selected: formState[m.id]?.selectedKey }"
                @click="toggleExpand(m)"
              >
                <div class="metric-expand-icon">{{ formState[m.id]?.expanded ? '▾' : '▸' }}</div>
                <div class="metric-info">
                  <span class="metric-name">{{ m.name }}<span v-if="m.max_score" class="name-cap">（上限 {{ m.max_score }} 分）</span></span>
                  <div class="metric-tags">
                    <span v-if="m.is_deduction" class="tag deduct">扣分</span>
                    <span class="tag tiered-tag">分级</span>
                  </div>
                </div>
                <div class="metric-selected-label" v-if="formState[m.id]?.selectedKey">
                  已选：{{ parseTieredOptions(m).find(o => o.key === formState[m.id].selectedKey)?.label }}
                  <span class="selected-score">
                    +{{ parseTieredOptions(m).find(o => o.key === formState[m.id].selectedKey)?.score }}
                  </span>
                </div>
                <div class="metric-score" v-else style="color:var(--text-faint);font-size:12px">点击选择</div>
              </div>

              <!-- 展开面板 -->
              <div v-if="formState[m.id]?.expanded" class="tiered-panel">
                <div
                  v-for="opt in parseTieredOptions(m)"
                  :key="opt.key"
                  class="tiered-option"
                  :class="{ on: formState[m.id].selectedKey === opt.key }"
                  @click.stop="selectTieredKey(m, opt.key)"
                >
                  <div class="radio-dot" :class="{ on: formState[m.id].selectedKey === opt.key }"></div>
                  <span class="opt-label">{{ opt.label }}</span>
                  <span class="opt-score" :class="{ deduct: m.is_deduction }">
                    {{ m.is_deduction ? '' : '+' }}{{ opt.score }}
                  </span>
                </div>

                <!-- 上传区 -->
                <div class="tiered-upload" v-if="formState[m.id]?.selectedKey">
                  <el-upload
                    :show-file-list="false"
                    :before-upload="() => false"
                    :on-change="(file) => handleUpload(m.id, file)"
                    accept="image/*,.pdf"
                  >
                    <button class="upload-btn" :disabled="formState[m.id].uploading">
                      {{ formState[m.id].uploading ? '上传中…' : '📎 上传材料' }}
                    </button>
                  </el-upload>
                  <div class="uploaded-list">
                    <span
                      v-for="(url, i) in formState[m.id].uploadUrls"
                      :key="i"
                      class="uploaded-item"
                    >
                      附件{{ i + 1 }}
                      <span class="remove-url" @click="removeUrl(m.id, i)">×</span>
                    </span>
                  </div>
                </div>
              </div>
            </template>

            <!-- fixed 类型：勾选行 -->
            <template v-else-if="m.score_type === 'fixed'">
              <div
                class="metric-row"
                :class="{ checked: formState[m.id]?.checked, approved: approvedMetricIds.has(m.id) }"
              >
                <div
                  class="metric-check"
                  @click="!approvedMetricIds.has(m.id) && (formState[m.id].checked = !formState[m.id].checked)"
                >
                  <div class="check-box" :class="{ on: formState[m.id]?.checked || approvedMetricIds.has(m.id) }">
                    <svg v-if="formState[m.id]?.checked || approvedMetricIds.has(m.id)" viewBox="0 0 12 12" width="10" height="10">
                      <polyline points="1.5,6 4.5,9 10.5,3" stroke="#FAFAF8" stroke-width="1.8" fill="none" stroke-linecap="round"/>
                    </svg>
                  </div>
                </div>

                <div class="metric-info" @click="!approvedMetricIds.has(m.id) && (formState[m.id].checked = !formState[m.id].checked)">
                  <span class="metric-name">{{ m.name }}</span>
                  <div class="metric-tags">
                    <span v-if="m.is_deduction" class="tag deduct">扣分</span>
                    <span v-if="m.max_score" class="tag cap">上限 {{ m.max_score }} 分</span>
                    <span v-if="m.is_one_time" class="tag once">仅一次</span>
                  </div>
                </div>

                <div class="metric-score" :class="{ deduct: m.is_deduction }">
                  {{ m.is_deduction ? '' : '+' }}{{ m.score_value }}
                </div>
                <span class="approved-tag" v-if="approvedMetricIds.has(m.id)">已通过</span>
                <span class="submitted-tag" v-else-if="submittedMetricIds.has(m.id)">审核中</span>
                <button class="revoke-btn" v-if="submittedMetricIds.has(m.id)" @click.stop="revokeApp(m.id)">撤回</button>

                <div class="metric-count" v-if="formState[m.id]?.checked && !m.is_one_time">
                  <button class="cnt-btn" @click="formState[m.id].count = Math.max(1, formState[m.id].count - 1)">−</button>
                  <span class="cnt-val">{{ formState[m.id].count }}</span>
                  <button class="cnt-btn" :disabled="isAtCap(m)" @click="handlePlusClick(m)">+</button>
                </div>
                <div class="metric-count" v-else></div>

                <div class="metric-upload" v-if="formState[m.id]?.checked && m.requires_proof">
                  <el-upload
                    :show-file-list="false"
                    :before-upload="() => false"
                    :on-change="(file) => handleUpload(m.id, file)"
                    accept="image/*,.pdf"
                  >
                    <button class="upload-btn" :disabled="formState[m.id].uploading">
                      {{ formState[m.id].uploading ? '上传中…' : '📎 上传材料' }}
                    </button>
                  </el-upload>
                  <div class="uploaded-list">
                    <span
                      v-for="(url, i) in formState[m.id].uploadUrls"
                      :key="i"
                      class="uploaded-item"
                    >
                      附件{{ i + 1 }}
                      <span class="remove-url" @click="removeUrl(m.id, i)">×</span>
                    </span>
                  </div>
                </div>
                <div class="metric-upload" v-else></div>
              </div>
            </template>
          </div>
          </template><!-- end v-else ordinary metrics -->
        </div>
      </div>

      <div class="submit-bar">
        <button class="submit-btn" :disabled="submitting || deadlinePassed" @click="handleSubmit">
          {{ deadlinePassed ? '填报已截止' : submitting ? '提交中…' : '提交填报' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');
* { box-sizing: border-box; }

.sub-wrap { padding: 40px 48px; font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
.sub-head { display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px; }
.sub-title-row { display: flex; align-items: baseline; gap: 16px; }
.sub-title { font-family: 'Noto Serif SC', serif; font-size: 24px; font-weight: 700; color: var(--text); }
.sub-hint { font-size: 12px; color: var(--text-faint); letter-spacing: 0.5px; }
.deadline-bar { font-size: 12px; color: var(--green); letter-spacing: 0.5px; margin-top: 4px; }
.deadline-bar.passed { color: var(--accent); font-weight: 600; }
.top-divider { height: 1px; background: var(--border); margin-bottom: 32px; }
.state-center { padding: 80px 0; text-align: center; font-size: 14px; color: var(--text-faint); }

.l1-section { margin-bottom: 40px; }
.l1-header { display: flex; align-items: center; gap: 16px; margin-bottom: 20px; }
.l1-name { font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text); }
.l2-section { margin-bottom: 24px; }
.l2-name { font-size: 11px; letter-spacing: 3px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--border-light); }

.metric-row { display: flex; align-items: center; gap: 14px; padding: 12px; border-bottom: 1px solid var(--border-light); transition: background 0.12s; }
.metric-row:hover { background: var(--bg-hover); }
.metric-row.checked { background: var(--bg-hover); border-left: 2px solid var(--accent); padding-left: 10px; }
.metric-row:last-child { border-bottom: none; }

/* tiered 行头 */
.tiered-header { cursor: pointer; }
.tiered-header.expanded { background: var(--bg-hover); }
.tiered-header.selected { background: var(--bg-hover); }
.metric-expand-icon { font-size: 12px; color: var(--text-muted); flex-shrink: 0; width: 16px; }
.metric-selected-label { font-size: 12px; color: var(--green); display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.selected-score { font-weight: 700; }

/* tiered 展开面板 */
.tiered-panel { background: var(--bg-sub); border-bottom: 1px solid var(--border-light); padding: 8px 16px 12px 32px; }
.tiered-option { display: flex; align-items: center; gap: 10px; padding: 8px 8px; cursor: pointer; border-radius: 2px; transition: background 0.1s; }
.tiered-option:hover { background: var(--bg-hover); }
.tiered-option.on { background: var(--bg-hover); }
.radio-dot { width: 14px; height: 14px; border: 1.5px solid var(--text-muted); border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center; transition: all 0.15s; background: var(--bg); }
.radio-dot.on { border-color: var(--accent); background: var(--accent); box-shadow: inset 0 0 0 3px var(--bg); }
.opt-label { flex: 1; font-size: 13px; color: var(--text-sub); }
.opt-score { font-size: 13px; font-weight: 700; color: var(--green); min-width: 40px; text-align: right; }
.opt-score.deduct { color: var(--accent); }
.tiered-upload { padding: 10px 8px 4px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; border-top: 1px dashed var(--border); margin-top: 8px; }

.metric-check { flex-shrink: 0; cursor: pointer; }
.check-box { width: 16px; height: 16px; border: 1.5px solid var(--text-muted); background: var(--bg); display: flex; align-items: center; justify-content: center; transition: background 0.15s, border-color 0.15s; }
.check-box.on { background: var(--accent); border-color: var(--accent); }
.metric-info { flex: 1; cursor: pointer; display: flex; flex-direction: column; gap: 4px; }
.metric-name { font-size: 14px; color: var(--text); }
.name-cap { font-size: 12px; color: var(--text-muted); font-weight: 400; margin-left: 4px; }
.metric-tags { display: flex; gap: 6px; flex-wrap: wrap; }
.tag { font-size: 10px; padding: 1px 6px; letter-spacing: 0.5px; }
.tag.deduct { color: var(--accent); border: 1px solid rgba(200,57,43,0.3); }
.tag.cap { color: var(--text-muted); border: 1px solid var(--border); }
.tag.once { color: var(--text-muted); border: 1px solid var(--border); }
.tag.tiered-tag { color: #5B7FA6; border: 1px solid rgba(91,127,166,0.35); }
.metric-score { font-size: 14px; font-weight: 700; color: var(--green); min-width: 52px; text-align: right; flex-shrink: 0; }
.metric-score.deduct { color: var(--accent); }
.metric-count { display: flex; align-items: center; gap: 8px; min-width: 80px; flex-shrink: 0; }
.cnt-btn { width: 22px; height: 22px; background: none; border: 1px solid var(--border); color: var(--text-sub); font-size: 14px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: border-color 0.15s; line-height: 1; }
.cnt-btn:hover:not(:disabled) { border-color: var(--text); }
.cnt-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.cnt-val { font-size: 14px; color: var(--text); min-width: 16px; text-align: center; }
.metric-upload { min-width: 140px; flex-shrink: 0; }
.upload-btn { background: var(--accent); color: #fff; border: none; font-size: 12px; padding: 5px 14px; cursor: pointer; letter-spacing: 1px; transition: background 0.15s; font-family: inherit; }
.upload-btn:hover:not(:disabled) { background: #a82e24; }
.upload-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.uploaded-list { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.uploaded-item { font-size: 11px; color: var(--green); border: 1px solid rgba(46,125,82,0.3); padding: 1px 6px; display: flex; align-items: center; gap: 4px; }
.remove-url { color: var(--accent); cursor: pointer; font-size: 13px; line-height: 1; }
.remove-url:hover { opacity: 0.7; }

.upload-btn-prominent {
  background: var(--accent); color: #fff; border: none;
  font-size: 12px; padding: 7px 18px; cursor: pointer;
  letter-spacing: 1px; transition: background 0.15s; font-family: inherit;
}
.upload-btn-prominent:hover:not(:disabled) { background: #a82e24; }
.upload-btn-prominent:disabled { opacity: 0.4; cursor: not-allowed; }
.multi-upload { border-top: 1px dashed var(--border); margin-top: 4px; }
.multi-upload-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.multi-upload-label { font-size: 11px; color: var(--text-muted); letter-spacing: 0.5px; }
.multi-count { display: flex; align-items: center; gap: 6px; }
.check-box.small { width: 14px; height: 14px; flex-shrink: 0; }

.avg-input { width: 100px; border: none; border-bottom: 1px solid var(--border); background: transparent; font-size: 14px; color: var(--text); padding: 2px 4px; outline: none; font-family: inherit; }
.avg-input:focus { border-bottom-color: var(--text); }
.avg-input::-webkit-inner-spin-button { -webkit-appearance: none; }
.avg-preview { font-size: 13px; color: var(--green); font-weight: 700; }

.submit-bar { padding: 32px 0; display: flex; justify-content: center; border-top: 1px solid var(--border); margin-top: 16px; }
.submit-btn { padding: 14px 64px; background: var(--text); color: var(--bg); border: none; font-size: 13px; letter-spacing: 4px; cursor: pointer; transition: background 0.15s; font-family: inherit; }
.submit-btn:hover:not(:disabled) { background: var(--accent); }
.submit-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.submitted-tag { font-size: 10px; padding: 2px 6px; color: var(--green); border: 1px solid rgba(46,125,82,0.3); letter-spacing: 0.5px; flex-shrink: 0; }
.approved-tag { font-size: 10px; padding: 2px 6px; color: #C8392B; border: 1px solid rgba(200,57,43,0.35); letter-spacing: 0.5px; flex-shrink: 0; font-weight: 500; }
.metric-row.approved { opacity: 0.75; cursor: default; }
.tiered-option.approved { opacity: 0.75; cursor: default; }
.submitted-group-tag { font-size: 10px; padding: 2px 6px; color: var(--green); border: 1px solid rgba(46,125,82,0.3); letter-spacing: 0.5px; flex-shrink: 0; }
.submitted-dot { color: var(--green); font-size: 10px; flex-shrink: 0; }
.revoke-btn { background: none; border: 1px solid rgba(200,57,43,0.4); color: var(--accent); font-size: 10px; padding: 2px 7px; cursor: pointer; letter-spacing: 0.5px; flex-shrink: 0; transition: all 0.15s; }
.revoke-btn:hover { background: var(--accent); color: var(--bg); }
.tiered-option.submitted { opacity: 0.6; }
.cadre-group { margin-bottom: 4px; }
.cadre-note { font-size: 11px; color: var(--text-muted); padding: 4px 0 6px 2px; letter-spacing: 0.3px; }
.cadre-note-inline { font-size: 10px; color: var(--text-faint); margin-left: 6px; }

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.sub-head   { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.sub-body   { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.submit-bar { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.18s both; }
</style>
