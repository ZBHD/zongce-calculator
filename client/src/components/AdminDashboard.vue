<script setup>
import { computed, onMounted, ref } from 'vue'
import { api } from '../services/apiClient'
import {
  ArrowRight,
  Bell,
  Clock,
  Collection,
  DataAnalysis,
  DocumentChecked,
  OfficeBuilding,
  Refresh,
  User,
  WarningFilled,
} from '@element-plus/icons-vue'
import { readStoredUser } from '../utils/safeUser'

const props = defineProps({
  scope: {
    type: String,
    default: 'school',
    validator: value => ['school', 'college'].includes(value),
  },
})

const emit = defineEmits(['navigate'])

const activeSemester = ref(null)
const applications = ref([])
const workflow = ref([])
const users = ref([])
const usersTotal = ref(0)
const colleges = ref([])
const announcements = ref([])
const recentLogs = ref([])
const loading = ref(false)
const loadError = ref('')
const dataErrors = ref([])
const updatedAt = ref(null)
const hasSuccessfulPayload = ref(false)

const user = computed(() => readStoredUser())

const scopeLabel = computed(() => props.scope === 'school' ? '全校数据' : '本学院')
const scopeTitle = computed(() => props.scope === 'school' ? '校级管理员工作台' : '院级管理员工作台')
const scopeHint = computed(() => props.scope === 'school' ? '汇总全校综测审核与填报进度' : '聚焦本学院综测审核与填报进度')

const isInitialLoading = computed(() => loading.value && !updatedAt.value)
const hasData = computed(() => Boolean(hasSuccessfulPayload.value || applications.value.length || workflow.value.length || users.value.length || colleges.value.length || announcements.value.length))
const hasBlockingError = computed(() => Boolean(loadError.value && !hasData.value))

function responseData(response, fallback = []) {
  const body = response?.data || {}
  if (body.success === false) throw new Error(body.message || '接口返回失败')
  return body.data ?? fallback
}

function asArray(value) {
  return Array.isArray(value) ? value : []
}

async function fetchData() {
  loading.value = true
  loadError.value = ''
  dataErrors.value = []

  let semester
  try {
    const response = await api.get('/semesters/active')
    semester = responseData(response, null)
    if (!semester?.id) throw new Error('暂无活跃学期')
    activeSemester.value = semester
  } catch (error) {
    loadError.value = error?.message || '当前学期加载失败，请稍后重试'
    loading.value = false
    return
  }

  const semesterId = semester.id
  const requests = {
    applications: api.get('/applications', { params: { semester_id: semesterId } }),
    workflow: api.get('/workflow/overview', { params: { semester_id: semesterId } }),
    users: api.get('/users', { params: { page: 1, pageSize: 100 } }),
    colleges: api.get('/colleges'),
    announcements: api.get('/announcements/all'),
    logs: api.get('/auth/login-logs'),
  }

  const settled = await Promise.allSettled(Object.entries(requests).map(([, request]) => request))
  const names = Object.keys(requests)
  const nextErrors = []
  let successfulPayload = false
  settled.forEach((result, index) => {
    const name = names[index]
    if (result.status === 'rejected') {
      nextErrors.push(name)
      return
    }
    try {
      const value = responseData(result.value)
      successfulPayload = true
      if (name === 'applications') applications.value = asArray(value)
      if (name === 'workflow') workflow.value = asArray(value)
      if (name === 'users') {
        users.value = asArray(value)
        // /users is paginated (max pageSize=100); use the server total for
        // dashboard counts instead of presenting the first page as all users.
        usersTotal.value = Number(result.value?.data?.total ?? users.value.length)
      }
      if (name === 'colleges') colleges.value = asArray(value)
      if (name === 'announcements') announcements.value = asArray(value)
      if (name === 'logs') recentLogs.value = asArray(value)
    } catch {
      nextErrors.push(name)
    }
  })

  dataErrors.value = nextErrors
  hasSuccessfulPayload.value = hasSuccessfulPayload.value || successfulPayload
  if (!successfulPayload && nextErrors.length === names.length) {
    loadError.value = '工作台数据加载失败，请检查网络后重试'
  }
  updatedAt.value = new Date()
  loading.value = false
}

