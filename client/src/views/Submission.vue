<script setup>
import { ref, onMounted, watch, computed, nextTick } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'
// 档位解析与移动端共用同一份实现 —— 两端各留一份必然漂移（已发生过一次）
import { parseTieredOptions, TIER_LABELS, TIER_ORDER, needsCountInput, tierOptionKeyOfExtra } from '../utils/tierOptions'
// 「报过即止」的判定同样共用：一次性（证书）与单选（干部）之外，一律允许继续填报
import { isReportOnce, capHint, isCapWarning } from '../utils/scoreLimits'
import {
  CADRE_GROUPS,
  isCadreCat,
  findMetricInTree,
  useDeadlineCountdown,
  useMetricUsage,
} from '../composables/useSubmissionHelpers'
import { readStoredUser } from '../utils/safeUser'

const emit = defineEmits(['back'])
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()

// 说明：这里**不再**用 localStorage.token 判断登录态。生产启用了 AUTH_COOKIE_ONLY，
// JWT 只存在于 HttpOnly cookie、按设计从不暴露给 JS，localStorage.token 恒为空。
// 此前那道 `if (!token()) → '请先登录'` 的前端守卫会让已登录用户一点开填报页就被告知
// 「请先登录」。登录态由路由守卫与后端 401 共同保证。
// （下方请求头里残留的 Authorization 在 cookie-only 模式下会被服务端忽略，不影响功能；
//   统一改用 createApiClient 的清理另立任务。）

const categories = ref([])
const loading = ref(false)
const submitting = ref(false)
const missingProofMetrics = ref([])
const missingProofAlert = ref(null)
const formState = ref({})   // fixed/formula 指标状态
const groupState = ref({})  // l2分类折叠状态

const submittedApps = ref({})   // metric_id -> application_id 映射
const submittedMetricIds = ref(new Set())  // 已提交的 metric_id 集合（pending）
const approvedMetricIds = ref(new Set())
// 每个指标「已占用」的分值 = 已批准 + 审核中申报的分值。
// 与计分办法一致的模型：「上限达到 X 分不再累加」说的是累计分值，
// 而不是「报过一条就把整个指标锁死」。
const usedScoreByMetric = ref({})   // metric_id -> 已占用分值（已批准 + 审核中）
const usedCountByMetric = ref({})   // metric_id -> 已报条数（已批准 + 审核中）
const SEMESTER_ID = ref(null)

// 倒计时
const { submitDeadline, deadlinePassed, countdownText, startDeadlineTimer } = useDeadlineCountdown({ prefix: '距截止还有 ' })

const GROUPED_CATS = ['学科竞赛（团体）','学科竞赛（个人）','创新创业项目','社会实践','论文发表','专利与科研','政治类竞赛','体育竞赛','文艺竞赛','学生干部']
const MULTI_SELECT_CATS = ['学科竞赛（团体）','学科竞赛（个人）','创新创业项目','社会实践','政治类竞赛','体育竞赛','文艺竞赛']

function isGrouped(l2) { return GROUPED_CATS.includes(l2.name) }
function isMultiSelect(l2) { return MULTI_SELECT_CATS.includes(l2.name) }

