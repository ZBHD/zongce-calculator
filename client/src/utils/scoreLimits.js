/**
 * 分值上限／下限的统一计算 —— 桌面端与移动端**共用同一份**。
 *
 * 抽出来的原因是一次真实缺口：移动端填报自己写了一套计算，既不在到顶时禁用「+」，
 * 也不显示「已超上限、超出部分不计分」，于是学生在手机上可以把数量一直加上去、
 * 看不到任何越界反馈，直到提交后才被服务端裁剪 —— 而桌面端早就有这些提示。
 *
 * 计分口径（与服务端 applicationRules.applyCumulativeCaps 对齐）：
 *   · max_score 是该指标的**累计上限**。上限只影响**计分**，不影响**能不能报** ——
 *     达到上限后仍然可以继续填、继续交，超出部分在审核时被裁剪为 0 分。
 *     因此本文件的 atCap / exceedsCap / capHint 只用于**提示**，绝不拿去禁用按钮
 *     或拦截提交：学生手里可能还有没录进来的成果，拦住等于让他漏报。
 *   · 真正「报过即止」的只有一次性（证书）与单选（干部），见 isReportOnce()。
 *   · 扣分项（is_deduction）按「扣分累计」，**不封顶**，只在审核期累计扣分。
 */

/**
 * 该指标是否「报过即止」。
 *
 * 只有两类：一次性指标（英语四级、普通话…证书只加一次分）与单选指标
 * （班级学生干部…一学期只认定一个职务）。这两类再报一次服务端会直接拒，
 * 客户端必须提前拦下并给出可操作的提示。其余指标一律可以继续报，
 * 累计到上限之后只是不再计分。
 */
export function isReportOnce(metric) {
  if (!metric) return false
  return Boolean(metric.is_one_time) || Number(metric.is_single_choice) === 1
}

/** 指标上限；无上限时返回 null。 */
export function capOf(metric) {
  const cap = Number(metric?.max_score)
  return Number.isFinite(cap) && cap > 0 ? cap : null
}

/** 未封顶合计（用于提示「超出部分不计分」）。 */
export function rawTotal(metric, raw) {
  const value = Number(raw)
  return Number.isFinite(value) ? value : 0
}

/** 按上限封顶后的合计。扣分项不封顶。 */
export function cappedTotal(metric, raw) {
  const value = rawTotal(metric, raw)
  if (metric?.is_deduction) return value
  const cap = capOf(metric)
  if (cap === null) return value
  return Math.min(value, cap)
}

/** 是否已超出上限（用于「超出部分不计分」提示）。 */
export function exceedsCap(metric, raw) {
  if (metric?.is_deduction) return false
  const cap = capOf(metric)
  if (cap === null) return false
  return rawTotal(metric, raw) > cap + 1e-9
}

/** 剩余可加额度；无上限返回 Infinity。 */
export function remainOf(metric, raw) {
  const cap = capOf(metric)
  if (cap === null) return Infinity
  return Math.max(0, cap - cappedTotal(metric, raw))
}

/** 是否已达上限（用于禁用「+」并给出提示）。 */
export function atCap(metric, raw) {
  const cap = capOf(metric)
  if (cap === null) return false
  return cappedTotal(metric, raw) >= cap - 1e-9
}

/**
 * 统一的上限提示文案。无提示时返回空串。
 * @param {object} metric 指标
 * @param {number} raw 未封顶合计
 * @param {string} [unitLabel] 计数单位的名字，如「项」「次」
 */
export function capHint(metric, raw, unitLabel = '项') {
  const cap = capOf(metric)
  if (cap === null || metric?.is_deduction) return ''
  const total = rawTotal(metric, raw)
  if (exceedsCap(metric, raw)) {
    return `已填 ${formatNum(total)} 分，超出上限 ${formatNum(cap)} 分的部分不计分，仍可正常提交`
  }
  const remain = remainOf(metric, raw)
  // 到顶之后的文案不能说「不再累加」—— 那读起来像是「不能再报了」。
  // 口径是：照样能报能交，只是这一项不再计分。
  if (total > 0 && remain <= 0) return `已达上限 ${formatNum(cap)} 分，仍可继续填报，超出部分不计分`
  // 「已填」而不是「本次可得」：调用方传进来的合计既可能是本学期累计（含已批准、
  // 审核中），也可能只是本次填报，用中性一点的说法两边都不会读错。
  if (total > 0) return `已填 ${formatNum(Math.min(total, cap))} 分（上限 ${formatNum(cap)} 分，还可加 ${formatNum(remain)} 分）`
  return `上限 ${formatNum(cap)} 分`
}

/** 是否处于「已达上限」状态，用于把提示渲染成警示色。 */
export function isCapWarning(metric, raw) {
  return exceedsCap(metric, raw) || (rawTotal(metric, raw) > 0 && atCap(metric, raw))
}

function formatNum(n) {
  const value = Number(n)
  if (!Number.isFinite(value)) return '0'
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}