function retry() {
  return fetchData()
}

defineExpose({ retry })

const metrics = computed(() => {
  const total = applications.value.length
  const pending = applications.value.filter(item => item.status === 'pending').length
  const appealing = applications.value.filter(item => item.status === 'appealing').length
  const reviewed = applications.value.filter(item => ['approved', 'rejected'].includes(item.status)).length
  return {
    total,
    pending,
    appealing,
    reviewed,
    completion: total ? Math.round((reviewed / total) * 100) : 0,
  }
})

const stageDefinitions = [
  { key: 'student_filling', label: '填报中', tone: 'info' },
  { key: 'class_submitted', label: '班委提交', tone: 'warning' },
  { key: 'counselor_confirmed', label: '辅导员确认', tone: 'primary' },
  { key: 'college_submitted', label: '学院提交', tone: 'success' },
  { key: 'finalized', label: '已完成', tone: 'success' },
]

const stageCounts = computed(() => stageDefinitions.map(stage => ({
  ...stage,
  count: workflow.value.filter(row => row.stage === stage.key).length,
})))

const workflowProgress = computed(() => {
  const rows = workflow.value
  if (!rows.length) return 0
  const completed = rows.filter(row => ['college_submitted', 'finalized'].includes(row.stage)).length
  return Math.round((completed / rows.length) * 100)
})

const collegeNames = computed(() => new Map(colleges.value.map(college => [String(college.id), college.name])))

const classCollegeNames = computed(() => {
  const map = new Map()
  users.value.forEach(item => {
    if (item.class_name && item.college_id != null && !map.has(item.class_name)) {
      map.set(item.class_name, collegeNames.value.get(String(item.college_id)) || `学院 ${item.college_id}`)
    }
  })
  return map
})

const workflowRows = computed(() => {
  if (props.scope === 'college') {
    return workflow.value
      .filter(row => row.class_name)
      .map(row => ({
        key: row.class_name,
        name: row.class_name,
        detail: `${row.submitted_students || 0}/${row.total_students || 0} 人已填报`,
        stage: row.stage,
        stageLabel: stageDefinitions.find(item => item.key === row.stage)?.label || '待开始',
        progress: row.total_students ? Math.round((Number(row.submitted_students || 0) / Number(row.total_students)) * 100) : 0,
      }))
      .sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name, 'zh-CN'))
  }

  const groups = new Map()
  workflow.value.forEach(row => {
    const id = row.college_id == null ? `class:${row.class_name}` : String(row.college_id)
    const fallbackName = row.college_id == null
      ? (classCollegeNames.value.get(row.class_name) || '未分配学院')
      : `学院 ${row.college_id}`
    const current = groups.get(id) || { key: id, name: collegeNames.value.get(id) || fallbackName, classes: 0, completed: 0, students: 0, submitted: 0 }
    current.classes += 1
    current.students += Number(row.total_students || 0)
    current.submitted += Number(row.submitted_students || 0)
    if (['college_submitted', 'finalized'].includes(row.stage)) current.completed += 1
    groups.set(id, current)
  })
  return Array.from(groups.values()).map(row => ({
    ...row,
    detail: `${row.completed}/${row.classes} 个班级已提交`,
    progress: row.students ? Math.round((row.submitted / row.students) * 100) : (row.classes ? Math.round((row.completed / row.classes) * 100) : 0),
    stageLabel: row.classes && row.completed === row.classes ? '已完成' : '进行中',
  })).sort((a, b) => b.progress - a.progress || a.name.localeCompare(b.name, 'zh-CN'))
})

const quickLinks = computed(() => props.scope === 'school'
  ? [
      { key: 'colleges', label: '学院覆盖', detail: `${colleges.value.length} 个学院`, path: '/school/colleges', icon: OfficeBuilding },
      { key: 'users', label: '全校人员', detail: `${usersTotal.value} 人`, path: '/school/users', icon: User },
      { key: 'logs', label: '操作日志', detail: '查看审计与操作记录', path: '/school/logs', icon: Clock },
    ]
  : [
      { key: 'metrics', label: '评分标准', detail: '维护本院评分指标', path: '/college/metrics', icon: DataAnalysis },
      { key: 'users', label: '本院人员', detail: `${usersTotal.value} 人`, path: '/college/users', icon: User },
      { key: 'logs', label: '登录日志', detail: '查看当前账号登录记录', path: '/college/logs', icon: Clock },
    ])

