<script setup>
import { watch, ref, computed, onMounted, onUnmounted } from 'vue'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'
// 档位解析与桌面端共用：两端各留一份实现必然会漂移（本次事故的根因）
import { parseTieredOptions, tierOptionKeyOfExtra, needsCountInput } from '../../utils/tierOptions'
// 上限／下限提示与桌面端共用同一份实现
import { capHint, isCapWarning, cappedTotal, exceedsCap, isReportOnce } from '../../utils/scoreLimits'
import {
  CADRE_GROUPS,
  isCadreCat,
  findMetricInTree,
  useDeadlineCountdown,
  useMetricUsage,
} from '../../composables/useSubmissionHelpers'
import { readStoredUser } from '../../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()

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
// 每个指标「已占用」的分值 = 已批准 + 审核中申报的分值。
// 用于判断可累计项还能不能再报 —— 这是与计分办法一致的模型：
// 「上限达到 X 分不再累加」说的是累计分值，而不是「报过一条就锁死」。
const usedScoreByMetric = ref({})
// 同一指标已经报过几条（已批准 + 审核中）。只显示「+1 分/次」是不够的 ——
// 学生记不清自己交没交过，界面上必须能直接看到「本学期已报 3 条 · 已得 6 分」。
const usedCountByMetric = ref({})
const SEMESTER_ID = ref(null)

const { submitDeadline, deadlinePassed, countdownText, startDeadlineTimer } = useDeadlineCountdown({ prefix: '距截止 ' })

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
        // 必须用 canAddMore 而不是「已提交/已通过就跳过」：可累计项通过之后
        // 仍能继续新增，若在这里按已通过跳过，待提交数恒为 0，提交按钮会一直禁用
        // （真实反馈：学生能勾选、能传附件，但按不动「提交申报」）。
        if (!canAddMore(m)) continue
        if (m.score_type === 'formula') {
          if (fs.avgInput && parseFloat(fs.avgInput) > 0) n++
        } else if (m.score_type === 'tiered') {
          n += (fs.awards || []).filter(a => !a.appId).length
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
        startDeadlineTimer(semData.data.submit_deadline)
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
          // awards：分级指标的多个奖项，每个奖项独立一份佐证（计分办法允许同一档位
          // 拿到多个同级别奖项，例如两个省级一等奖）
          formState.value[m.id] = {
            checked: false, count: 1, avgInput: '', uploadUrls: [], uploading: false,
            expanded: false, awards: [],
          }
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
        // 累加前必须清零：load() 会在提交后、撤回后重新执行，保留旧值会让
        // 同一批申报被重复计入，已占用分值翻倍，可累计项明明没到上限却被判「已达上限」。
        usedScoreByMetric.value = {}
        usedCountByMetric.value = {}
        for (const app of appsData.data) {
          if (app.status === 'pending' || app.status === 'approved') {
            map[app.metric_id] = app.id
            if (app.status === 'pending') ids.add(app.metric_id)
            if (app.status === 'approved') approvedIds.add(app.metric_id)
            // 累计已用额度：已批准用批准分，审核中用申报分
            const used = app.status === 'approved'
              ? (Number(app.score_approved) || 0)
              : (Number(app.score_claimed) || 0)
            usedScoreByMetric.value[app.metric_id] =
              (usedScoreByMetric.value[app.metric_id] || 0) + used
            usedCountByMetric.value[app.metric_id] =
              (usedCountByMetric.value[app.metric_id] || 0) + 1
            // 恢复 formState
            if (formState.value[app.metric_id]) {
              // 恢复 formula 类型的 avgInput
              if (app.extra_data?.course_avg != null) {
                formState.value[app.metric_id].avgInput = String(app.extra_data.course_avg)
              }
              // 恢复分级指标：把已提交的档位还原成一个「已提交」奖项条目，
              // 这样学生能看到报过什么，且不会重复提交（appId 非空即跳过）。
              const tierKey = tierOptionKeyOfExtra(app.extra_data)
              if (tierKey) {
                const fs = formState.value[app.metric_id]
                if (!fs.awards) fs.awards = []
                let urls = []
                try {
                  urls = typeof app.attachment_urls === 'string'
                    ? JSON.parse(app.attachment_urls) : (app.attachment_urls || [])
                } catch { urls = [] }
                fs.awards.push({
                  uid: `submitted-${app.id}`, optKey: tierKey,
                  uploadUrls: Array.isArray(urls) ? urls : [],
                  uploading: false, appId: app.id,
                })
              }
              // 刻意不把已提交的附件回填进表单：可累计项允许继续新增，
              // 回填会让新增的第二条带着上一条的佐证一起提交。
              // 已报内容在「我的申报」里查看。
            }
          }
        }
        submittedApps.value = map
        submittedMetricIds.value = ids
        approvedMetricIds.value = approvedIds
      }

      // 恢复草稿（在已提交状态就绪之后，才能正确跳过那些已提交的项）
      try {
        const { data: draftRes } = await axios.get(
          `${API}/drafts/${user.id}/${SEMESTER_ID.value}`,
          { headers }
        )
        if (draftRes?.success && draftRes.data?.draft_data) {
          restoreDraft(draftRes.data.draft_data)
        }
      } catch { /* 没有草稿或读取失败都不影响填报 */ }
    }
    draftReady = true
  } catch (e) {
    ElMessage.error('加载失败')
  }
  loading.value = false
}

