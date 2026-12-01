/**
 * 把导出的 JSON 渲染成 XLSX。
 *
 * 时区：**不要**做任何加减。链路是这样走的 ——
 *   1. MySQL 的 DATETIME 列里存的就是北京时间（服务器 TZ=Asia/Shanghai，
 *      `NOW()` 返回 12:14，与 `date` 一致，实测落库值与本地时间相差不到 1 秒）；
 *   2. mysql2 把该值解析成 JS Date 时按**本机时区**解读，于是
 *      `d.toString()` 正确显示为 `12:14 CST`；
 *   3. 但 `JSON.stringify` 会把 Date 转成 UTC 字符串，写成 `04:14Z`。
 *
 * 所以 JSON 里的值比真实时间少 8 小时，**再 +8 加回来**即可还原。
 * 一开始我加错了方向又改成不加，两次都把整份报告的时间弄错 ——
 * 最后是靠「造一条事件落库、与 date 对比」实测定的，不要凭直觉改这段。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const xlsx = require('xlsx')

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const OUT = process.argv[3]

// JSON 里的 Date 已被 stringify 成 UTC，距北京时间差 8 小时
const BJ_OFFSET_MS = 8 * 60 * 60 * 1000
/** UTC 字符串 → 北京时间 'YYYY-MM-DD HH:mm:ss' */
function bj(value) {
  if (!value) return ''
  const t = new Date(value).getTime()
  if (Number.isNaN(t)) return ''
  return new Date(t + BJ_OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19)
}
const j = (v) => {
  if (v == null) return ''
  if (typeof v === 'string') { try { return JSON.stringify(JSON.parse(v)) } catch { return v } }
  return JSON.stringify(v)
}
/** 结果文案。注意 auth.first_login_required 是**正常流程**（系统要求改初始密码），
 *  不是拒绝 —— 标成「被拒」会让人误以为有人在爆破账号。 */
function outcomeText(e) {
  if (e.event_type === 'auth.first_login_required') return '待改密'
  if (e.outcome === 'denied') return '被拒'
  if (e.outcome === 'failure') return '失败'
  return '成功'
}

const jField = (v, key) => {
  const s = j(v)
  if (!s || s === '""') return ''
  try { const o = JSON.parse(s); return o?.[key] ?? '' } catch { return '' }
}

// 事件类型 → 中文
const EVENT_CN = {
  'auth.login': '登录成功',
  'auth.denied': '登录被拒（凭证无效/未登录）',
  'auth.password_changed': '修改密码',
  'auth.first_login_required': '要求修改初始密码',
  'authz.denied': '越权访问被拒',
  'http.request': '接口请求',
  'workflow.denied': '工作流操作被拒',
  'workflow.transitioned': '工作流阶段推进',
  'workflow.returned': '工作流退回',
  'application.created': '提交申报',
  'application.reviewed': '审核申报',
  'application.withdrawn': '撤回申报',
  'application.review_reset': '管理员恢复为未审核',
  'attachment.uploaded': '上传佐证',
  'attachment.rejected': '佐证被拒',
  'appeal.created': '发起申诉',
  'appeal.handled': '处理申诉',
  'export.job_created': '创建导出任务',
  'export.file_downloaded': '下载导出文件',
}
const ACTION_CN = {
  pending: '提交申报',
  approved: '审核通过',
  rejected: '审核驳回',
  appealing: '发起申诉',
  reset_by_admin: '管理员恢复为未审核',
  submitted: '提交',
}

const wb = xlsx.utils.book_new()
const add = (name, rows, cols) => {
  if (!rows.length) rows = [{ 说明: '（无记录）' }]
  const ws = xlsx.utils.json_to_sheet(rows)
  ws['!cols'] = cols.map((w) => ({ wch: w }))
  xlsx.utils.book_append_sheet(wb, ws, name)
}

// ── Sheet 1：全量时间线（操作日志 + 认证审计，按时间合并）──────────────
const actorById = new Map(data.roster.map((r) => [r.id, r]))
const timeline = []

for (const l of data.applicationLogs) {
  timeline.push({
    _t: new Date(l.created_at).getTime(),
    时间: bj(l.created_at),
    类别: '填报',
    学号: l.student_id,
    姓名: l.student_name,
    事件: ACTION_CN[l.status] || l.status,
    对象: l.metric_name,
    操作人: l.operator_name || '',
    角色: l.operator_role === 'class_committee' ? '班委' : (l.operator_role || ''),
    详情: l.comment || '',
    IP: '',
    结果: '',
  })
}

