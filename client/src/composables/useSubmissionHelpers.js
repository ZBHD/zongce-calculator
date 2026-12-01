import { ref, computed, onUnmounted } from 'vue'
import { isReportOnce } from '../utils/scoreLimits'

/** 学生干部子分组定义（每组独立单选，整体上限 10 分） */
export const CADRE_GROUPS = [
  { key: 'class',   label: '班级干部',       note: '担任多职只计最高分', metricNames: ['班长/团支书', '学委', '其他班委/宿舍长', '课代表/通信员'] },
  { key: 'union',   label: '学院学生会干部', note: '担任多职只计最高分', metricNames: ['学生会第一负责人', '学生会第二/三负责人', '学生会部门负责人', '学生会干事'] },
  { key: 'society', label: '学院社团干部',   note: '担任多职只计最高分', metricNames: ['社团第一负责人', '社团第二负责人', '学院社团干事'] },
  { key: 'school',  label: '学校干部',       note: '担任多职只计最高分', metricNames: ['学校干部（部长及以上）', '学校干部（委员）'] },
  { key: 'club',    label: '学生社团',       note: '担任多职只计最高分', metricNames: ['学生社团负责人'] },
]

export function isCadreCat(l2) {
  return l2?.name === '学生干部'
}

/** 按 id 在二级指标树中反查指标对象 */
export function findMetricInTree(categories, id) {
  const want = Number(id)
  const list = categories?.value ?? categories ?? []
  for (const l1 of list) {
    for (const l2 of l1.children || []) {
      for (const m of l2.metrics || []) {
        if (m.id === want) return m
      }
    }
  }
  return null
}

/** 填报截止倒计时 */
export function useDeadlineCountdown({ prefix = '距截止还有 ' } = {}) {
  const submitDeadline = ref(null)
  const now = ref(Date.now())
  let countdownTimer = null

  const deadlinePassed = computed(() =>
    Boolean(submitDeadline.value && now.value > new Date(submitDeadline.value).getTime())
  )

  const countdownText = computed(() => {
    if (!submitDeadline.value) return ''
    const diff = new Date(submitDeadline.value).getTime() - now.value
    if (diff <= 0) return '填报已截止'
    const days = Math.floor(diff / 86400000)
    const hours = Math.floor((diff % 86400000) / 3600000)
    const mins = Math.floor((diff % 3600000) / 60000)
    if (days > 0) return `${prefix}${days} 天 ${hours} 小时`
    if (hours > 0) return `${prefix}${hours} 小时 ${mins} 分钟`
    return `${prefix}${mins} 分钟`
  })

  function startDeadlineTimer(deadline) {
    if (!deadline) return
    submitDeadline.value = deadline
    if (!countdownTimer) {
      countdownTimer = setInterval(() => { now.value = Date.now() }, 30000)
    }
  }

  onUnmounted(() => {
    if (countdownTimer) clearInterval(countdownTimer)
    countdownTimer = null
  })

  return { submitDeadline, deadlinePassed, countdownText, startDeadlineTimer }
}

/** 指标已占用分值、条数与可追加判断 */
export function useMetricUsage({ usedScoreByMetric, usedCountByMetric, submittedMetricIds, approvedMetricIds }) {
  function usedScoreOf(m) {
    return usedScoreByMetric.value[m.id] || 0
  }

  function usedCountOf(m) {
    return usedCountByMetric.value[m.id] || 0
  }

  function usedSummary(m) {
    const n = usedCountOf(m)
    if (!n) return ''
    return `本学期已报 ${n} 条 · 已得 ${usedScoreOf(m)} 分`
  }

  function canAddMore(m) {
    if (!m) return false
    if (!isReportOnce(m)) return true
    const reported = submittedMetricIds.value.has(m.id) || approvedMetricIds.value.has(m.id)
    return !reported
  }

  return { usedScoreOf, usedCountOf, usedSummary, canAddMore }
}