const recentAnnouncements = computed(() => announcements.value
  .slice()
  .sort((a, b) => new Date(b.created_at || b.published_at || 0) - new Date(a.created_at || a.published_at || 0))
  .slice(0, 4))

function announcementDate(item) {
  const value = item.created_at || item.published_at || item.starts_at
  if (!value) return ''
  return new Date(value).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
}

function logDate(item) {
  const value = item.created_at
  if (!value) return '未知时间'
  return new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function logDevice(item) {
  const ua = item.user_agent || ''
  if (/iPhone|Android.*Mobile|Mobile/i.test(ua)) return '移动设备'
  if (/iPad|Android/i.test(ua)) return '平板设备'
  return '桌面设备'
}

function navigate(path) {
  emit('navigate', path)
}

function errorLabel(key) {
  return {
    applications: '申请统计',
    workflow: '工作流进度',
    users: '人员数据',
    colleges: '学院数据',
    announcements: '公告',
    logs: '登录记录',
  }[key] || key
}

onMounted(fetchData)
</script>

<template>
  <main class="admin-dashboard" aria-labelledby="admin-dashboard-title">
    <header class="dashboard-header">
      <div>
        <div class="dashboard-eyebrow">ADMIN WORKBENCH</div>
        <div class="dashboard-title-row">
          <h1 id="admin-dashboard-title">{{ scopeTitle }}</h1>
          <span class="scope-badge">{{ scopeLabel }}</span>
        </div>
        <p class="dashboard-hint">{{ scopeHint }}</p>
      </div>
      <div class="dashboard-meta">
        <div class="semester-meta">
          <span class="meta-label">当前学期</span>
          <strong>{{ activeSemester?.name || '暂无活跃学期' }}</strong>
        </div>
        <div class="updated-meta" v-if="updatedAt">更新于 {{ updatedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) }}</div>
        <button class="icon-button" type="button" :disabled="loading" aria-label="刷新工作台" title="刷新工作台" @click="retry">
          <Refresh :class="{ spinning: loading }" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div v-if="hasBlockingError" class="dashboard-state dashboard-error" role="alert">
      <WarningFilled aria-hidden="true" />
      <div><strong>工作台暂时无法加载</strong><span>{{ loadError }}</span></div>
      <button type="button" class="text-button" @click="retry">重试</button>
    </div>

    <div v-else-if="loadError" class="dashboard-state dashboard-error" role="status">
      <WarningFilled aria-hidden="true" />
      <div><strong>刷新未完成</strong><span>{{ loadError }}，已保留上次成功数据。</span></div>
      <button type="button" class="text-button" @click="retry">重试</button>
    </div>

    <div v-else-if="isInitialLoading" class="dashboard-skeleton" aria-label="正在加载工作台">
      <div v-for="item in 4" :key="item" class="skeleton-block"></div>
      <div class="skeleton-panel"></div>
      <div class="skeleton-panel"></div>
    </div>

    <template v-else>
      <div v-if="dataErrors.length" class="partial-error" role="status">
        <WarningFilled aria-hidden="true" />
        <span>{{ dataErrors.map(errorLabel).join('、') }}加载失败，已保留可用数据。</span>
        <button type="button" class="text-button" @click="retry">重试</button>
      </div>

      <section class="metric-grid" aria-label="审核指标">
        <article class="metric-card metric-card-primary">
          <span class="metric-icon"><DocumentChecked aria-hidden="true" /></span>
          <span class="metric-copy"><span class="metric-label">申请总量</span><strong>{{ metrics.total }}</strong><small>当前学期全部申请</small></span>
        </article>
        <article class="metric-card metric-card-warning">
          <span class="metric-icon"><Clock aria-hidden="true" /></span>
          <span class="metric-copy"><span class="metric-label">待审核</span><strong>{{ metrics.pending }}</strong><small>需要及时处理</small></span>
        </article>
        <article class="metric-card metric-card-danger">
          <span class="metric-icon"><Bell aria-hidden="true" /></span>
          <span class="metric-copy"><span class="metric-label">申诉中</span><strong>{{ metrics.appealing }}</strong><small>待复核的申诉</small></span>
        </article>
        <article class="metric-card metric-card-success">
          <span class="metric-icon"><Collection aria-hidden="true" /></span>
          <span class="metric-copy"><span class="metric-label">已处理</span><strong>{{ metrics.reviewed }}</strong><small>处理完成率 {{ metrics.completion }}%</small></span>
        </article>
      </section>

      <section class="dashboard-grid">
        <article class="dashboard-panel workflow-panel">
          <div class="panel-heading">
            <div><span class="panel-kicker">WORKFLOW</span><h2>工作流进度</h2></div>
            <span class="panel-summary">{{ workflowProgress }}% 完成</span>
          </div>
          <div v-if="!workflowRows.length" class="panel-empty">
            <DataAnalysis aria-hidden="true" /><span>暂无工作流数据</span><button type="button" class="text-button" @click="navigate(props.scope === 'school' ? '/school/progress' : '/college/progress')">查看进度</button>
          </div>
          <div v-else class="workflow-list">
            <div v-for="row in workflowRows.slice(0, 8)" :key="row.key" class="workflow-row">
              <div class="workflow-row-head"><strong>{{ row.name }}</strong><span>{{ row.stageLabel }}</span></div>
              <div class="progress-track"><span class="progress-value" :style="{ width: `${row.progress}%` }"></span></div>
              <div class="workflow-row-foot"><span>{{ row.detail }}</span><b>{{ row.progress }}%</b></div>
            </div>
          </div>
          <div class="stage-legend">
            <span v-for="stage in stageCounts" :key="stage.key" :class="`legend-${stage.tone}`"><i></i>{{ stage.label }} {{ stage.count }}</span>
          </div>
        </article>

        <article class="dashboard-panel quick-panel">
          <div class="panel-heading"><div><span class="panel-kicker">SHORTCUTS</span><h2>快捷入口</h2></div></div>
          <div class="quick-list">
            <button v-for="link in quickLinks" :key="link.key" type="button" class="quick-link" @click="navigate(link.path)">
              <span class="quick-icon"><component :is="link.icon" aria-hidden="true" /></span>
              <span><strong>{{ link.label }}</strong><small>{{ link.detail }}</small></span><ArrowRight aria-hidden="true" />
            </button>
          </div>
          <div class="quick-note"><span>{{ user.name || '当前管理员' }}</span><span>权限范围：{{ scopeLabel }}</span></div>
        </article>

        <article class="dashboard-panel announcement-panel">
          <div class="panel-heading"><div><span class="panel-kicker">NOTICE</span><h2>最近公告</h2></div><button type="button" class="text-button" @click="navigate(props.scope === 'school' ? '/school/announcements' : '/college/announcements')">全部公告</button></div>
          <div v-if="!recentAnnouncements.length" class="panel-empty"><Bell aria-hidden="true" /><span>暂无公告</span><button type="button" class="text-button" @click="navigate(props.scope === 'school' ? '/school/announcements' : '/college/announcements')">发布公告</button></div>
          <ul v-else class="announcement-list">
            <li v-for="item in recentAnnouncements" :key="item.id || item.title"><span class="notice-dot" :class="{ urgent: item.priority === 'urgent' }"></span><div><strong>{{ item.title || '未命名公告' }}</strong><small>{{ announcementDate(item) }}</small><p>{{ item.content || '暂无公告内容' }}</p></div></li>
          </ul>
        </article>

        <article class="dashboard-panel logs-panel">
          <div class="panel-heading"><div><span class="panel-kicker">SECURITY</span><h2>个人登录记录</h2></div></div>
          <div v-if="dataErrors.includes('logs')" class="panel-empty"><WarningFilled aria-hidden="true" /><span>当前账号暂无日志访问权限</span></div>
          <div v-else-if="!recentLogs.length" class="panel-empty"><Clock aria-hidden="true" /><span>暂无登录记录</span></div>
          <ul v-else class="log-list">
            <li v-for="(log, index) in recentLogs.slice(0, 5)" :key="`${log.created_at}-${index}`"><span class="log-dot"></span><div><strong>{{ logDevice(log) }}</strong><small>{{ log.ip || '未知 IP' }}</small></div><time>{{ logDate(log) }}</time></li>
          </ul>
        </article>
      </section>
    </template>
  </main>