// ── 分级指标辅助（与桌面端语义一致） ──────────────────────────────────
function tierOptions(m) { return parseTieredOptions(m) }
function tierAwards(m) { return formState.value[m.id]?.awards || [] }
function tierTotal(m) {
  return tierAwards(m).reduce((sum, award) => {
    const opt = tierOptions(m).find(o => o.key === award.optKey)
    return sum + (opt ? Number(opt.score) || 0 : 0)
  }, 0)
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

function tierCountOf(m, optKey) { return tierAwards(m).filter(a => a.optKey === optKey).length }
/** 固定分指标：本学期已占用 + 本次数量的分值合计（上限提示用）。 */
function countTotalOf(m) {
  const fs = formState.value[m.id]
  const unit = parseFloat(m?.score_value) || 0
  return usedScoreOf(m) + unit * (fs?.count || 1)
}

/** 档位标识 → 展示名（撤回提示、奖项行都要用）。 */
function tierOptionLabel(m, optKey) {
  const opt = tierOptions(m).find(o => o.key === optKey)
  return opt ? opt.label : (optKey || '该奖项')
}
function awardsOfTier(m, optKey) { return tierAwards(m).filter(a => a.optKey === optKey) }
function toggleTierExpand(m) {
  // 这里的「已提交/已通过就禁止展开」是错的：学科竞赛这类指标本就允许一学期报多个
  // 奖项，报了一个之后就再也展不开、加不了第二个。防重复提交由**每条奖项**的 appId
  // 负责（提交时逐条跳过），不该在指标层面把整个面板锁死。
  const fs = formState.value[m.id]
  if (fs) fs.expanded = !fs.expanded
}
function addTierAward(m, optKey) {
  const fs = formState.value[m.id]
  if (!fs) return
  if (!fs.awards) fs.awards = []
  const submitted = fs.awards.filter(a => a.appId).length
  // 单选指标（如「班级学生干部」）：档位互斥，换一个职务就替换原来的。
  // 但已提交的那条必须保留显示（否则学生会以为记录丢了），且此时不能再加 ——
  // 服务端会以「每学期只能申报一项」拒绝，提前拦下来给出可操作的提示。
  if (m.is_single_choice) {
    if (submitted > 0) {
      ElMessage.warning('该项目每学期只能申报一项，如需更改请先撤回原申报')
      return
    }
    fs.awards = fs.awards.filter(a => a.appId)
  }
  // 条数不限，分值上限也**不拦**：上限只决定计不计分，不决定能不能报。
  // 学生可能先报校级 5 分、后又拿到国家级 10 分，拦下来等于让他少拿分。
  // 越界只提示，由审核期按上限裁剪到 0 分为止。
  // 判断要把**已占用**（已批准 + 审核中）算进去，只看本次填的会漏报。
  const opt = tierOptions(m).find(o => o.key === optKey)
  if (opt && exceedsCap(m, usedScoreOf(m) + tierTotal(m) + Number(opt.score))) {
    ElMessage.warning(`「${m.name}」已超出 ${m.max_score} 分上限，超出部分不计分，仍可正常提交`)
  }
  fs.awards.push({ uid: `a-${Date.now()}-${fs.awards.length}`, optKey, uploadUrls: [], uploading: false, appId: null })
}
function removeTierAward(m, award) {
  const fs = formState.value[m.id]
  if (!fs || !fs.awards) return
  fs.awards = fs.awards.filter(a => a.uid !== award.uid)
}
async function onTierFile(m, award, event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  award.uploading = true
  try {
    const fd = new FormData()
    fd.append('file', file)
    fd.append('metric_id', String(m.id))
    const headers = { Authorization: `Bearer ${token()}` }
    const { data } = await axios.post(`${API}/upload`, fd, { headers })
    if (data.success) award.uploadUrls.push(data.url)
    else ElMessage.error(data.message || '上传失败')
  } catch (e) {
    ElMessage.error('上传失败：' + (e.response?.data?.message || e.message))
  } finally {
    award.uploading = false
  }
}

// 次数「+」：到上限也**不禁用**，只提示超出部分不计分。
// 拦下来会让学生以为「报不进去了」而漏报 —— 上限只决定计不计分，不决定能不能报。
function bumpCount(m) {
  const fs = formState.value[m.id]
  if (!fs) return
  const next = Math.min(20, fs.count + 1)
  const unit = parseFloat(m.score_value) || 0
  const overflowed = !m.is_deduction && exceedsCap(m, unit * next)
  fs.count = next
  // 只在真的越界时提示一次，每次点「+」都弹会变成噪音（行内本来就有常驻提示）
  if (overflowed) ElMessage.warning(`「${m.name}」超出 ${m.max_score} 分上限的部分不计分，仍可正常提交`)
}

/** 学生干部各子分组已选分值合计（用于 10 分上限提示）。 */
function cadreSelectedTotal(l2) {
  const cs = cadreState.value[l2.id]
  if (!cs) return 0
  return CADRE_GROUPS.reduce((sum, grp) => {
    const selId = cs.selected[grp.key]
    const m = selId ? l2.metrics.find(x => x.id === selId) : null
    return sum + (m ? parseFloat(m.score_value || 0) : 0)
  }, 0)
}

// ── 撤回 ────────────────────────────────────────────────────────────────
// 移动端此前**完全没有撤回入口**：提交后该项显示「审核中」并被锁住，而界面又会提示
// 「如需更改请先撤回原申报」—— 学生找不到撤回按钮，就此卡死（真实反馈：张靖彤
// 报了 2 次青年志愿服务后想再加，怎么都加不上）。桌面端一直有撤回，移动端漏了。
const revoking = ref(null)

async function revokeApp(metricId) {
  const appId = submittedApps.value?.[metricId]
  if (!appId) { ElMessage.warning('未找到待撤回的申报，请刷新后重试'); return }
  try {
    await ElMessageBox.confirm(
      '撤回后该申报将从审核队列中移除，需要重新填报。确认撤回？',
      '撤回申报',
      { confirmButtonText: '确认撤回', cancelButtonText: '取消', type: 'warning' },
    )
  } catch { return }
  revoking.value = metricId
  try {
    await axios.delete(`${API}/applications/${appId}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    ElMessage.success('已撤回，可以重新填报')
    await load()
  } catch (e) {
    ElMessage.error('撤回失败：' + (e.response?.data?.message || e.message))
  } finally {
    revoking.value = null
  }
}

/** 分级指标：撤回某一条已提交的奖项（该指标允许报多个，逐条撤回）。 */
async function revokeTierAward(m, award) {
  if (!award?.appId) return
  try {
    await ElMessageBox.confirm(
      `撤回「${tierOptionLabel(m, award.optKey)}」这条申报？撤回后需要重新填报。`,
      '撤回奖项',
      { confirmButtonText: '确认撤回', cancelButtonText: '取消', type: 'warning' },
    )
  } catch { return }
  try {
    await axios.delete(`${API}/applications/${award.appId}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    ElMessage.success('已撤回')
    await load()
  } catch (e) {
    ElMessage.error('撤回失败：' + (e.response?.data?.message || e.message))
  }
}

async function submitAll() {
  // 入口守卫：服务端已不再做内容比对的幂等（它分不清「连点」与「两个内容相同的
  // 真实奖项」，曾导致学生少报一个奖项），防连点因此完全依赖客户端。
  // 仅靠 submitting 标志控制按钮禁用是不够的 —— Vue 的 DOM 更新是异步的，
  // 在置位到按钮真正变灰之间有一个渲染帧的窗口，期间第二次点击仍会进来。
  if (submitting.value) return
  if (deadlinePassed.value) { ElMessage.warning('填报已截止'); return }
  const toSubmit = []
  // 必交佐证却没有上传的指标名：收集起来一次性提示，避免学生提交后才被服务端逐个拒
  const missingProof = []
  // 留空的公式型指标（课程平均分）：只提醒、不拦提交，否则学生会以为整个填报坏了
  const emptyFormula = []
  for (const l1 of categories.value) {
    for (const l2 of l1.children) {
      if (isCadreCat(l2)) {
        const cs = cadreState.value[l2.id]
        if (!cs) continue
        for (const grp of CADRE_GROUPS) {
          const selId = cs.selected[grp.key]
          if (!selId) continue
          if (submittedMetricIds.value.has(selId) || approvedMetricIds.value.has(selId)) continue
          const m = l2.metrics.find(x => x.id === selId)
          if (!m) continue
          const fs = formState.value[m.id]
          // 必交佐证在该分支同样要校验：此前干部指标没有上传入口，也没有校验，
          // 只能撞到服务端的 400。
          if (m.requires_proof && !(fs?.uploadUrls?.length)) {
            missingProof.push(m.name)
            continue
          }
          // 不再在前端做 10 分累计裁剪：score_claimed 必须等于服务端按指标反算的值，
          // 裁剪会让两者不等并触发「申报分值与指标规则不一致」。累计封顶由审核期
          // applyCumulativeCaps 负责。
          toSubmit.push({
            metric_id: m.id,
            semester_id: SEMESTER_ID.value,
            score_claimed: parseFloat(m.score_value || 0),
            attachment_urls: fs?.uploadUrls || [],
            extra_data: { metric_name: m.name, cadre_group: grp.label },
          })
        }
        continue
      }
      for (const m of l2.metrics) {
        const fs = formState.value[m.id]
        if (!fs) continue
        // 注意：这里**不能**按整个指标跳过。分级指标允许一学期报多个奖项
        // （例如两个省级一等奖），按指标跳过会让第二个奖项永远提交不了 ——
        // 已提交/已通过的每一条由它自己的 appId 排除。
        // 真实反馈：张靖彤的学科竞赛（个人）第一条审核通过后，第二条能展开、
        // 能加、能传附件，点提交却提示「没有新填写的指标」—— 就是被下面那句
        // 「已通过就 continue」整指标挡掉的。
        if (m.score_type === 'formula') {
          // 课程平均分是单值指标（一学期一个均分），已标记 is_single_choice，
          // canAddMore 据此判定；服务端同步强制。
          if (!canAddMore(m)) continue
          const rawAvg = String(fs.avgInput ?? '').trim()
          // 留空只是不报这一项，绝不 return —— 与桌面端同一口径（桌面端原先是
          // return，一个没填的可选项把整份申报全拦下了）
          if (!rawAvg) { emptyFormula.push(m.name); continue }
          const avg = Number(rawAvg)
          if (!Number.isFinite(avg) || avg < 0 || avg > 100) {
            ElMessage.warning(`「${m.name}」请输入 0–100 之间的有效分数`)
            return
          }
          if (m.requires_proof && !(fs.uploadUrls?.length)) { missingProof.push(m.name); continue }
          // 键名与回填、与桌面端统一为 course_avg（服务端三个键都认，但自己读不回自己）
          toSubmit.push({
            metric_id: m.id, semester_id: SEMESTER_ID.value,
            score_claimed: parseFloat((avg * 0.5).toFixed(2)),
            attachment_urls: fs.uploadUrls || [],
            extra_data: { course_avg: avg },
          })
        } else if (m.score_type === 'tiered') {
          // 已达上限才整指标跳过：整个指标一点额度都不剩时，再报也不会计分。
          // 未达上限时逐条判断，已提交的各自跳过即可。
          if (!canAddMore(m)) continue
          for (const award of fs.awards || []) {
            if (award.appId) continue
            const opt = tierOptions(m).find(o => o.key === award.optKey)
            if (!opt) continue
            if (m.requires_proof && (!award.uploadUrls || award.uploadUrls.length === 0)) {
              missingProof.push(m.name)
              continue
            }
            toSubmit.push({
              metric_id: m.id,
              semester_id: SEMESTER_ID.value,
              // 分值由服务端按 score_config 反算，这里只报档位与佐证
              score_claimed: Number(opt.score),
              attachment_urls: award.uploadUrls || [],
              extra_data: {
                tiered_key: opt.configKey,
                ...(opt.rank ? { tiered_rank: opt.rank } : {}),
                tiered_label: opt.label,
                score: Number(opt.score),
                count: 1,
              },
            })
          }
        } else {
          // 可累计项只要未达上限就能继续报；一次性与单选才按「报过即止」
          if (!canAddMore(m)) continue
          if (!fs.checked) continue
          // 一次性证书类指标没有「几次」的概念，强制按 1 计
          if (m.requires_proof && !(fs.uploadUrls?.length)) { missingProof.push(m.name); continue }
          const count = needsCountInput(m) ? (fs.count || 1) : 1
          const scoreClaimed = m.score_value ? parseFloat((parseFloat(m.score_value) * count).toFixed(2)) : null
          toSubmit.push({ metric_id: m.id, semester_id: SEMESTER_ID.value, score_claimed: scoreClaimed, attachment_urls: fs.uploadUrls || [], extra_data: { count } })
        }
      }
    }
  }
  if (missingProof.length) {
    ElMessage.warning(`以下项目需要上传佐证材料：${[...new Set(missingProof)].join('、')}`)
    return
  }
  if (!toSubmit.length) {
    ElMessage.info(emptyFormula.length ? `请填写「${emptyFormula.join('、')}」后再提交` : '没有新填写的指标')
    return
  }
  if (emptyFormula.length) {
    ElMessage.warning(`未填写「${emptyFormula.join('、')}」，本次不会提交该项（专业成绩按 0 计）`)
  }
  submitting.value = true
  try {
    const headers = { Authorization: `Bearer ${token()}` }
    // 逐条提交并计数：Promise.all 下只要有一条失败就整体 reject 并提示「提交失败」，
    // 而此时其余请求可能已经落库 —— 学生会以为都没提交，实际上已经提交了一部分。
    let ok = 0
    let firstError = ''
    for (const payload of toSubmit) {
      try {
        await axios.post(`${API}/applications`, payload, { headers })
        ok += 1
      } catch (e) {
        if (!firstError) firstError = e.response?.data?.message || e.message
      }
    }
    if (ok && !firstError) ElMessage.success(`成功提交 ${ok} 条申报`)
    else if (ok) ElMessage.warning(`已提交 ${ok} 条，另有 ${toSubmit.length - ok} 条失败：${firstError}`)
    else {
      // 超时（ECONNABORTED / timeout）时请求可能**已经到达服务端并写入成功**，
      // 只是响应慢。这时说「提交失败」是错的，会让用户重复提交；应当引导他去
      // 「我的申报」核对结果。
      // 不要指望服务端兜底：内容比对的幂等已经被移除（它分不清「连点」与「两个
      // 内容相同的真实奖项」，曾让学生少报一个奖项），现在只靠 submitting 标志防连点。
      const isTimeout = e?.code === 'ECONNABORTED' || /timeout/i.test(e?.message || '')
      ElMessage.error(isTimeout
        ? '网络较慢，提交结果未知。请稍后到「我的申报」查看是否已提交成功，不要重复提交'
        : (firstError || '提交失败'))
    }
    await clearDraft()
    draftReady = false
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
    // 必须带上 metric_id：服务端据此把附件绑定到指标，提交时会校验归属。
    // 此前漏传导致附件以 metric_id=NULL 入库，提交时被 403 拒绝 ——
    // 表现为「附件传上去了，但申报交不上去」。
    fd.append('metric_id', String(metricId))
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

// ── 草稿自动保存 ────────────────────────────────────────────────────────
// 移动端此前完全没有草稿：切后台、误触返回、接个电话，填了一半的内容就全没了。
// 桌面端一直有（PUT /api/drafts/:userId/:semesterId），这里补齐同一套。
// 移动场景下丢失概率远高于桌面，这个功能对学生是刚需。
let draftTimer = null
let draftReady = false          // 加载完成前不触发保存，否则会用空状态覆盖已有草稿

function scheduleSaveDraft() {
  if (!draftReady || !SEMESTER_ID.value || !user?.id) return
  clearTimeout(draftTimer)
  draftTimer = setTimeout(async () => {
    try {
      const headers = { Authorization: `Bearer ${token()}` }
      await axios.put(`${API}/drafts/${user.id}/${SEMESTER_ID.value}`, {
        draft_data: { formState: formState.value, cadreState: cadreState.value },
      }, { headers })
    } catch { /* 草稿保存失败不打扰用户 */ }
  }, 1500)
}

watch([formState, cadreState], scheduleSaveDraft, { deep: true })

/** 把服务端草稿合并回本地状态（只覆盖未提交的项，不动已提交/已通过）。 */
function restoreDraft(draft) {
  if (!draft || typeof draft !== 'object') return
  const savedForm = draft.formState || {}
  for (const [metricId, saved] of Object.entries(savedForm)) {
    const cur = formState.value[metricId]
    if (!cur || !saved) continue
    const id = Number(metricId)
    const metric = findMetric(id)
    // 「已提交/已通过就整条跳过」是错的：可累计项与可多奖项的分级项报过一条之后仍然
    // 能继续新增，草稿里那些**尚未提交**的内容必须恢复回来 —— 否则学生填好、传完
    // 附件、一切换页面就全没了。按「还能不能再报」判断，与提交口径一致。
    if (!metric || !canAddMore(metric)) continue
    if (saved.count != null) cur.count = saved.count
    if (saved.avgInput != null) cur.avgInput = saved.avgInput
    if (Array.isArray(saved.uploadUrls) && saved.uploadUrls.length && !cur.uploadUrls.length) {
      cur.uploadUrls = saved.uploadUrls
    }
    if (Array.isArray(saved.awards) && saved.awards.length) {
      // 逐条并入而不是整体覆盖：cur.awards 里已经有服务端带回来的已提交奖项
      // （带 uid = submitted-<id>），覆盖会把它们冲掉，下一次提交就重复落库。
      const known = new Set(cur.awards.map(a => a.uid))
      for (const award of saved.awards) {
        if (!award || award.appId || known.has(award.uid)) continue
        cur.awards.push(award)
        known.add(award.uid)
      }
    }
    if (saved.expanded != null) cur.expanded = saved.expanded
  }
  const savedCadre = draft.cadreState || {}
  for (const [catId, saved] of Object.entries(savedCadre)) {
    const cur = cadreState.value[catId]
    if (!cur || !saved?.selected) continue
    for (const [groupKey, metricId] of Object.entries(saved.selected)) {
      if (metricId == null) continue
      if (submittedMetricIds.value.has(metricId) || approvedMetricIds.value.has(metricId)) continue
      cur.selected[groupKey] = metricId
    }
  }
}

async function clearDraft() {
  if (!SEMESTER_ID.value || !user?.id) return
  try {
    await axios.delete(`${API}/drafts/${user.id}/${SEMESTER_ID.value}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
  } catch { /* 忽略 */ }
}

onMounted(load)
onUnmounted(() => { clearTimeout(draftTimer) })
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
                  <div
                    v-if="cadreSelectedTotal(l2) > 10"
                    class="msub-cap-hint warn"
                  >已选 {{ cadreSelectedTotal(l2).toFixed(1) }} 分，超出学生干部 10 分上限的部分不计分</div>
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
                        <div v-else-if="submittedMetricIds.has(m.id)" class="msub-pending-row">
                        <span class="msub-badge pending">审核中</span>
                        <button class="msub-revoke" :disabled="revoking === m.id" @click.stop="revokeApp(m.id)">撤回</button>
                      </div>
                      </div>
                      <!-- 佐证上传：干部指标此前完全没有上传入口，凡 requires_proof 的
                           干部项在移动端必然被服务端拒绝 -->
                      <div
                        v-if="m.requires_proof && (cadreState[l2.id].selected[grp.key] === m.id || submittedMetricIds.has(m.id)) && !approvedMetricIds.has(m.id)"
                        class="msub-cadre-upload"
                      >
                        <span class="msub-upload-split">
                          <label class="msub-upload-btn">
                            <input type="file" accept="image/*" hidden @change="e => e.target.files[0] && handleUpload(m.id, e.target.files[0])" />
                            {{ formState[m.id]?.uploading ? '上传中…'
                            : (formState[m.id]?.uploadUrls?.length ? `已传 ${formState[m.id].uploadUrls.length} 份佐证` : '上传佐证材料') }}
                          </label>
                          <label class="msub-upload-btn">
                            <input type="file" accept=".pdf,.doc,.docx,application/pdf" hidden @change="e => e.target.files[0] && handleUpload(m.id, e.target.files[0])" />
                            选择文件
                          </label>
                        </span>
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
                    checked: m.score_type === 'tiered'
                      ? tierAwards(m).length > 0
                      : (m.score_type !== 'formula' && formState[m.id]?.checked),
                    submitted: submittedMetricIds.has(m.id),
                    approved: approvedMetricIds.has(m.id)
                  }"
                >
                  <!-- formula 类型：平均分输入 -->
                  <template v-if="m.score_type === 'formula'">
                    <div class="msub-metric-body" style="flex:1">
                      <div class="msub-metric-name">{{ m.name }}</div>
                      <div class="msub-metric-info">输入成绩 → 系统自动 × 50%</div>
                      <div class="msub-avg-row" v-if="canAddMore(m)">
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
                    <div v-else-if="submittedMetricIds.has(m.id)" class="msub-pending-row">
                        <span class="msub-badge pending">审核中</span>
                        <button class="msub-revoke" :disabled="revoking === m.id" @click.stop="revokeApp(m.id)">撤回</button>
                      </div>
                  </template>

                  <!-- 分级指标：展开后按档位填报，每档可报多个奖项 -->
                  <template v-else-if="m.score_type === 'tiered'">
                    <div class="msub-check-row" @click="toggleTierExpand(m)">
                      <div class="msub-metric-check" :class="{ 'tier-open': formState[m.id]?.expanded }">
                        <svg v-if="formState[m.id]?.expanded" width="12" height="12" viewBox="0 0 14 14" fill="none">
                          <path d="M2.5 7h9" stroke="white" stroke-width="2" stroke-linecap="round"/>
                        </svg>
                        <svg v-else width="12" height="12" viewBox="0 0 14 14" fill="none">
                          <path d="M7 2.5v9M2.5 7h9" stroke="white" stroke-width="2" stroke-linecap="round"/>
                        </svg>
                      </div>
                      <div class="msub-metric-body">
                        <div class="msub-metric-name">{{ m.name }}</div>
                        <div class="msub-metric-info">
                          <span v-if="tierTotal(m) > 0" class="score-add">本次 +{{ cappedTotal(m, tierTotal(m)).toFixed(1) }} 分</span>
                          <span v-else>按获奖级别计分</span>
                          <span v-if="m.max_score" class="score-cap"> · 上限 {{ m.max_score }}</span>
                        </div>
                        <div v-if="usedSummary(m)" class="msub-used-hint">{{ usedSummary(m) }}</div>
                        <!-- 提示按「本学期已占用 + 本次填报」合计，只看本次会漏报越界 -->
                        <div
                          v-if="m.max_score && tierTotal(m) > 0"
                          class="msub-cap-hint"
                          :class="{ warn: isCapWarning(m, usedScoreOf(m) + tierTotal(m)) }"
                        >{{ capHint(m, usedScoreOf(m) + tierTotal(m)) }}</div>
                      </div>
                      <div v-if="approvedMetricIds.has(m.id)" class="msub-badge approved">已通过</div>
                      <div v-else-if="submittedMetricIds.has(m.id)" class="msub-pending-row">
                        <span class="msub-badge pending">审核中</span>
                        <button class="msub-revoke" :disabled="revoking === m.id" @click.stop="revokeApp(m.id)">撤回</button>
                      </div>
                    </div>

                    <div v-if="formState[m.id]?.expanded" class="msub-tier-list" @click.stop>
                      <div
                        v-for="opt in tierOptions(m)" :key="opt.key"
                        class="msub-tier-item"
                      >
                        <div class="msub-tier-head">
                          <span class="msub-tier-label">{{ opt.label }}</span>
                          <span class="msub-tier-score" :class="m.is_deduction ? 'score-deduct' : 'score-add'">{{ m.is_deduction ? '' : '+' }}{{ opt.score }} 分</span>
                          <span v-if="tierCountOf(m, opt.key)" class="msub-tier-badge">× {{ tierCountOf(m, opt.key) }}</span>
                          <button class="msub-tier-add" @click="addTierAward(m, opt.key)">＋ 填报</button>
                        </div>
                        <div v-for="award in awardsOfTier(m, opt.key)" :key="award.uid" class="msub-tier-award">
                          <span class="msub-tier-award-label">{{ award.appId ? '已提交' : '本次填报' }}</span>
                          <!-- 原为带 v-if 的单个 label，拆成两个入口时必须保留条件，
                               否则后面的 v-else-if 会失去相邻的 v-if 而编译失败 -->
                          <span
                            v-if="m.requires_proof && !award.appId"
                            class="msub-upload-split"
                          >
                            <label class="msub-upload-btn msub-tier-upload">
                              <input type="file" accept="image/*" hidden @change="onTierFile(m, award, $event)" />
                              {{ award.uploading ? '上传中…' : (award.uploadUrls.length ? `已传 ${award.uploadUrls.length} 份` : '上传佐证') }}
                            </label>
                            <label class="msub-upload-btn msub-tier-upload">
                              <input type="file" accept=".pdf,.doc,.docx,application/pdf" hidden @change="onTierFile(m, award, $event)" />
                              选择文件
                            </label>
                          </span>
                          <span v-else-if="award.uploadUrls?.length" class="msub-tier-files">{{ award.uploadUrls.length }} 份佐证</span>
                          <button v-if="!award.appId" class="msub-tier-del" @click="removeTierAward(m, award)">✕ 删除</button>
                          <button v-else class="msub-tier-del" @click="revokeTierAward(m, award)">撤回</button>
                        </div>
                      </div>
                    </div>
                  </template>

                  <!-- 固定分：勾选；仅可累计项才显示次数 -->
                  <template v-else>
                    <div
                      class="msub-check-row"
                      @click="canAddMore(m) && (formState[m.id].checked = !formState[m.id].checked)"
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
                        <!-- 只给单价，学生记不清自己交没交过；把本学期已报的条数与得分直接摆出来 -->
                        <div v-if="usedSummary(m)" class="msub-used-hint">{{ usedSummary(m) }}</div>
                      </div>
                      <div v-if="approvedMetricIds.has(m.id)" class="msub-badge approved">已通过</div>
                      <div v-else-if="submittedMetricIds.has(m.id)" class="msub-pending-row">
                        <span class="msub-badge pending">审核中</span>
                        <button class="msub-revoke" :disabled="revoking === m.id" @click.stop="revokeApp(m.id)">撤回</button>
                      </div>
                    </div>
                    <!-- 数量 +/- 按钮（已勾选且未提交时显示） -->
                    <div
                      v-if="needsCountInput(m) && formState[m.id]?.checked && canAddMore(m)"
                      class="msub-count-row"
                      @click.stop
                    >
                      <span class="msub-count-label">数量</span>
                      <button class="msub-count-btn" @click="formState[m.id].count = Math.max(1, formState[m.id].count - 1)">−</button>
                      <span class="msub-count-num">{{ formState[m.id].count }}</span>
                      <!-- 到上限也不禁用：上限只决定计不计分，不决定能不能报 -->
                      <button class="msub-count-btn" @click="bumpCount(m)">+</button>
                      <span class="msub-count-total" :class="m.is_deduction ? 'score-deduct' : 'score-add'" v-if="m.score_value">= {{ m.is_deduction ? '' : '+' }}{{ (parseFloat(m.score_value) * formState[m.id].count).toFixed(1) }} 分</span>
                    </div>
                    <!-- 上限提示：此前移动端不显示，学生可以把数量一直加上去而无反馈。
                         合计要算上本学期已占用（已批准 + 审核中），只报本次会漏掉越界。 -->
                    <div
                      v-if="formState[m.id]?.checked && m.score_value && capHint(m, countTotalOf(m))"
                      class="msub-cap-hint"
                      :class="{ warn: isCapWarning(m, countTotalOf(m)) }"
                    >{{ capHint(m, countTotalOf(m)) }}</div>
                  </template>

                  <!-- 上传证明（已勾选且未提交且需要证明材料时显示） -->
                  <div
                    v-if="m.score_type !== 'formula' && m.requires_proof && formState[m.id]?.checked && canAddMore(m)"
                    class="msub-upload-row"
                    @click.stop
                  >
                    <span class="msub-upload-split">
                        <!-- 拆成两个入口：accept 混合多种类型时，Android(如 MIUI) 的
                             选择器会把「图库」并入「文件」，只剩拍照/文件两个选项。
                             图片单独用 accept="image/*" 才会出现相册。 -->
                        <label class="msub-upload-btn">
                          <input type="file" accept="image/*" style="display:none" @change="e => e.target.files[0] && handleUpload(m.id, e.target.files[0])" />
                          拍照 / 相册
                        </label>
                        <label class="msub-upload-btn">
                          <input type="file" accept=".pdf,.doc,.docx,application/pdf" style="display:none" @change="e => e.target.files[0] && handleUpload(m.id, e.target.files[0])" />
                          选择文件
                        </label>
                      </span>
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
.msub-cadre-upload { margin-top: 8px; padding-left: 34px; }
.msub-cadre-upload .msub-upload-btn { font-size: 12px; min-height: 32px; }

/* ── 分级指标档位 ───────────────────────────────────────────────── */
.msub-metric-check.tier-open { background: var(--m-accent); border-color: var(--m-accent); }
.msub-tier-list {
  margin: 0 0 10px 34px;
  border-left: 2px solid var(--m-border);
  padding-left: 10px;
}
.msub-tier-item { padding: 8px 0; border-bottom: 1px dashed var(--m-border); }
.msub-tier-item:last-child { border-bottom: none; }
.msub-tier-head { display: flex; align-items: center; gap: 8px; }
.msub-tier-label { font-size: 13px; color: var(--m-text); flex: 1; }
.msub-tier-score { font-size: 12px; font-weight: 600; }
.msub-tier-badge {
  font-size: 11px; padding: 1px 6px; border-radius: 8px;
  background: rgba(200,57,43,0.1); color: var(--m-accent); font-weight: 600;
}
.msub-tier-add {
  padding: 4px 10px; border: 1px solid var(--m-accent); background: transparent;
  color: var(--m-accent); border-radius: 6px; font-size: 12px; font-weight: 600;
  min-height: 28px;
}
.msub-tier-award {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  margin-top: 6px; padding: 6px 8px; border-radius: 8px;
  background: rgba(0,0,0,0.02);
}
.msub-tier-award-label { font-size: 12px; color: var(--m-text-muted); }
.msub-tier-upload { margin: 0; }
.msub-tier-files { font-size: 12px; color: var(--m-text-muted); }
.msub-tier-del {
  margin-left: auto; padding: 4px 10px; border: 1.5px solid var(--m-accent);
  background: transparent; color: var(--m-accent); border-radius: 6px;
  font-size: 12px; font-weight: 600; min-height: 28px;
}
/* 上传入口：图片与文档分开，避免 Android 选择器吞掉相册选项 */
.msub-upload-split { display: inline-flex; gap: 8px; flex-wrap: wrap; }
.msub-upload-split .msub-upload-btn { margin: 0; }

/* 上限提示 */
/* 「本学期已报 N 条 · 已得 X 分」 */
.msub-used-hint { font-size: 11px; color: var(--text-faint); margin-top: 3px; }
.msub-cap-hint { font-size: 12px; color: var(--m-text-muted); margin-top: 6px; line-height: 1.4; }
.msub-cap-hint.warn { color: var(--m-accent); font-weight: 600; }

/* 已提交项的状态行：徽章 + 撤回 */
.msub-pending-row { display: flex; align-items: center; gap: 6px; flex: none; }
.msub-revoke {
  padding: 4px 10px; min-height: 28px; background: transparent;
  border: 1.5px solid var(--m-accent); border-radius: 6px;
  color: var(--m-accent); font-size: 12px; font-weight: 600;
}
.msub-revoke:disabled { opacity: 0.5; }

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