for (const e of data.actorEvents) {
  // http.request 是噪声（每次接口调用一条），不进主时间线，另开统计
  if (e.event_type === 'http.request') continue
  timeline.push({
    _t: new Date(e.created_at).getTime(),
    时间: bj(e.created_at),
    类别: '认证',
    学号: e.actor_student_id,
    姓名: e.actor_name,
    事件: EVENT_CN[e.event_type] || e.event_type,
    对象: e.target_type ? `${e.target_type}#${e.target_id}` : '',
    操作人: e.actor_name,
    角色: e.actor_role === 'class_committee' ? '班委' : (e.actor_role || ''),
    详情: e.failure_reason
      || jField(e.metadata, 'reason')
      || (e.event_type === 'auth.login' ? '登录成功' : ''),
    IP: e.ip || '',
    结果: outcomeText(e),
  })
}

// 别人审他们的申报（含管理员回退）—— 操作人不是本班学生，单独并入
for (const e of data.targetEvents) {
  if (e.event_type !== 'application.review_reset') continue
  timeline.push({
    _t: new Date(e.created_at).getTime(),
    时间: bj(e.created_at),
    类别: '管理',
    学号: e.subject_student_id,
    姓名: e.subject_name,
    事件: EVENT_CN[e.event_type],
    对象: e.metric_name,
    操作人: e.actor_name || '',
    角色: '院管理员',
    详情: e.failure_reason || '',
    IP: e.ip || '',
    结果: '成功',
  })
}

timeline.sort((a, b) => a._t - b._t)
timeline.forEach((r) => delete r._t)
add('全量时间线', timeline, [20, 8, 10, 12, 24, 24, 12, 10, 34, 16, 8])

// ── Sheet 2：申报操作时间线（只填报动作，按学生排）──────────────────
const appTimeline = data.applicationLogs.map((l) => ({
  时间: bj(l.created_at),
  学号: l.student_id,
  姓名: l.student_name,
  指标: l.metric_name,
  动作: ACTION_CN[l.status] || l.status,
  说明: l.comment || '',
  操作人: l.operator_name || '',
  申报单号: l.application_id,
}))
add('申报操作', appTimeline, [20, 14, 10, 24, 16, 24, 10, 10])

// ── Sheet 3：登录与改密 ──────────────────────────────────────────
const auth = data.actorEvents
  .filter((e) => ['auth.login', 'auth.password_changed', 'auth.first_login_required', 'authz.denied', 'workflow.denied'].includes(e.event_type))
  .map((e) => ({
    时间: bj(e.created_at),
    学号: e.actor_student_id,
    姓名: e.actor_name,
    事件: EVENT_CN[e.event_type] || e.event_type,
    结果: outcomeText(e),
    说明: e.failure_reason || jField(e.metadata, 'reason') || jField(e.metadata, 'path') || '',
    IP: e.ip || '',
    客户端: (e.user_agent || '').slice(0, 60),
  }))
add('登录与改密', auth, [20, 14, 10, 24, 8, 30, 18, 44])

// ── Sheet 4：审核记录（含改档位、驳回理由）─────────────────────────
const reviews = data.actorEvents
  .filter((e) => e.event_type === 'application.reviewed')
  .map((e) => {
    const m = (() => { try { return JSON.parse(j(e.metadata)) } catch { return {} } })()
    const b = (() => { try { return JSON.parse(j(e.before_state)) } catch { return {} } })()
    return {
      时间: bj(e.created_at),
      审核人: e.actor_name,
      申报单号: e.target_id,
      结果: m.status === 'approved' ? '通过' : '驳回',
      批准分值: m.score_approved ?? '',
      '驳回/审核意见': m.reason || m.remark || '',
      原状态: b.status || '',
    }
  })
add('审核记录', reviews, [20, 10, 10, 8, 10, 30, 10])

// ── Sheet 5：按学生汇总 ──────────────────────────────────────────
const appsByStudent = new Map()
for (const a of data.applications) {
  const k = a.student_id
  if (!appsByStudent.has(k)) appsByStudent.set(k, [])
  appsByStudent.get(k).push(a)
}
const authByStudent = new Map()
for (const e of data.actorEvents) {
  const k = e.actor_student_id
  if (!k) continue
  if (!authByStudent.has(k)) authByStudent.set(k, [])
  authByStudent.get(k).push(e)
}