</template>

<style scoped>
.admin-dashboard {
  --dashboard-content: var(--admin-content, #f5f7fa);
  --dashboard-panel: var(--admin-panel, #ffffff);
  --dashboard-text: var(--admin-text, #1f2937);
  --dashboard-muted: var(--admin-muted, #64748b);
  --dashboard-border: var(--admin-border, #e5e7eb);
  --dashboard-primary: var(--admin-primary, #1677ff);
  --dashboard-danger: var(--admin-danger, #ef4b6c);
  --dashboard-success: var(--admin-success, #18a058);
  box-sizing: border-box;
  min-height: 100%;
  padding: 28px 32px 36px;
  overflow: auto;
  color: var(--dashboard-text);
  background: var(--dashboard-content);
}
.dashboard-header, .dashboard-title-row, .dashboard-meta, .panel-heading, .workflow-row-head, .workflow-row-foot, .quick-link, .announcement-list li, .log-list li, .partial-error, .dashboard-error { display: flex; align-items: center; }
.dashboard-header { justify-content: space-between; gap: 28px; margin-bottom: 24px; }
.dashboard-eyebrow, .panel-kicker { color: var(--dashboard-muted); font-size: 10px; font-weight: 700; letter-spacing: 1.8px; text-transform: uppercase; }
.dashboard-title-row { gap: 12px; margin-top: 7px; }
.dashboard-title-row h1 { margin: 0; font-size: clamp(22px, 2vw, 30px); line-height: 1.2; letter-spacing: 0; }
.scope-badge { padding: 4px 9px; border: 1px solid color-mix(in srgb, var(--dashboard-primary) 35%, transparent); border-radius: 6px; color: var(--dashboard-primary); background: color-mix(in srgb, var(--dashboard-primary) 10%, transparent); font-size: 12px; white-space: nowrap; }
.dashboard-hint { margin: 8px 0 0; color: var(--dashboard-muted); font-size: 13px; }
.dashboard-meta { flex-wrap: wrap; justify-content: flex-end; gap: 14px; color: var(--dashboard-muted); font-size: 12px; }
.semester-meta { display: flex; flex-direction: column; gap: 3px; align-items: flex-end; }
.semester-meta strong { color: var(--dashboard-text); font-size: 14px; }
.meta-label { font-size: 11px; }
.updated-meta { white-space: nowrap; }
.icon-button, .text-button { border: 0; cursor: pointer; font: inherit; }
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border: 1px solid var(--dashboard-border); border-radius: 6px; color: var(--dashboard-muted); background: var(--dashboard-panel); transition: color .18s, border-color .18s, background .18s; }
.icon-button:hover:not(:disabled), .icon-button:focus-visible { border-color: var(--dashboard-primary); color: var(--dashboard-primary); }
.icon-button:disabled { cursor: wait; opacity: .65; }
.icon-button svg { width: 16px; height: 16px; }
.text-button { padding: 0; color: var(--dashboard-primary); background: transparent; font-size: 12px; font-weight: 600; }
.text-button:hover, .text-button:focus-visible { text-decoration: underline; }
.dashboard-error, .partial-error { gap: 10px; margin-bottom: 18px; padding: 12px 14px; border: 1px solid color-mix(in srgb, var(--dashboard-danger) 35%, var(--dashboard-border)); border-radius: 6px; color: var(--dashboard-danger); background: color-mix(in srgb, var(--dashboard-danger) 7%, var(--dashboard-panel)); }
.dashboard-error svg, .partial-error svg { width: 18px; height: 18px; flex-shrink: 0; }
.dashboard-error > div { display: flex; flex: 1; flex-direction: column; gap: 3px; }
.dashboard-error span, .partial-error span { color: var(--dashboard-muted); font-size: 12px; }
.partial-error { color: #b7791f; border-color: color-mix(in srgb, #d69e2e 35%, var(--dashboard-border)); background: color-mix(in srgb, #d69e2e 7%, var(--dashboard-panel)); }
.metric-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-bottom: 18px; }
.metric-card { position: relative; display: flex; align-items: center; min-height: 116px; gap: 12px; padding: 18px; overflow: hidden; border: 1px solid var(--dashboard-border); border-radius: 8px; color: var(--dashboard-text); background: var(--dashboard-panel); text-align: left; transition: border-color .18s, box-shadow .18s; }
.metric-card::before { position: absolute; inset: 0; content: ''; pointer-events: none; border-top: 2px solid var(--metric-color, var(--dashboard-primary)); opacity: .72; }
.metric-card:hover { border-color: color-mix(in srgb, var(--metric-color, var(--dashboard-primary)) 50%, var(--dashboard-border)); box-shadow: 0 5px 16px rgba(15, 23, 42, .07); }
.metric-card-primary { --metric-color: var(--dashboard-primary); }.metric-card-warning { --metric-color: #d69e2e; }.metric-card-danger { --metric-color: var(--dashboard-danger); }.metric-card-success { --metric-color: var(--dashboard-success); }
.metric-icon { display: inline-flex; flex: 0 0 34px; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 6px; color: var(--metric-color); background: color-mix(in srgb, var(--metric-color) 11%, transparent); }
.metric-icon svg { width: 18px; height: 18px; }
.metric-copy { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 3px; }
.metric-label { color: var(--dashboard-muted); font-size: 12px; }
.metric-copy strong { font-size: 28px; line-height: 1; }
.metric-copy small { overflow: hidden; color: var(--dashboard-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.dashboard-grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(250px, .85fr) minmax(250px, 1fr); gap: 14px; align-items: start; }
.dashboard-panel { min-width: 0; border: 1px solid var(--dashboard-border); border-radius: 8px; background: var(--dashboard-panel); }
.workflow-panel { grid-row: span 2; }
.panel-heading { justify-content: space-between; gap: 16px; padding: 17px 18px 13px; border-bottom: 1px solid var(--dashboard-border); }
.panel-heading h2 { margin: 5px 0 0; font-size: 16px; line-height: 1.2; }
.panel-summary { color: var(--dashboard-primary); font-size: 12px; font-weight: 700; }
.workflow-list { display: flex; flex-direction: column; gap: 15px; padding: 17px 18px 13px; }
.workflow-row-head, .workflow-row-foot { justify-content: space-between; gap: 10px; }
.workflow-row-head strong { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.workflow-row-head span, .workflow-row-foot { color: var(--dashboard-muted); font-size: 11px; }
.workflow-row-foot { margin-top: 5px; }.workflow-row-foot b { color: var(--dashboard-text); font-size: 11px; }
.progress-track { height: 5px; margin-top: 8px; overflow: hidden; border-radius: 3px; background: color-mix(in srgb, var(--dashboard-muted) 15%, transparent); }
.progress-value { display: block; height: 100%; border-radius: inherit; background: var(--dashboard-primary); }
.stage-legend { display: flex; flex-wrap: wrap; gap: 8px 12px; padding: 12px 18px 16px; border-top: 1px solid var(--dashboard-border); color: var(--dashboard-muted); font-size: 10px; }
.stage-legend span { display: inline-flex; align-items: center; gap: 4px; }.stage-legend i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }.legend-warning { color: #d69e2e; }.legend-primary { color: var(--dashboard-primary); }.legend-success { color: var(--dashboard-success); }.legend-info { color: var(--dashboard-muted); }
.quick-list { padding: 9px; }.quick-link { width: 100%; gap: 10px; padding: 10px 9px; border: 0; border-radius: 6px; color: var(--dashboard-text); background: transparent; cursor: pointer; text-align: left; transition: background .16s; }.quick-link:hover { background: color-mix(in srgb, var(--dashboard-primary) 7%, transparent); }.quick-link > span:nth-child(2) { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 3px; }.quick-link strong { font-size: 13px; }.quick-link small { color: var(--dashboard-muted); font-size: 11px; }.quick-link > svg { width: 14px; color: var(--dashboard-muted); }.quick-icon { display: inline-flex; flex: 0 0 30px; align-items: center; justify-content: center; width: 30px; height: 30px; border-radius: 6px; color: var(--dashboard-primary); background: color-mix(in srgb, var(--dashboard-primary) 10%, transparent); }.quick-icon svg { width: 16px; height: 16px; }.quick-note { display: flex; justify-content: space-between; gap: 8px; margin: 4px 18px 16px; padding-top: 12px; border-top: 1px solid var(--dashboard-border); color: var(--dashboard-muted); font-size: 11px; }
.announcement-list, .log-list { margin: 0; padding: 8px 18px 15px; list-style: none; }.announcement-list li { align-items: flex-start; gap: 9px; padding: 10px 0; border-bottom: 1px solid var(--dashboard-border); }.announcement-list li:last-child { border-bottom: 0; }.announcement-list li > div { display: grid; min-width: 0; flex: 1; grid-template-columns: 1fr auto; gap: 3px 8px; }.announcement-list strong { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }.announcement-list small { color: var(--dashboard-muted); font-size: 10px; }.announcement-list p { grid-column: 1 / -1; margin: 0; overflow: hidden; color: var(--dashboard-muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }.notice-dot { flex: 0 0 6px; width: 6px; height: 6px; margin-top: 5px; border-radius: 50%; background: var(--dashboard-primary); }.notice-dot.urgent { background: var(--dashboard-danger); }
.log-list { padding-top: 5px; }.log-list li { gap: 9px; padding: 10px 0; border-bottom: 1px solid var(--dashboard-border); }.log-list li:last-child { border-bottom: 0; }.log-list li > div { display: flex; min-width: 0; flex: 1; flex-direction: column; gap: 3px; }.log-list strong { font-size: 12px; }.log-list small, .log-list time { color: var(--dashboard-muted); font-size: 10px; }.log-list time { white-space: nowrap; }.log-dot { flex: 0 0 6px; width: 6px; height: 6px; border-radius: 50%; background: var(--dashboard-success); }
.panel-empty { display: flex; min-height: 142px; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 20px; color: var(--dashboard-muted); font-size: 12px; text-align: center; }.panel-empty svg { width: 24px; height: 24px; color: var(--dashboard-primary); }
.dashboard-skeleton { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }.skeleton-block, .skeleton-panel { border-radius: 8px; background: linear-gradient(90deg, color-mix(in srgb, var(--dashboard-muted) 8%, transparent), color-mix(in srgb, var(--dashboard-muted) 16%, transparent), color-mix(in srgb, var(--dashboard-muted) 8%, transparent)); background-size: 200% 100%; animation: shimmer 1.2s ease-in-out infinite; }.skeleton-block { height: 116px; }.skeleton-panel { grid-column: span 2; height: 360px; }
.icon-button:focus-visible, .text-button:focus-visible, .quick-link:focus-visible { outline: 2px solid var(--dashboard-primary); outline-offset: 2px; }
.spinning { animation: spin .9s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } } @keyframes shimmer { to { background-position: -200% 0; } }
@media (max-width: 1180px) { .admin-dashboard { padding-inline: 22px; }.metric-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }.dashboard-grid { grid-template-columns: minmax(0, 1.25fr) minmax(250px, .85fr); }.workflow-panel { grid-row: span 2; }.announcement-panel, .logs-panel { grid-column: 2; } }
@media (max-width: 860px) { .admin-dashboard { padding: 20px 16px 28px; }.dashboard-header { align-items: flex-start; flex-direction: column; }.dashboard-meta { justify-content: flex-start; }.semester-meta { align-items: flex-start; }.dashboard-grid { grid-template-columns: 1fr; }.workflow-panel, .announcement-panel, .logs-panel { grid-column: auto; grid-row: auto; }.dashboard-skeleton { grid-template-columns: repeat(2, 1fr); }.skeleton-panel { grid-column: span 2; } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; transition-duration: .01ms !important; } }
</style>
