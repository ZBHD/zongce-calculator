/**
 * 分级指标（score_type = 'tiered'）的档位解析——桌面端与移动端**共用同一份**。
 *
 * 抽成共享模块的原因是一次真实事故：移动端填报是独立组件，档位解析是复制过去的，
 * 结果桌面端修好了「同一档位可报多个奖项」，移动端还停在「把所有非 formula 指标都
 * 当固定分处理」，连展开都没有 —— 而 tiered 指标的 score_value 是 NULL，
 * 提交上去分值直接算成 null。两端各留一份实现，就一定会再次漂移。
 *
 * 口径必须与服务端 buildTierLabel 保持一致（服务端是权威，会在审核改档位时重写
 * tiered_label；这里只负责让学生端显示出同样的名字）。
 */

export const TIER_LABELS = {
  national: '国家级', provincial: '省级', city: '市级', school: '校级', college: '院级',
  '1a': '一级甲等', '1b': '一级乙等', '2a': '二级甲等', '2b': '二级乙等',
  1: '一级', 2: '二级', 3: '三级', 4: '四级',
  A: 'A类', B: 'B类', C: 'C类', D: 'D类', E: 'E类',
  monitor: '班长', league: '团支书', academic: '学习委员', other_class: '其他班委',
  su1: '学生会主席', su2: '学生会副主席', su3: '学生会副主席',
  su_dept1: '部长', su_dept23: '副部长', su_member: '干事',
  club1: '社团第一负责人', club2: '社团第二负责人', club_member: '社团干事',
  school_dept: '学校部长及以上', school_member: '学校委员',
  dorm_leader: '宿舍长', course_rep: '课代表', messenger: '通信员',
  college_liuxiao: '学院留校察看', college_jiguo: '学院记过',
  college_yanzhong: '学院严重警告', college_jinggao: '学院警告', college_tongbao: '学院通报批评',
  school_liuxiao: '学校留校察看', school_jiguo: '学校记过',
  school_yanzhong: '学校严重警告', school_jinggao: '学校警告', school_tongbao: '学校通报批评',
}

export const TIER_ORDER = {
  national: 0, provincial: 1, city: 2, school: 3, college: 4,
  '1a': 0, '1b': 1, '2a': 2, '2b': 3,
  1: 0, 2: 1, 3: 2, 4: 3,
  A: 0, B: 1, C: 2, D: 3, E: 4,
  monitor: 0, league: 1, academic: 2, other_class: 3,
  su1: 0, su2: 1, su3: 2, su_dept1: 3, su_dept23: 4, su_member: 5,
  club1: 0, club2: 1, club_member: 2,
  school_dept: 0, school_member: 1,
  dorm_leader: 4, course_rep: 5, messenger: 6,
  college_liuxiao: 0, college_jiguo: 1, college_yanzhong: 2, college_jinggao: 3, college_tongbao: 4,
  school_liuxiao: 5, school_jiguo: 6, school_yanzhong: 7, school_jinggao: 8, school_tongbao: 9,
}

/**
 * 把指标的 score_config 展开成可选项。
 * 支持两种历史形态：
 *   · 对象 {"national":[8,7,6,5,4], ...}  —— 当前形态，数组下标即名次
 *   · 数组 [{key,label,score}]           —— 早期形态
 * @returns {Array<{key:string, configKey:string, rank:number|undefined, label:string, score:number}>}
 *   key 是选项唯一标识（数组档位为 `键#名次`），提交时 extra_data 用 configKey + rank。
 */
export function parseTieredOptions(metric) {
  let cfg = null
  try {
    cfg = typeof metric?.score_config === 'string'
      ? JSON.parse(metric.score_config || 'null')
      : metric?.score_config
  } catch {
    return []
  }
  if (!cfg) return []
  if (Array.isArray(cfg)) {
    return cfg.map(o => ({ key: o.key, configKey: o.key, rank: undefined, label: o.label, score: o.score }))
  }
  if (typeof cfg !== 'object') return []

  const out = []
  for (const [configKey, value] of Object.entries(cfg)) {
    const level = TIER_LABELS[configKey] ?? configKey
    if (Array.isArray(value)) {
      value.forEach((score, idx) => {
        const rank = idx + 1
        // 与前端既有口径一致：同档最后一个名次显示为「参与」
        const rankLabel = rank === value.length && value.length > 1 ? '参与' : `第${rank}名`
        out.push({ key: `${configKey}#${rank}`, configKey, rank, label: `${level}·${rankLabel}`, score })
      })
    } else if (value !== null && value !== undefined) {
      out.push({ key: configKey, configKey, rank: undefined, label: level, score: value })
    }
  }
  // 按级别顺序、再按名次升序，保证界面顺序可预期
  out.sort((a, b) => {
    const oa = TIER_ORDER[a.configKey] ?? 999
    const ob = TIER_ORDER[b.configKey] ?? 999
    if (oa !== ob) return oa - ob
    return (a.rank ?? 0) - (b.rank ?? 0)
  })
  return out
}

/** 从 extra_data 还原档位标识（与 parseTieredOptions 的 key 对齐）。 */
export function tierOptionKeyOfExtra(extra) {
  if (!extra || typeof extra !== 'object') return ''
  const key = extra.tiered_key ?? extra.tieredKey ?? extra.key
  if (!key) return ''
  const rank = extra.tiered_rank ?? extra.rank
  return rank ? `${key}#${rank}` : String(key)
}

/**
 * 该指标是否需要「次数」选择器。
 * 一次性项目（证书类，is_one_time）与分级指标都不走次数：前者的语义就是只加一次，
 * 后者由档位本身决定分值。此前移动端对所有非 formula 指标都渲染数量加减，
 * 于是英语四级、普通话证书这类一次性指标也能选数量。
 */
export function needsCountInput(metric) {
  if (!metric) return false
  if (metric.score_type === 'tiered') return false
  if (metric.score_type === 'formula') return false
  if (metric.is_one_time) return false
  // 单选指标（学生干部等）分值固定，不显示次数选择器。
  // 服务端对 count≠1 会直接拒绝，前端不给出这个入口以免误操作。
  if (Number(metric.is_single_choice) === 1) return false
  return true
}