const summary = data.roster.map((s) => {
  const apps = appsByStudent.get(s.student_id) || []
  const evs = authByStudent.get(s.student_id) || []
  const ts = [...apps.map((a) => new Date(a.created_at).getTime()),
    ...evs.filter((e) => e.event_type === 'auth.login').map((e) => new Date(e.created_at).getTime())]
    .filter((t) => !Number.isNaN(t)).sort((x, y) => x - y)
  const approved = apps.filter((a) => a.status === 'approved')
  const score = approved.reduce((sum, a) => sum + (Number(a.score_approved) || 0), 0)
  return {
    学号: s.student_id,
    姓名: s.name,
    角色: s.role === 'class_committee' ? '班委' : '学生',
    申报条数: apps.length,
    通过: approved.length,
    驳回: apps.filter((a) => a.status === 'rejected').length,
    待审: apps.filter((a) => a.status === 'pending').length,
    已得分: Number(score.toFixed(2)),
    登录次数: evs.filter((e) => e.event_type === 'auth.login').length,
    改密次数: evs.filter((e) => e.event_type === 'auth.password_changed').length,
    操作次数: evs.length,
    首次活动: ts.length ? bj(new Date(ts[0]).toISOString()) : '',
    末次活动: ts.length ? bj(new Date(ts[ts.length - 1]).toISOString()) : '',
  }
}).sort((a, b) => a.学号.localeCompare(b.学号))
add('按学生汇总', summary, [14, 10, 8, 10, 8, 8, 8, 10, 10, 10, 10, 20, 20])

// ── Sheet 6：按指标汇总 ──────────────────────────────────────────
const byMetric = new Map()
for (const l of data.applicationLogs) {
  if (l.status !== 'pending') continue
  const k = l.metric_name
  if (!byMetric.has(k)) byMetric.set(k, { n: 0, students: new Set() })
  byMetric.get(k).n += 1
  byMetric.get(k).students.add(l.student_id)
}
const metricRows = [...byMetric.entries()]
  .map(([name, v]) => ({ 指标: name, 提交条数: v.n, 提交人数: v.students.size, 人均: Number((v.n / v.students.size).toFixed(2)) }))
  .sort((a, b) => b.提交条数 - a.提交条数)
add('按指标汇总', metricRows, [28, 10, 10, 8])

// ── Sheet 7：申报明细 ────────────────────────────────────────────
const detail = data.applications.map((a) => ({
  学号: a.student_id,
  姓名: a.student_name,
  指标: a.metric_name,
  类型: a.score_type,
  状态: { pending: '待审核', approved: '已通过', rejected: '已驳回', appealing: '申诉中' }[a.status] || a.status,
  申报分: a.score_claimed,
  批准分: a.score_approved ?? '',
  档位: (() => { try { return JSON.parse(j(a.extra_data))?.tiered_label || '' } catch { return '' } })(),
  学生备注: a.remark || '',
  审核意见: a.review_remark || '',
  审核人: a.reviewer_name || '',
  提交时间: bj(a.created_at),
  审核时间: bj(a.reviewed_at),
}))
add('申报明细', detail, [14, 10, 24, 10, 10, 8, 8, 14, 20, 24, 10, 20, 20])

// ── Sheet 8：说明 ────────────────────────────────────────────────
add('说明', [
  { 项目: '数据范围', 内容: '2025级网络工程1班 · 2026-2027学年第一学期' },
  { 项目: '数据来源', 内容: 'application_logs（填报操作）+ audit_events（认证与安全审计）' },
  { 项目: '时间基准', 内容: '北京时间（UTC+8）' },
  { 项目: '申报操作条数', 内容: String(data.applicationLogs.length) },
  { 项目: '认证与审计事件', 内容: String(data.actorEvents.filter((e) => e.event_type !== 'http.request').length) },
  { 项目: '申报条数', 内容: String(data.applications.length) },
  { 项目: '学生人数', 内容: String(data.roster.length) },
  { 项目: '注意', 内容: '「登录被拒」类事件在系统中不记录被尝试的账号（只记 IP 与原因），因此无法归属到具体学生；不要按 IP 反推身份——校园网/运营商出口会多人共用同一 IP。' },
  { 项目: '注意', 内容: '「接口请求」类事件（http.request）量极大且无分析价值，未纳入时间线。' },
], [20, 100])

xlsx.writeFile(wb, OUT)
console.log('已生成:', OUT)
console.log('Sheet:', wb.SheetNames.join(' / '))
for (const n of wb.SheetNames) {
  const rows = xlsx.utils.sheet_to_json(wb.Sheets[n])
  console.log(`  ${n}: ${rows.length} 行`)
}