onMounted(async () => {
  // 同上：不能用 localStorage.token 作为加载前置条件，否则 cookie-only 部署下
  // 填报页会直接空白（数据永远不加载）。
  loading.value = true
  // 加载截止日期
  try {
    const { data: semData } = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } })
    if (semData.data) {
      SEMESTER_ID.value = semData.data.id
      if (semData.data.submit_deadline) {
        startDeadlineTimer(semData.data.submit_deadline)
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
            // 分级指标改为多选：awards = [{ optId, uploadUrls, uploading, appId }]
            // 每个元素代表「一个奖项」，各自上传一份佐证，提交时各生成一条申请。
            // 同一档位可以加多次（例如两个省级一等奖）。
            formState.value[m.id] = { expanded: false, awards: [] }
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
      // 累加前必须清零：load() 在提交后、撤回后都会重跑，保留旧值会让同一批申报被
      // 重复计入 —— 已占用分值翻倍，可累计项没到上限却被判「已达上限」。
      usedScoreByMetric.value = {}
      usedCountByMetric.value = {}
      for (const app of appsRes.value.data.data) {
        if (app.status === 'pending' || app.status === 'approved') {
          map[app.metric_id] = app.id
          if (app.status === 'pending') ids.add(app.metric_id)
          if (app.status === 'approved') approvedIds.add(app.metric_id)
          const used = app.status === 'approved'
            ? (Number(app.score_approved) || 0)
            : (Number(app.score_claimed) || 0)
          usedScoreByMetric.value[app.metric_id] = (usedScoreByMetric.value[app.metric_id] || 0) + used
          usedCountByMetric.value[app.metric_id] = (usedCountByMetric.value[app.metric_id] || 0) + 1
          // 刻意**不**把已申报的附件回填进表单。
          // 可累计项现在允许在同一指标下继续新增，若回填，学生新增第二条时会
          // 带着上一条的佐证一起提交 —— 审核人会在两条申报里看到同一张照片。
          // 已报了什么在「我的申报」里看；新增的每一条应当有自己的佐证。
          // （分级指标的奖项是逐条带回 appId 的，各自的附件归属明确，不受影响。）
        }
      }
      submittedApps.value = map
      submittedMetricIds.value = ids
      approvedMetricIds.value = approvedIds

      // 分级指标：按档位建立「已通过 / 审核中」索引，界面据此逐档提示，
      // 并把审核中的档位还原成可编辑的 picks（含次数与该档附件）。
      const approvedTierMap = {}
      const pendingTierMap = {}
      for (const app of appsRes.value.data.data) {
        const optId = tierKeyOfExtra(app.extra_data)
        if (!optId) continue
        const bucket = app.status === 'approved' ? approvedTierMap : (app.status === 'pending' ? pendingTierMap : null)
        if (!bucket) continue
        if (!bucket[app.metric_id]) bucket[app.metric_id] = new Set()
        bucket[app.metric_id].add(optId)
      }
      tierApprovedKeys.value = approvedTierMap
      tierPendingKeys.value = pendingTierMap

      // approved 与 pending 都不自动勾选；pending 仅恢复附件供查看（见下）
      for (const mid of approvedIds) {
        if (formState.value[mid]) formState.value[mid].checked = false
      }
      // 「审核中」的项**不再自动勾选**。可累计项现在允许继续新增，若仍自动勾选，
      // 学生点一下提交就会把已经报过的项原样再报一遍、重复占用额度。
      // 已报了什么由「审核中」标签呈现；要追加需要学生主动勾选。
      // （移动端本来就不设置 checked，两端现在一致。）
      for (const mid of ids) {
        if (formState.value[mid]) formState.value[mid].checked = false
        // 恢复 formula 类型的 avgInput（从 extra_data.course_avg 取回）
        const pendingApp = appsRes.value.data.data.find(a => a.metric_id === mid && a.status === 'pending')
        if (pendingApp?.extra_data?.course_avg != null && formState.value[mid]) {
          formState.value[mid].avgInput = String(pendingApp.extra_data.course_avg)
        }
        // 恢复分级指标的已选奖项（一个奖项一条；带各自的附件与申请号）
        if (Array.isArray(formState.value[mid]?.awards)) {
          for (const app of appsRes.value.data.data) {
            if (app.metric_id !== mid || app.status !== 'pending') continue
            const optId = tierKeyOfExtra(app.extra_data)
            if (!optId) continue
            formState.value[mid].awards.push({
              optId,
              uploadUrls: Array.isArray(app.attachment_urls)
                ? app.attachment_urls
                : (() => { try { return JSON.parse(app.attachment_urls || '[]') } catch { return [] } })(),
              uploading: false,
              appId: app.id,
            })
          }
        }
        // 恢复 grouped multiSelect 的 selectedIds 与「获得次数」
        for (const l1 of data.data)
          for (const l2 of l1.children) {
            if (isGrouped(l2) && isMultiSelect(l2) && l2.metrics.some(m => m.id === mid)) {
              if (!groupState.value[l2.id].selectedIds.includes(mid))
                groupState.value[l2.id].selectedIds.push(mid)
              // 次数也要一起还原：否则重新打开填报页时次数回落成 1，
              // 界面显示的分数与已提交申请的分值对不上（提交时用的是 extra_data.count）
              if (pendingApp?.extra_data?.count != null) {
                if (!groupState.value[l2.id].counts) groupState.value[l2.id].counts = {}
                groupState.value[l2.id].counts[mid] = Math.max(1, Number(pendingApp.extra_data.count) || 1)
              }
            }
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
          const cur = formState.value[k]
          const metric = findMetric(k)
          if (!cur || !metric) continue
          const { awards, uploadUrls, ...rest } = v || {}
          Object.assign(cur, rest)
          // 「已审核通过就整条跳过」是错的：可累计项与可多奖项的分级项报过一条之后
          // 仍能继续新增，草稿里那些尚未提交的内容必须恢复回来，否则学生填好、传完
          // 附件、一切换页面就全没了。一次性与单选才按「报过即止」跳过。
          if (!canAddMore(metric)) continue
          // 只有「整指标一份佐证」的形态才回填到 cur 上；分级指标的佐证挂在每条奖项上，
          // 跟着 awards 走，不能写到指标层。
          if (Array.isArray(uploadUrls) && uploadUrls.length && Array.isArray(cur.uploadUrls) && !cur.uploadUrls.length) {
            cur.uploadUrls = uploadUrls
          }
          if (!Array.isArray(awards) || !awards.length) continue
          if (!Array.isArray(cur.awards)) cur.awards = []
          // 逐条并入，不整体覆盖：cur.awards 里已含服务端带回来的已提交奖项（带 appId），
          // 覆盖会把它们抹掉，下一次提交就重复落库。已提交过的同档同附件条目也要跳过。
          const submittedSigs = new Set(
            cur.awards.filter(a => a.appId)
              .map(a => `${a.optId}|${[...(a.uploadUrls || [])].sort().join(',')}`)
          )
          for (const award of awards) {
            if (!award || award.appId) continue
            const sig = `${award.optId}|${[...(award.uploadUrls || [])].sort().join(',')}`
            if (submittedSigs.has(sig)) continue
            cur.awards.push(award)
          }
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

const { usedScoreOf, usedCountOf, usedSummary } = useMetricUsage({
  usedScoreByMetric,
  usedCountByMetric,
  submittedMetricIds,
  approvedMetricIds,
})

function canAddMore(m) {
  if (!m) return false
  if (!isReportOnce(m)) return true
  const reported = submittedMetricIds.value.has(m.id) || approvedMetricIds.value.has(m.id)
  return !reported
}

const findMetric = (id) => findMetricInTree(categories, id)

function toggleExpand(m) {
  const s = formState.value[m.id]
  if (!s) return
  s.expanded = !s.expanded
}



/**
 * 把 score_config 解析成可渲染的选项数组。
 *
 * 数据库里 score_config 是**对象**，两种取值形态：
 *   - 数值：{"1a":3.5,"1b":3}            → 每个键一个选项
 *   - 数组：{"national":[8,7,6,5,4]}      → 每个键 × 每个名次一个选项，
 *                                          数组末位在计分办法里表示"仅参与"
 * 与服务端 resolveClaimedScore 的口径一致：数组形态提交时必须带 rank，
 * 它按 rank 取第 N 个元素（rank 从 1 开始）。
 *
 * 此前这里只认数组（`Array.isArray(opts) ? opts : []`），遇到对象一律返回空数组，
 * 于是所有分档指标展开后一个选项都没有 —— 学生既看不到、也选不了。
 */

// ── 分级指标的多选（档位可多选、每个奖项各一条记录、各传一份佐证）────────────
// 关键语义：计分办法的「上限达到X分不再累加」是**累计**封顶，所以同一类别获得多个
// 奖项都应能申报（如两个省级一等奖，各 6 分本身都没超该指标 8 分的上限），累计分值
// 由审批时按上限裁剪。因此这里把「一个奖项」建模成一条记录（awards 数组），
// 而不是「一个档位 + 次数」——后者会让单条申请的分值（6×2=12）超过指标上限而被拒。
// 界面标识用 `键#名次`（数组形态的档位），与服务端 tiered_key + tiered_rank 对应。
const tierApprovedKeys = ref({})   // metric_id -> Set(档位标识)，来自已通过的申请
const tierPendingKeys = ref({})    // metric_id -> Set(档位标识)，来自审核中的申请

const tierKeyOfExtra = tierOptionKeyOfExtra
function tierAwards(m) { return formState.value[m.id]?.awards || [] }
function tierAwardCount(m) { return tierAwards(m).length }
function tierOptionLabel(m, optId) {
  return parseTieredOptions(m).find(o => o.key === optId)?.label || optId
}
function tierValueOf(m, optId) {
  return parseFloat(parseTieredOptions(m).find(o => o.key === optId)?.score) || 0
}
/** 某个档位已加了几条（同一档位可以有多个奖项）。 */
function tierAwardsOfTier(m, optId) { return tierAwards(m).filter(a => a.optId === optId).length }
function isTierApproved(m, optId) { return Boolean(tierApprovedKeys.value[m.id]?.has(optId)) }
function isTierPending(m, optId) { return Boolean(tierPendingKeys.value[m.id]?.has(optId)) }
function tierApprovedCount(m) { return tierApprovedKeys.value[m.id]?.size || 0 }
function tierPendingCount(m) { return tierPendingKeys.value[m.id]?.size || 0 }
function tierIsApprovedOnly(m) { return approvedMetricIds.value.has(m.id) }

/** 已选合计：展示用，按该指标上限封顶（多出的部分不计分）。 */
function tierTotalScore(m) {
  const cap = Number(m.max_score)
  const raw = tierAwards(m).reduce((s, a) => s + tierValueOf(m, a.optId), 0)
  return (Number.isFinite(cap) && cap > 0 ? Math.min(raw, cap) : raw).toFixed(2)
}
/** 未封顶的合计，用于提示「超出部分不计分」。 */
function tierRawTotal(m) {
  return tierAwards(m).reduce((s, a) => s + tierValueOf(m, a.optId), 0)
}
function tierExceedsCap(m) {
  const cap = Number(m.max_score)
  return Number.isFinite(cap) && cap > 0 && tierRawTotal(m) > cap
}
function tierRemain(m) {
  const cap = Number(m.max_score)
  if (!Number.isFinite(cap) || cap <= 0) return Infinity
  return Math.max(0, cap - Math.min(tierRawTotal(m), cap))
}

function addTierAward(m, optId) {
  const s = formState.value[m.id]
  if (!s) return
  if (!s.awards) s.awards = []
  // 此前这里是「该指标已有通过记录就直接 return」—— 学科竞赛这类指标本就允许一学期
  // 报多个奖项，一个通过之后就再也加不了第二个了。改为按**已提交条目数**判断。
  // 条数不再设上限：计分办法只规定分值上限，累计超过上限的部分审核时不会计分。
  const submitted = s.awards.filter(a => a.appId).length
  // 单选指标（如「班级学生干部」）：档位之间互斥，换一个职务就替换原来的。
  // 已提交的那条保留显示，且此时不能再加（服务端会拒，提前拦下并给出提示）。
  if (m.is_single_choice) {
    if (submitted > 0) {
      ElMessage.warning('该项目每学期只能申报一项，如需更改请先撤回原申报')
      return
    }
    s.awards = s.awards.filter(a => a.appId)
  }
  // 分值上限**不拦**：上限只决定计不计分，不决定能不能报。学生可能先报校级 5 分、
  // 后又拿到国家级 10 分，拦下来反而让他们少拿分 —— 只提醒，由审批期按上限裁剪。
  const opt = parseTieredOptions(m).find(o => o.key === optId)
  const cap = Number(m.max_score)
  // 把**已占用**（已批准 + 审核中）一并算进去，只看本次填的会漏报。
  const rawAfter = usedScoreOf(m) + tierRawTotal(m) + (Number(opt?.score) || 0)
  if (Number.isFinite(cap) && cap > 0 && rawAfter > cap) {
    ElMessage.warning(`再填这一项将超过「${m.name}」的 ${m.max_score} 分上限，超出部分不计分`)
  }
  s.awards.push({ optId, uploadUrls: [], uploading: false, appId: null })
}
function removeTierAward(m, index) {
  const s = formState.value[m.id]
  if (s?.awards) s.awards.splice(index, 1)
}
function removeTierUrl(m, index, urlIndex) {
  const award = tierAwards(m)[index]
  if (award) award.uploadUrls.splice(urlIndex, 1)
}

/** 上传某个奖项的佐证材料（与指标绑定，防止附件错绑或跨指标复用）。 */
async function handleTierUpload(m, index, file) {
  const award = tierAwards(m)[index]
  if (!award) return false
  award.uploading = true
  try {
    const fd = new FormData()
    fd.append('file', file.raw)
    fd.append('metric_id', String(m.id))
    const { data } = await axios.post(`${API}/upload`, fd, {
      headers: { 'Content-Type': 'multipart/form-data', Authorization: `Bearer ${token()}` },
    })
    if (data.success) {
      award.uploadUrls.push(data.url)
      ElMessage.success(`${file.name} 上传成功`)
    }
  } catch (e) {
    ElMessage.error('上传失败：' + (e.response?.data?.message || e.message))
  } finally {
    award.uploading = false
  }
  return false
}

/** 撤回某个已提交的奖项（按记录撤回，而不是按指标整条撤回）。 */
async function revokeTierAward(m, index) {
  const award = tierAwards(m)[index]
  if (!award?.appId) return
  try {
    await axios.delete(`${API}/applications/${award.appId}`, { headers: { Authorization: `Bearer ${token()}` } })
    const optId = award.optId
    removeTierAward(m, index)
    // 索引同步：该档位若已无待审记录，清掉「审核中」标记
    if (!tierAwards(m).some(a => a.optId === optId)) {
      tierPendingKeys.value[m.id]?.delete(optId)
      tierPendingKeys.value = { ...tierPendingKeys.value }
    }
    ElMessage.success('已撤回')
  } catch (e) {
    ElMessage.error('撤回失败：' + (e.response?.data?.message || e.message))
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
    // 服务端据此将文件绑定到当前指标，防止附件错绑或跨指标复用。
    fd.append('metric_id', String(metricId))
    const { data } = await axios.post(`${API}/upload`, fd, {
      headers: { 'Content-Type': 'multipart/form-data', Authorization: `Bearer ${token()}` },
    })
    if (data.success) {
      state.uploadUrls.push(data.url)
      const metric = categories.value.flatMap(l1 => l1.children || []).flatMap(l2 => l2.metrics || []).find(m => m.id === metricId)
      if (metric) missingProofMetrics.value = missingProofMetrics.value.filter(name => name !== metric.name)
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
/**
 * 本次次数是否已把该指标顶到上限 —— **只用于提示，不再用于禁用按钮**。
 *
 * 上限只决定计不计分，不决定能不能报：到顶之后学生仍然可以继续加次数、继续提交，
 * 超出部分在审核时被裁剪。此前这里挂着 :disabled 并让 handlePlusClick 直接 return，
 * 学生的体感是「按不动了」，会以为报不进去而漏报。
 */
function isAtCap(m) {
  if (!m.max_score || !m.score_value) return false
  const count = formState.value[m.id]?.count || 1
  return parseFloat(m.score_value) * count >= parseFloat(m.max_score)
}

/** 多选分组的同一判断（同样只用于提示）。 */
function isGroupAtCap(mid, metrics) {
  const m = metrics.find(x => x.id === mid)
  if (!m || !m.max_score || !m.score_value) return false
  for (const gs of Object.values(groupState.value)) {
    if (gs.counts?.[mid] !== undefined) {
      return parseFloat(m.score_value) * (gs.counts[mid] || 1) >= parseFloat(m.max_score)
    }
  }
  return false
}

/** 固定分指标的上限合计：本学期已占用 + 本次次数（上限提示与提示文案共用）。 */
function fixedCapRaw(m) {
  return usedScoreOf(m) + (parseFloat(m.score_value) || 0) * (formState.value[m.id]?.count || 1)
}

// 多选行的「本次可得」分数 = 单价 × 次数，并按该指标上限封顶（与服务端计分口径一致）。
// 此前界面只显示次数、不显示分数，学生把次数调到 2 也看不出加分变化。
function multiSubtotal(mid, l2) {
  const m = l2.metrics.find(x => x.id === mid)
  if (!m) return '0.00'
  const unit = parseFloat(m.score_value) || 0
  const count = groupState.value[l2.id]?.counts?.[mid] || 1
  const cap = Number(m.max_score)
  const raw = unit * count
  const value = Number.isFinite(cap) && cap > 0 ? Math.min(raw, cap) : raw
  return value.toFixed(2)
}

/** 多选分组已选各项的合计，用于在折叠状态下也能看到总分变化。 */
function multiGroupTotal(l2) {
  const gs = groupState.value[l2.id]
  if (!gs?.selectedIds?.length) return ''
  let sum = 0
  for (const mid of gs.selectedIds) sum += parseFloat(multiSubtotal(mid, l2)) || 0
  return ` · 合计 +${sum.toFixed(2)} 分`
}

/** 固定分指标按次数累加后的本次得分：扣分项为负，加分项按上限封顶。 */
function fixedSubtotal(m) {
  const unit = parseFloat(m.score_value) || 0
  const count = formState.value[m.id]?.count || 1
  const raw = unit * count
  const cap = Number(m.max_score)
  const value = !m.is_deduction && Number.isFinite(cap) && cap > 0 ? Math.min(raw, cap) : raw
  return value.toFixed(2)
}

function handlePlusClick(m) {
  const next = Math.min(20, formState.value[m.id].count + 1)
  const unit = parseFloat(m.score_value) || 0
  const cap = Number(m.max_score)
  const overflowed = !m.is_deduction && Number.isFinite(cap) && cap > 0 && unit * next > cap
  formState.value[m.id].count = next
  if (overflowed) ElMessage.warning(`「${m.name}」超出 ${cap} 分上限的部分不计分，仍可正常提交`)
}

function handleGroupPlusClick(mid, l2id, metricsList) {
  const m = metricsList.find(x => x.id === mid)
  const gs = groupState.value[l2id]
  const cur = gs.counts?.[mid] || 1
  const next = Math.min(20, cur + 1)
  const cap = Number(m?.max_score)
  const unit = parseFloat(m?.score_value) || 0
  if (m && Number.isFinite(cap) && cap > 0 && !m.is_deduction && unit * next > cap) {
    ElMessage.warning(`「${m.name}」超出 ${cap} 分上限的部分不计分，仍可正常提交`)
  }
  gs.counts[mid] = next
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
  // 入口守卫：置位 submitting 到按钮真正禁用之间隔着一个渲染帧，
  // 期间第二次点击会重复提交。服务端已移除内容比对的幂等，这层必须可靠。
  if (submitting.value) return
  const semesterId = SEMESTER_ID.value
  const selected = []
  missingProofMetrics.value = []
  // 「公式型」指标（课程平均分）留空时只是不报这一项，不能阻断其它项 ——
  // 但要明确告诉学生，否则他会在不知情的情况下丢掉专业成绩的 50 分。
  const emptyFormula = []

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
            // 已在审核中的项不再重复提交：页面会把它显示为已选（便于学生看到已报了什么），
            // 但它已经在系统里了，二次提交只会重复占额度。要修改请先「撤回」。
            if (submittedMetricIds.value.has(m.id)) continue
            const s = formState.value[m.id]
            const count = gs.counts?.[mid] || 1
            if (m.requires_proof && s.uploadUrls.length === 0) { missingProofMetrics.value.push(m.name); continue }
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
            const s = formState.value[m.id]
            if (m.requires_proof && s.uploadUrls.length === 0) { missingProofMetrics.value.push(m.name); continue }
            selected.push({ metric_id: m.id, score_claimed: parseFloat(m.score_value), attachment_urls: s.uploadUrls, extra_data: { metric_name: m.name, cadre_group: grp.label } })
          }
        } else {
          // 单选
          if (!gs.selectedId) continue
          if (approvedMetricIds.value.has(gs.selectedId)) continue   // 已审核通过跳过
          const m = l2.metrics.find(x => x.id === gs.selectedId)
          if (!m) continue
          const s = formState.value[m.id]
          if (m.requires_proof && s.uploadUrls.length === 0) { missingProofMetrics.value.push(m.name); continue }
          selected.push({ metric_id: m.id, score_claimed: parseFloat(m.score_value), attachment_urls: s.uploadUrls, extra_data: { metric_name: m.name, score: parseFloat(m.score_value) } })
        }
      } else {
        for (const m of l2.metrics) {
          const s = formState.value[m.id]
          if (m.score_type === 'formula') {
            // 课程平均分是单值指标（一学期一个均分），已标记 is_single_choice，
            // canAddMore 会据此判定；服务端同步强制，两侧口径一致。
            if (!canAddMore(m)) continue
            // 空值必须 continue 而不是 return —— 一个「没填」的可选项不该把整份申报
            // 全部拦下。真实故障：学生只想补报一个竞赛，因为没填「课程平均分」，
            // 点提交后只弹一句「请输入 0–100 之间的有效分数」，什么也交不上去。
            const rawAvg = String(s.avgInput ?? '').trim()
            if (!rawAvg) { emptyFormula.push(m.name); continue }
            const avg = Number(rawAvg)
            if (!Number.isFinite(avg) || avg < 0 || avg > 100) {
              ElMessage.warning(`「${m.name}」请输入 0–100 之间的有效分数`)
              return
            }
            if (m.requires_proof && s.uploadUrls.length === 0) { missingProofMetrics.value.push(m.name); continue }
            selected.push({
              metric_id: m.id,
              score_claimed: parseFloat((avg * 0.5).toFixed(2)),
              attachment_urls: s.uploadUrls,
              extra_data: { course_avg: avg },
            })
          } else if (m.score_type === 'tiered') {
            // 多选：每个已选档位各生成一条申请。逐档判断，不能按整指标跳过 ——
            // 否则「A 档已在审核中」会把新选的 B 档一起挡掉。
            for (const award of tierAwards(m)) {
              // 已提交或已通过的奖项不再重复提交（appId 存在即已在系统中）
              if (award.appId) continue
              const opt = parseTieredOptions(m).find(o => o.key === award.optId)
              if (!opt) continue
              if (m.requires_proof && award.uploadUrls.length === 0) {
                missingProofMetrics.value.push(`${m.name}·${opt.label}`)
                continue
              }
              selected.push({
                metric_id: m.id,
                // 一个奖项一条申请：分值就是该档位的分值（本身不会超过指标上限）。
                // 同一类别多个奖项的累计封顶由审批时按指标上限裁剪（applyCumulativeCaps）。
                score_claimed: Number(parseFloat(opt.score).toFixed(2)),
                attachment_urls: award.uploadUrls,
                // 必须送 configKey（而不是界面用的复合 key）：服务端按 score_config 的键取值，
                // 数组形态还要带 rank（服务端读 tiered_rank / rank，rank 从 1 开始）。
                extra_data: {
                  tiered_key: opt.configKey ?? opt.key,
                  ...(opt.rank ? { tiered_rank: opt.rank } : {}),
                  tiered_label: opt.label,
                  score: parseFloat(opt.score),
                },
              })
            }
          } else {
            if (!s.checked) continue
            // 可累计项只要未达上限就能继续报；一次性与单选才「报过即止」。
            // （此前无论哪种指标，只要已提交或已通过就跳过，导致累计项报了一条
            //   就再也加不了第二条，学生只能撤回重报。）
            if (!canAddMore(m)) continue
            if (m.requires_proof && s.uploadUrls.length === 0) { missingProofMetrics.value.push(m.name); continue }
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

  if (missingProofMetrics.value.length) {
    const names = [...new Set(missingProofMetrics.value)]
    missingProofMetrics.value = names
    ElMessage.warning(`以下指标缺少证明材料：${names.join('、')}`)
    await nextTick()
    missingProofAlert.value?.focus()
    return
  }
  if (!selected.length) {
    ElMessage.warning(emptyFormula.length
      ? `请填写「${emptyFormula.join('、')}」后再提交`
      : '请至少选择一项加分指标')
    return
  }
  // 有其它项要交时，留空的公式项只提醒、不拦截
  if (emptyFormula.length) {
    ElMessage.warning(`未填写「${emptyFormula.join('、')}」，本次不会提交该项（专业成绩按 0 计）`)
  }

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
        // 同 load()：这里是「提交成功后原地刷新」，不清零会把本次刚提交的分数
        // 再累加一遍，可累计项立刻被误判为已达上限。
        usedScoreByMetric.value = {}
        usedCountByMetric.value = {}
        for (const app of appsRes.data.data) {
          if (app.status === 'pending' || app.status === 'approved') {
            map[app.metric_id] = app.id
            if (app.status === 'pending') ids.add(app.metric_id)
            if (app.status === 'approved') approvedIds.add(app.metric_id)
            const used = app.status === 'approved'
              ? (Number(app.score_approved) || 0)
              : (Number(app.score_claimed) || 0)
            usedScoreByMetric.value[app.metric_id] = (usedScoreByMetric.value[app.metric_id] || 0) + used
            usedCountByMetric.value[app.metric_id] = (usedCountByMetric.value[app.metric_id] || 0) + 1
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
      <div
        v-if="missingProofMetrics.length"
        ref="missingProofAlert"
        class="missing-proof-alert"
        role="alert"
        aria-live="assertive"
        tabindex="-1"
        aria-labelledby="missing-proof-title"
      >
        <strong id="missing-proof-title">提交前还需补充证明材料</strong>
        <span>{{ missingProofMetrics.join('、') }}</span>
      </div>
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
                  <div v-if="groupState[l2.id]?.cadreSelected?.[grp.key]" class="tiered-upload cadre-upload">
                    <div class="upload-binding-label">证明材料将绑定到当前职务指标</div>
                    <el-upload :show-file-list="false" :before-upload="() => false" :on-change="(file) => handleUpload(groupState[l2.id].cadreSelected[grp.key], file)" accept="image/*,.pdf,.docx">
                      <button class="upload-btn-prominent" :disabled="formState[groupState[l2.id].cadreSelected[grp.key]]?.uploading">
                        {{ formState[groupState[l2.id].cadreSelected[grp.key]]?.uploading ? '上传中…' : '📎 上传证明材料' }}
                      </button>
                    </el-upload>
                    <div class="uploaded-list">
                      <span v-for="(url, i) in formState[groupState[l2.id].cadreSelected[grp.key]]?.uploadUrls || []" :key="i" class="uploaded-item">
                        附件{{ i + 1 }}<span class="remove-url" @click="removeUrl(groupState[l2.id].cadreSelected[grp.key], i)">×</span>
                      </span>
                    </div>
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
                <span v-if="isMultiSelect(l2)">已选 {{ groupState[l2.id].selectedIds.length }} 项{{ multiGroupTotal(l2) }}</span>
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
                      <!-- 到上限也不禁用：上限只决定计不计分，不决定能不能报 -->
                      <button class="cnt-btn" @click.stop="handleGroupPlusClick(mid, l2.id, l2.metrics)">+</button>
                      <!-- 本次可得分数随手数变化（此前只显示次数、不显示分数，学生看不出加分变化） -->
                      <span class="multi-subtotal">
                        本次可得 +{{ multiSubtotal(mid, l2) }} 分
                        <span v-if="Number(l2.metrics.find(m=>m.id===mid)?.max_score) > 0" class="multi-cap-hint">
                          （上限 {{ Number(l2.metrics.find(m=>m.id===mid)?.max_score).toFixed(2) }} 分）
                        </span>
                      </span>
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
                :class="{ expanded: formState[m.id]?.expanded, selected: tierAwardCount(m) > 0 }"
                @click="toggleExpand(m)"
              >
                <div class="metric-expand-icon">{{ formState[m.id]?.expanded ? '▾' : '▸' }}</div>
                <div class="metric-info">
                  <span class="metric-name">{{ m.name }}<span v-if="m.max_score" class="name-cap">（上限 {{ m.max_score }} 分）</span></span>
                  <div class="metric-tags">
                    <span v-if="m.is_deduction" class="tag deduct">扣分</span>
                    <span class="tag tiered-tag">分级</span>
                    <span v-if="m.is_single_choice" class="tag single-tag">单选</span>
                    <span v-else class="tag multi-tag">可多奖项</span>
                    <span v-if="usedSummary(m)" class="tag used">{{ usedSummary(m) }}</span>
                  </div>
                </div>
                <!-- 本次已报合计／剩余额度；已通过、审核中按奖项数提示 -->
                <div class="metric-selected-label" v-if="tierAwardCount(m) || tierApprovedCount(m) || tierPendingCount(m)">
                  <span v-if="tierAwardCount(m)">
                    本次已报 {{ tierAwardCount(m) }} 项
                    <span class="selected-score">+{{ tierTotalScore(m) }}</span>
                  </span>
                  <span v-if="tierApprovedCount(m)" class="approved-tag">已通过 {{ tierApprovedCount(m) }} 档</span>
                  <span v-else-if="tierPendingCount(m)" class="submitted-tag">审核中 {{ tierPendingCount(m) }} 档</span>
                  <span v-if="tierAwardCount(m) && tierExceedsCap(m)" class="cap-hint warn">
                    合计 {{ tierRawTotal(m).toFixed(2) }} 分，已超上限 {{ m.max_score }} 分，超出部分不计分
                  </span>
                  <span v-else-if="tierAwardCount(m) && Number(m.max_score) > 0" class="cap-hint">
                    还可加 {{ tierRemain(m).toFixed(2) }} 分
                  </span>
                </div>
                <div class="metric-score" v-else style="color:var(--text-faint);font-size:12px">
                  {{ m.is_single_choice ? '点击选择一个档位' : '点击选择（可多个奖项）' }}
                </div>
              </div>

              <!-- 展开面板：档位可多选；每个奖项各一条记录、各传一份佐证 -->
              <div v-if="formState[m.id]?.expanded" class="tiered-panel">
                <div
                  v-for="opt in parseTieredOptions(m)"
                  :key="opt.key"
                  class="tiered-option"
                  :class="{ on: tierAwardsOfTier(m, opt.key) > 0, approved: isTierApproved(m, opt.key), submitted: isTierPending(m, opt.key) }"
                  @click.stop="addTierAward(m, opt.key)"
                >
                  <div class="check-box small" :class="{ on: tierAwardsOfTier(m, opt.key) > 0 || isTierApproved(m, opt.key) }">
                    <svg v-if="tierAwardsOfTier(m, opt.key) > 0 || isTierApproved(m, opt.key)" viewBox="0 0 12 12" width="9" height="9">
                      <polyline points="1.5,6 4.5,9 10.5,3" stroke="#FAFAF8" stroke-width="1.8" fill="none" stroke-linecap="round"/>
                    </svg>
                  </div>
                  <span class="opt-label">{{ opt.label }}</span>
                  <span class="opt-score" :class="{ deduct: m.is_deduction }">
                    {{ m.is_deduction ? '' : '+' }}{{ opt.score }}
                  </span>
                  <span v-if="tierAwardsOfTier(m, opt.key) > 1" class="tier-added">已加 {{ tierAwardsOfTier(m, opt.key) }} 项</span>
                  <span class="add-hint">{{ m.is_single_choice ? '选择此项' : '＋ 添加奖项' }}</span>
                  <span class="approved-tag" v-if="isTierApproved(m, opt.key)">已通过</span>
                  <span class="submitted-tag" v-else-if="isTierPending(m, opt.key)">审核中</span>
                </div>

                <!-- 已添加的奖项：一项一条，各自一份佐证；已提交的只显示状态与撤回 -->
                <div v-for="(award, idx) in tierAwards(m)" :key="idx" class="tiered-upload multi-upload">
                  <div class="multi-upload-header">
                    <div class="multi-upload-label">{{ tierOptionLabel(m, award.optId) }}</div>
                    <div class="multi-count">
                      <span class="multi-subtotal">+{{ tierValueOf(m, award.optId).toFixed(2) }} 分</span>
                      <span v-if="award.appId" class="submitted-tag">审核中</span>
                      <button v-if="award.appId" class="revoke-btn" @click.stop="revokeTierAward(m, idx)">撤回</button>
                      <button v-else class="remove-award-btn" @click.stop="removeTierAward(m, idx)">✕ 删除该项</button>
                    </div>
                  </div>
                  <el-upload
                    v-if="!award.appId && m.requires_proof"
                    :show-file-list="false"
                    :before-upload="() => false"
                    :on-change="(file) => handleTierUpload(m, idx, file)"
                    accept="image/*,.pdf"
                  >
                    <button class="upload-btn-prominent" :disabled="award.uploading">
                      {{ award.uploading ? '上传中…' : '📎 上传该奖项佐证' }}
                    </button>
                  </el-upload>
                  <div v-if="!award.appId && !m.requires_proof" class="no-proof-hint">该项目无需上传佐证</div>
                  <div class="uploaded-list">
                    <span v-for="(url, i) in award.uploadUrls" :key="i" class="uploaded-item">
                      附件{{ i + 1 }}<span v-if="!award.appId" class="remove-url" @click="removeTierUrl(m, idx, i)">×</span>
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
                  @click="canAddMore(m) && (formState[m.id].checked = !formState[m.id].checked)"
                >
                  <div class="check-box" :class="{ on: formState[m.id]?.checked || approvedMetricIds.has(m.id) }">
                    <svg v-if="formState[m.id]?.checked || approvedMetricIds.has(m.id)" viewBox="0 0 12 12" width="10" height="10">
                      <polyline points="1.5,6 4.5,9 10.5,3" stroke="#FAFAF8" stroke-width="1.8" fill="none" stroke-linecap="round"/>
                    </svg>
                  </div>
                </div>

                <div class="metric-info" @click="canAddMore(m) && (formState[m.id].checked = !formState[m.id].checked)">
                  <span class="metric-name">{{ m.name }}</span>
                  <div class="metric-tags">
                    <span v-if="m.is_deduction" class="tag deduct">扣分</span>
                    <span v-if="m.max_score" class="tag cap">上限 {{ m.max_score }} 分</span>
                    <span v-if="m.is_one_time" class="tag once">仅一次</span>
                    <!-- 只给单价，学生记不清自己交没交过 -->
                    <span v-if="usedSummary(m)" class="tag used">{{ usedSummary(m) }}</span>
                  </div>
                </div>

                <div class="metric-score" :class="{ deduct: m.is_deduction }">
                  {{ m.is_deduction ? '' : '+' }}{{ m.score_value }}
                  <!-- 可累加的项（如「参加社团」2 分/次、上限 4 分）此前只显示单价，
                       次数调到 2 也看不出加分变化；这里把倍数与合计一起显示 -->
                  <span v-if="!m.is_one_time && (formState[m.id]?.count || 1) > 1" class="score-subtotal">
                    × {{ formState[m.id].count }} 项 = {{ fixedSubtotal(m) }} 分
                  </span>
                </div>
                <!-- 上限提示：合计按「本学期已占用 + 本次次数」算。
                     到顶只提示「超出部分不计分」，不禁用、不拦截提交。 -->
                <span
                  v-if="formState[m.id]?.checked && m.max_score && !m.is_deduction"
                  class="cap-hint"
                  :class="{ warn: isCapWarning(m, fixedCapRaw(m)) }"
                >{{ capHint(m, fixedCapRaw(m)) }}</span>
                <span class="approved-tag" v-if="approvedMetricIds.has(m.id)">已通过</span>
                <span class="submitted-tag" v-else-if="submittedMetricIds.has(m.id)">审核中</span>
                <button class="revoke-btn" v-if="submittedMetricIds.has(m.id)" @click.stop="revokeApp(m.id)">撤回</button>

                <div class="metric-count" v-if="needsCountInput(m) && formState[m.id]?.checked">
                  <button class="cnt-btn" @click="formState[m.id].count = Math.max(1, formState[m.id].count - 1)">−</button>
                  <span class="cnt-val">{{ formState[m.id].count }}</span>
                  <!-- 到上限也不禁用：上限只决定计不计分，不决定能不能报 -->
                  <button class="cnt-btn" @click="handlePlusClick(m)">+</button>
                </div>
                <div class="metric-count" v-else></div>

                <div class="metric-upload" v-if="formState[m.id]?.checked && m.requires_proof">
                  <span class="upload-binding-label">绑定：{{ m.name }}</span>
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
.upload-binding-label { width: 100%; font-size: 11px; color: var(--text-muted); }
.missing-proof-alert { margin: 0 0 16px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; border: 1px solid rgba(200,57,43,.35); background: rgba(200,57,43,.06); color: var(--accent); font-size: 12px; }
.missing-proof-alert span { color: var(--text-sub); line-height: 1.6; }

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
.multi-count { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
/* 可累加项的倍数与合计 */
.score-subtotal { margin-left: 6px; font-size: 12px; font-weight: 400; color: var(--text-muted); }
/* 分级指标：多选说明与剩余额度 */
.count-label { font-size: 11px; color: var(--text-muted); margin-right: 8px; }
/* 单选指标标签与「无需佐证」提示 */
.tag.single-tag { color: var(--green); background: rgba(46,125,82,0.08); }
.no-proof-hint { font-size: 12px; color: var(--text-muted); padding: 4px 0; }

/* 分级指标：可多奖项的添加提示与计数 */
.add-hint { font-size: 12px; color: var(--accent); opacity: 0.75; margin-left: 8px; flex: none; }
.tiered-option:hover .add-hint { opacity: 1; }
.tier-added { font-size: 11px; color: var(--green); margin-left: 8px; flex: none; }
/* 删除奖项：这是不可逆的破坏性操作，必须显眼（此前用灰细边框，几乎看不见） */
.remove-award-btn {
  padding: 5px 12px;
  background: transparent;
  border: 1.5px solid var(--accent);
  border-radius: 6px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.remove-award-btn:hover { background: var(--accent); color: #fff; }
.tag.used { background: rgba(26,110,168,0.10); color: #1A6EA8; }
.cap-hint.warn { color: var(--accent); font-weight: 600; }
.cap-hint { font-size: 12px; font-weight: 400; color: var(--text-muted); margin-left: 4px; }
.multi-tag { background: rgba(200,57,43,0.08); color: var(--accent); }
/* 分级选项的多选样式：让标签占满剩余宽度，右端的分数与状态标签对齐 */
.tiered-option .opt-label { flex: 1; }
.tiered-option .approved-tag, .tiered-option .submitted-tag { margin-left: 8px; flex: none; }
/* 多选行的「本次可得」分数：随手数变化，让学生立刻看到加分结果 */
.multi-subtotal { margin-left: 10px; font-size: 13px; font-weight: 700; color: var(--green); }
.multi-cap-hint { font-size: 11px; font-weight: 400; color: var(--text-muted); }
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
