<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { api } from '../services/apiClient'
import {
  DataAnalysis, OfficeBuilding, User, Tickets, Lock, Refresh, View, CircleCheck, WarningFilled,
} from '@element-plus/icons-vue'

const props = defineProps({ section: { type: String, default: 'dashboard' } })

const loading = ref(false)
const saving = ref(false)
const error = ref('')
const overview = ref(null)
const registry = ref({ instance_name: '', platform_domain: '', status: 'enabled' })
const accounts = ref([])
const accountPagination = ref({ page: 1, page_size: 20, total: 0 })
const auditRows = ref([])
const auditPagination = ref({ page: 1, page_size: 20, total: 0 })
const auditDetail = ref(null)
const schools = ref([])
const schoolPagination = ref({ page: 1, page_size: 20, total: 0 })
const deployments = ref({})
const schoolDraft = ref({ school_code: '', name: '' })
const confirmAction = ref(null)
const settings = ref({})
const draftRegistry = ref({})
const draftSettings = ref({})
const auditFilters = ref({ event_type: '', outcome: '', actor_role: '', request_id: '' })
const toast = ref('')

const sections = {
  dashboard: { title: '平台总览', subtitle: '当前实例运行状态、业务规模与安全信号' },
  registry: { title: '实例注册', subtitle: '维护当前实例的公开标识与运行状态' },
  accounts: { title: '平台账号', subtitle: '管理 super_admin 账号状态与登录会话' },
  audit: { title: '审计纠察', subtitle: '按请求、角色和结果追踪平台操作' },
  security: { title: '安全设置', subtitle: '调整可审计的非秘密平台运行策略' },
  schools: { title: '院校与部署', subtitle: '登记院校、查看状态并创建可追踪的部署作业' },
}
const currentSection = computed(() => sections[props.section] || sections.dashboard)
const roleCards = computed(() => overview.value?.users?.by_role || [])
const isBusy = computed(() => loading.value || saving.value)

function showToast(message) {
  toast.value = message
  window.setTimeout(() => { if (toast.value === message) toast.value = '' }, 3000)
}

function messageOf(errorValue, fallback) {
  return errorValue?.response?.data?.message || errorValue?.message || fallback
}

async function loadOverview() {
  const { data } = await api.get('/platform/overview')
  overview.value = data.data
}

async function loadRegistry() {
  const { data } = await api.get('/platform/registry')
  registry.value = data.data || registry.value
  draftRegistry.value = { ...registry.value }
}

async function loadAccounts() {
  const { data } = await api.get('/platform/accounts', { params: { page: accountPagination.value.page, page_size: accountPagination.value.page_size } })
  accounts.value = data.data || []
  accountPagination.value = data.pagination || accountPagination.value
}

async function loadAudit() {
  const params = { page: auditPagination.value.page, page_size: auditPagination.value.page_size }
  Object.entries(auditFilters.value).forEach(([key, value]) => { if (value) params[key] = value })
  const { data } = await api.get('/platform/audit', { params })
  auditRows.value = data.data || []
  auditPagination.value = data.pagination || auditPagination.value
}

async function loadSettings() {
  const { data } = await api.get('/platform/settings')
  settings.value = data.data || {}
  draftSettings.value = { ...settings.value }
}

async function loadSchools() {
  const { data } = await api.get('/platform/schools', { params: { page: schoolPagination.value.page, page_size: schoolPagination.value.page_size } })
  schools.value = data.data || []
  schoolPagination.value = data.pagination || schoolPagination.value
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    if (props.section === 'dashboard') await loadOverview()
    if (props.section === 'registry') await loadRegistry()
    if (props.section === 'accounts') await loadAccounts()
    if (props.section === 'audit') await loadAudit()
    if (props.section === 'security') await loadSettings()
    if (props.section === 'schools') await loadSchools()
  } catch (err) {
    error.value = messageOf(err, '平台数据加载失败，请稍后重试')
  } finally { loading.value = false }
}

async function saveRegistry() {
  saving.value = true
  try {
    const { data } = await api.put('/platform/registry', draftRegistry.value)
    registry.value = data.data
    draftRegistry.value = { ...registry.value }
    showToast('实例注册信息已保存')
  } catch (err) { error.value = messageOf(err, '实例信息保存失败') } finally { saving.value = false }
}

async function saveSettings() {
  saving.value = true
  try {
    const { data } = await api.put('/platform/settings', draftSettings.value)
    settings.value = data.data
    draftSettings.value = { ...settings.value }
    showToast('平台设置已保存')
  } catch (err) { error.value = messageOf(err, '平台设置保存失败') } finally { saving.value = false }
}

async function changeAccount(account) {
  const archived = !Boolean(account.is_archived)
  const confirmed = await askConfirm(`${archived ? '归档' : '恢复'}账号`, `对象：${account.student_id}\n影响：${archived ? '该账号立即失去平台访问权限' : '该账号恢复平台访问权限'}\n此操作会注销其现有会话。`)
  if (!confirmed) return
  try {
    await api.put(`/platform/accounts/${account.id}/status`, { archived })
    showToast(archived ? '账号已归档' : '账号已恢复')
    await loadAccounts()
  } catch (err) { error.value = messageOf(err, '账号状态更新失败') }
}

async function revokeSessions(account) {
  const confirmed = await askConfirm('注销全部会话', `对象：${account.student_id}\n影响：该账号当前所有会话立即失效。`)
  if (!confirmed) return
  try {
    await api.post(`/platform/accounts/${account.id}/revoke-sessions`)
    showToast('会话已注销')
  } catch (err) { error.value = messageOf(err, '会话注销失败') }
}

function askConfirm(title, detail) {
  return new Promise((resolve) => { confirmAction.value = { title, detail, resolve } })
}

function closeConfirm(result) {
  const action = confirmAction.value
  confirmAction.value = null
  action?.resolve(Boolean(result))
}

async function createSchool() {
  saving.value = true
  try {
    await api.post('/platform/schools', schoolDraft.value)
    schoolDraft.value = { school_code: '', name: '' }
    showToast('院校草稿已创建')
    await loadSchools()
  } catch (err) { error.value = messageOf(err, '院校创建失败') } finally { saving.value = false }
}

async function createDeployment(school) {
  const confirmed = await askConfirm('创建部署作业', `对象：${school.name}（${school.school_code}）\n影响：创建可追踪作业，当前只进入队列，不会在浏览器请求中执行远程命令。`)
  if (!confirmed) return
  saving.value = true
  try {
    const { data } = await api.post(`/platform/schools/${school.id}/deployments`, { school_id: school.school_id, requested_version: school.current_version || 'dry-run' }, { headers: { 'Idempotency-Key': `ui-${school.school_id}-${Date.now()}` } })
    deployments.value[school.id] = data.data
    showToast('部署作业已进入队列')
  } catch (err) { error.value = messageOf(err, '部署作业创建失败') } finally { saving.value = false }
}

async function inspectAudit(row) {
  try {
    const { data } = await api.get(`/platform/audit/${row.id}`)
    auditDetail.value = data.data
  } catch (err) { error.value = messageOf(err, '审计详情加载失败') }
}

function formatValue(value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value, null, 2)
  return String(value)
}

function formatTime(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—'
}

function statusLabel(status) {
  return { enabled: '运行中', maintenance: '维护中', readonly: '只读', archived: '已归档' }[status] || status
}

watch(() => props.section, load)
onMounted(load)
</script>

<template>
  <main class="platform-dashboard" aria-labelledby="platform-title">
    <header class="platform-header">
      <div>
        <div class="platform-eyebrow">PLATFORM CONTROL</div>
        <h1 id="platform-title">{{ currentSection.title }}</h1>
        <p>{{ currentSection.subtitle }}</p>
      </div>
      <button class="platform-icon-button" type="button" aria-label="刷新平台数据" title="刷新" :disabled="isBusy" @click="load">
        <Refresh :class="{ spin: loading }" aria-hidden="true" />
      </button>
    </header>

    <div v-if="error" class="platform-alert" role="alert"><WarningFilled aria-hidden="true" /><span>{{ error }}</span><button type="button" @click="load">重试</button></div>
    <div v-if="toast" class="platform-toast" role="status"><CircleCheck aria-hidden="true" />{{ toast }}</div>
    <div v-if="loading" class="platform-loading" aria-live="polite">正在加载平台数据…</div>

    <section v-else-if="props.section === 'dashboard'" class="platform-section">
      <div class="platform-kpis">
        <article class="platform-kpi"><span>活跃用户</span><strong>{{ overview?.users?.active ?? '—' }}</strong><small>总用户 {{ overview?.users?.total ?? '—' }}</small></article>
        <article class="platform-kpi"><span>学院数量</span><strong>{{ overview?.colleges?.total ?? '—' }}</strong><small>当前实例</small></article>
        <article class="platform-kpi"><span>活跃学期</span><strong>{{ overview?.semesters?.active ?? '—' }}</strong><small>共 {{ overview?.semesters?.total ?? '—' }} 个学期</small></article>
        <article class="platform-kpi platform-kpi--danger"><span>24 小时安全事件</span><strong>{{ overview?.audit?.failures ?? '—' }}</strong><small>拒绝 {{ overview?.audit?.denied ?? '—' }} · 总计 {{ overview?.audit?.last24h ?? '—' }}</small></article>
      </div>
      <div class="platform-grid">
        <section class="platform-panel"><div class="platform-panel-title"><DataAnalysis aria-hidden="true" /><h2>业务规模</h2></div><dl class="platform-dl"><div><dt>申报总量</dt><dd>{{ overview?.applications?.total ?? '—' }}</dd></div><div><dt>待审核</dt><dd>{{ overview?.applications?.pending ?? '—' }}</dd></div><div><dt>已通过</dt><dd>{{ overview?.applications?.approved ?? '—' }}</dd></div><div><dt>申诉中</dt><dd>{{ overview?.applications?.appealing ?? '—' }}</dd></div></dl></section>
        <section class="platform-panel"><div class="platform-panel-title"><User aria-hidden="true" /><h2>角色分布</h2></div><div class="platform-role-list"><div v-for="role in roleCards" :key="role.role" class="platform-role-row"><span>{{ role.role }}</span><strong>{{ role.count }}</strong></div><div v-if="!roleCards.length" class="platform-empty">暂无角色统计</div></div></section>
      </div>
    </section>

    <section v-else-if="props.section === 'registry'" class="platform-section">
      <div class="platform-panel platform-form-panel"><div class="platform-panel-title"><OfficeBuilding aria-hidden="true" /><h2>当前实例注册信息</h2></div><p class="platform-note">当前版本管理的是单实例元数据；院校拆库注册表将在数据平面迁移后接入。</p><label>实例名称<input v-model="draftRegistry.instance_name" maxlength="120" /></label><label>平台域名<input v-model="draftRegistry.platform_domain" maxlength="255" /></label><label>运行状态<select v-model="draftRegistry.status"><option value="enabled">运行中</option><option value="maintenance">维护中</option><option value="readonly">只读</option><option value="archived">已归档</option></select></label><div class="platform-form-actions"><button class="platform-primary" type="button" :disabled="saving" @click="saveRegistry">保存注册信息</button><span>当前状态：{{ statusLabel(registry.status) }} · 更新时间 {{ formatTime(registry.updated_at) }}</span></div></div>
    </section>

    <section v-else-if="props.section === 'accounts'" class="platform-section"><div class="platform-panel"><div class="platform-panel-title"><User aria-hidden="true" /><h2>平台账号</h2></div><div class="platform-table-wrap"><table class="platform-table"><thead><tr><th>账号</th><th>姓名</th><th>首次登录</th><th>状态</th><th>创建时间</th><th>操作</th></tr></thead><tbody><tr v-for="account in accounts" :key="account.id"><td><strong>{{ account.student_id }}</strong></td><td>{{ account.name }}</td><td>{{ account.is_first_login ? '待改密' : '已完成' }}</td><td><span :class="['platform-status', account.is_archived ? 'is-muted' : 'is-good']">{{ account.is_archived ? '已归档' : '正常' }}</span></td><td>{{ formatTime(account.created_at) }}</td><td class="platform-actions"><button type="button" @click="changeAccount(account)">{{ account.is_archived ? '恢复' : '归档' }}</button><button type="button" @click="revokeSessions(account)">注销会话</button></td></tr><tr v-if="!accounts.length"><td colspan="6" class="platform-empty">暂无平台账号</td></tr></tbody></table></div></div></section>

    <section v-else-if="props.section === 'audit'" class="platform-section"><div class="platform-panel"><div class="platform-panel-title"><Tickets aria-hidden="true" /><h2>审计事件</h2></div><div class="platform-filters"><label>事件类型<input v-model="auditFilters.event_type" placeholder="如 platform.settings.updated" /></label><label>结果<select v-model="auditFilters.outcome"><option value="">全部</option><option value="success">成功</option><option value="denied">拒绝</option><option value="failure">失败</option></select></label><label>请求 ID<input v-model="auditFilters.request_id" /></label><button class="platform-primary" type="button" @click="auditPagination.page = 1; loadAudit()">查询</button></div><div class="platform-table-wrap"><table class="platform-table"><thead><tr><th>时间</th><th>事件</th><th>角色</th><th>结果</th><th>目标</th><th>请求 ID</th><th></th></tr></thead><tbody><tr v-for="row in auditRows" :key="row.id"><td>{{ formatTime(row.created_at) }}</td><td>{{ row.event_type }}</td><td>{{ row.actor_role || '—' }}</td><td><span :class="['platform-status', row.outcome === 'success' ? 'is-good' : 'is-danger']">{{ row.outcome }}</span></td><td>{{ row.target_type || '—' }} {{ row.target_id || '' }}</td><td class="platform-mono">{{ row.request_id }}</td><td><button class="platform-link-button" type="button" title="查看详情" @click="inspectAudit(row)"><View aria-hidden="true" />详情</button></td></tr><tr v-if="!auditRows.length"><td colspan="7" class="platform-empty">暂无匹配审计事件</td></tr></tbody></table></div></div><div v-if="auditDetail" class="platform-panel platform-detail-panel"><div class="platform-panel-title"><Tickets aria-hidden="true" /><h2>事件详情 #{{ auditDetail.id }}</h2><button class="platform-close" type="button" aria-label="关闭详情" @click="auditDetail = null">×</button></div><dl class="platform-detail-grid"><div><dt>事件</dt><dd>{{ auditDetail.event_type }}</dd></div><div><dt>操作者</dt><dd>{{ auditDetail.actor_role || '—' }} / {{ auditDetail.actor_id || '—' }}</dd></div><div><dt>请求 ID</dt><dd class="platform-mono">{{ auditDetail.request_id }}</dd></div><div><dt>来源 IP</dt><dd>{{ auditDetail.ip || '—' }}</dd></div><div><dt>User-Agent</dt><dd>{{ auditDetail.user_agent || '—' }}</dd></div><div><dt>失败原因</dt><dd>{{ auditDetail.failure_reason || '—' }}</dd></div></dl><div class="platform-json"><strong>操作前</strong><pre>{{ formatValue(auditDetail.before_state) }}</pre><strong>操作后</strong><pre>{{ formatValue(auditDetail.after_state) }}</pre><strong>附加信息</strong><pre>{{ formatValue(auditDetail.metadata) }}</pre></div></div></section>

    <section v-else-if="props.section === 'security'" class="platform-section"><div class="platform-panel platform-form-panel"><div class="platform-panel-title"><Lock aria-hidden="true" /><h2>非秘密安全策略</h2></div><p class="platform-note">敏感密钥由服务器环境管理，本页面只调整可审计的运行策略。</p><label class="platform-check"><input v-model="draftSettings.maintenance_mode" type="checkbox" />启用平台维护模式</label><label>默认会话时长（小时）<input v-model.number="draftSettings.default_session_hours" type="number" min="1" max="720" /></label><label>登录失败窗口（分钟）<input v-model.number="draftSettings.login_failure_window_minutes" type="number" min="1" max="1440" /></label><label>审计保留天数<input v-model.number="draftSettings.audit_retention_days" type="number" min="1" max="3650" /></label><label>上传上限（字节）<input v-model.number="draftSettings.upload_max_bytes" type="number" min="1024" max="1073741824" /></label><div class="platform-form-actions"><button class="platform-primary" type="button" :disabled="saving" @click="saveSettings">保存安全设置</button><span>最后保存值从服务器读取，修改会写入审计。</span></div></div></section>
    <section v-else-if="props.section === 'schools'" class="platform-section">
      <div class="platform-grid"><section class="platform-panel platform-form-panel"><div class="platform-panel-title"><OfficeBuilding aria-hidden="true" /><h2>登记院校草稿</h2></div><p class="platform-note">首轮只创建控制面草稿；远程连接和真实部署必须经过后端作业状态机。</p><label>院校编码<input v-model="schoolDraft.school_code" maxlength="64" autocomplete="off" /></label><label>院校名称<input v-model="schoolDraft.name" maxlength="160" autocomplete="off" /></label><button class="platform-primary" type="button" :disabled="saving || !schoolDraft.school_code || !schoolDraft.name" @click="createSchool">创建院校草稿</button></section><section class="platform-panel"><div class="platform-panel-title"><DataAnalysis aria-hidden="true" /><h2>本次作业</h2></div><p class="platform-note">部署状态通过作业事件追踪，刷新不会重复创建。</p><div v-if="!Object.keys(deployments).length" class="platform-empty">暂无本次会话创建的作业</div><div v-for="job in deployments" :key="job.id" class="platform-role-row"><span>#{{ job.id }} · {{ job.school_id }}</span><strong>{{ job.status }}</strong></div></section></div>
      <section class="platform-panel platform-school-list"><div class="platform-panel-title"><OfficeBuilding aria-hidden="true" /><h2>院校注册表</h2></div><div class="platform-table-wrap"><table class="platform-table"><thead><tr><th>编码</th><th>名称</th><th>实例 ID</th><th>状态</th><th>健康</th><th>操作</th></tr></thead><tbody><tr v-for="school in schools" :key="school.id"><td class="platform-mono">{{ school.school_code }}</td><td>{{ school.name }}</td><td class="platform-mono">{{ school.instance_id }}</td><td><span class="platform-status is-muted">{{ school.status }}</span></td><td>{{ school.health_status }}</td><td><button class="platform-actions-button" type="button" @click="createDeployment(school)">创建 dry-run 作业</button></td></tr><tr v-if="!schools.length"><td colspan="6" class="platform-empty">暂无院校草稿</td></tr></tbody></table></div></section>
    </section>
  </main>
  <div v-if="confirmAction" class="platform-modal-backdrop" role="presentation" @click.self="closeConfirm(false)"><section class="platform-modal" role="dialog" aria-modal="true" aria-labelledby="platform-confirm-title"><h2 id="platform-confirm-title">{{ confirmAction.title }}</h2><p class="platform-confirm-detail">{{ confirmAction.detail }}</p><div class="platform-form-actions"><button type="button" class="platform-secondary" @click="closeConfirm(false)">取消</button><button type="button" class="platform-primary" @click="closeConfirm(true)">确认继续</button></div></section></div>
</template>

<style scoped>
.platform-dashboard { --p-bg: var(--admin-content, #f5f7fa); --p-panel: var(--admin-panel, #fff); --p-text: var(--admin-text, #1f2937); --p-muted: var(--admin-muted, #64748b); --p-border: var(--admin-border, #e5e7eb); --p-primary: var(--admin-primary, #1677ff); --p-danger: #d9485f; min-height: 100%; padding: 30px clamp(20px, 4vw, 48px) 48px; background: var(--p-bg); color: var(--p-text); }
.platform-header { display:flex; align-items:flex-start; justify-content:space-between; gap:20px; margin-bottom:26px; }.platform-eyebrow { color:var(--p-primary); font-size:11px; font-weight:700; letter-spacing:.12em; }.platform-header h1 { margin:6px 0 4px; font-size:28px; line-height:1.2; }.platform-header p { color:var(--p-muted); margin:0; }.platform-icon-button,.platform-close { display:inline-flex; align-items:center; justify-content:center; width:44px; height:44px; border:1px solid var(--p-border); background:var(--p-panel); color:var(--p-text); cursor:pointer; border-radius:7px; }.platform-icon-button svg { width:20px; height:20px; flex:0 0 20px; }.platform-close svg { width:16px; height:16px; flex:0 0 16px; }.platform-icon-button:hover,.platform-actions button:hover,.platform-link-button:hover { color:var(--p-primary); border-color:var(--p-primary); }.spin { animation: platform-spin .8s linear infinite; }@keyframes platform-spin { to { transform:rotate(360deg); } }
.platform-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:14px; margin-bottom:16px; }.platform-kpi,.platform-panel { background:var(--p-panel); border:1px solid var(--p-border); border-radius:8px; }.platform-kpi { padding:18px 20px; }.platform-kpi span,.platform-kpi small { display:block; color:var(--p-muted); }.platform-kpi strong { display:block; font-size:30px; margin:6px 0; }.platform-kpi--danger strong { color:var(--p-danger); }.platform-grid { display:grid; grid-template-columns:1.2fr .8fr; gap:16px; }.platform-panel { padding:20px; }.platform-panel-title { display:flex; align-items:center; gap:9px; margin-bottom:18px; }.platform-panel-title h2 { font-size:16px; margin:0; }.platform-panel-title svg { width:18px; height:18px; flex:0 0 18px; color:var(--p-primary); }.platform-dl { display:grid; grid-template-columns:repeat(2,1fr); gap:12px; }.platform-dl div { border-top:1px solid var(--p-border); padding-top:12px; }.platform-dl dt { color:var(--p-muted); font-size:13px; }.platform-dl dd { margin:2px 0 0; font-size:24px; font-weight:700; }.platform-role-list { display:grid; gap:10px; }.platform-role-row { display:flex; justify-content:space-between; padding:11px 12px; background:color-mix(in srgb,var(--p-bg) 70%, transparent); }.platform-role-row strong { color:var(--p-primary); }.platform-empty { text-align:center; color:var(--p-muted); padding:30px 16px; }.platform-alert,.platform-toast { display:flex; align-items:center; gap:10px; padding:12px 14px; margin-bottom:16px; border:1px solid #f0b7c0; background:#fff3f4; color:#9b2639; border-radius:7px; }.platform-alert svg,.platform-toast svg { width:18px; height:18px; flex:0 0 18px; }.platform-alert button { margin-left:auto; border:0; background:transparent; color:inherit; cursor:pointer; text-decoration:underline; }.platform-toast { position:fixed; right:24px; top:78px; z-index:4; border-color:#b7dfca; background:#effaf3; color:#1f7548; box-shadow:0 10px 28px rgba(0,0,0,.12); }.platform-loading { padding:70px; text-align:center; color:var(--p-muted); }.platform-note { color:var(--p-muted); margin:0 0 20px; }.platform-form-panel { max-width:720px; }.platform-form-panel label,.platform-filters label { display:flex; flex-direction:column; gap:6px; color:var(--p-muted); font-size:13px; margin:0 0 16px; }.platform-form-panel input,.platform-form-panel select,.platform-filters input,.platform-filters select { min-height:42px; padding:0 12px; color:var(--p-text); background:var(--p-panel); border:1px solid var(--p-border); border-radius:6px; font:inherit; font:inherit; }.platform-form-panel input:focus,.platform-form-panel select:focus,.platform-filters input:focus,.platform-filters select:focus { outline:3px solid color-mix(in srgb,var(--p-primary) 35%, transparent); outline-offset:1px; }.platform-check { flex-direction:row!important; align-items:center; color:var(--p-text)!important; }.platform-check input { min-height:auto; width:18px; height:18px; }.platform-form-actions { display:flex; align-items:center; gap:14px; margin-top:20px; color:var(--p-muted); font-size:12px; }.platform-primary { min-height:42px; border:1px solid var(--p-primary); padding:0 18px; background:var(--p-primary); color:#fff; border-radius:6px; cursor:pointer; font-weight:600; }.platform-primary:disabled { opacity:.55; cursor:wait; }.platform-table-wrap { overflow-x:auto; }.platform-table { width:100%; min-width:760px; border-collapse:collapse; }.platform-table th,.platform-table td { padding:13px 12px; border-top:1px solid var(--p-border); text-align:left; white-space:nowrap; }.platform-table th { color:var(--p-muted); font-size:12px; font-weight:600; }.platform-actions { display:flex; gap:8px; }.platform-actions button,.platform-link-button { min-height:34px; border:1px solid var(--p-border); padding:0 10px; background:transparent; color:var(--p-text); border-radius:5px; cursor:pointer; }.platform-link-button { display:inline-flex; align-items:center; gap:5px; }.platform-link-button svg { width:14px; height:14px; flex:0 0 14px; }.platform-status { display:inline-flex; padding:3px 8px; border-radius:999px; font-size:12px; }.is-good { color:#197247; background:#e8f6ee; }.is-danger { color:#a52b40; background:#fff0f2; }.is-muted { color:var(--p-muted); background:var(--p-bg); }.platform-mono { max-width:190px; overflow:hidden; text-overflow:ellipsis; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:12px; }.platform-filters { display:grid; grid-template-columns:1.2fr .7fr 1.2fr auto; align-items:end; gap:10px; margin-bottom:16px; }.platform-filters label { margin:0; }.platform-detail-panel { margin-top:16px; }.platform-detail-panel .platform-close { margin-left:auto; width:34px; height:34px; }.platform-detail-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; }.platform-detail-grid dt { color:var(--p-muted); font-size:12px; }.platform-detail-grid dd { margin:3px 0 0; overflow-wrap:anywhere; }.platform-json { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; margin-top:18px; }.platform-json pre { min-height:90px; margin:6px 0 0; padding:10px; overflow:auto; white-space:pre-wrap; background:var(--p-bg); border:1px solid var(--p-border); font-size:12px; }
 .platform-school-list { margin-top:16px; }.platform-actions-button,.platform-secondary { min-height:38px; border:1px solid var(--p-border); padding:0 12px; background:var(--p-panel); color:var(--p-text); border-radius:6px; cursor:pointer; }.platform-actions-button:hover,.platform-secondary:hover { border-color:var(--p-primary); color:var(--p-primary); }.platform-modal-backdrop { position:fixed; inset:0; z-index:20; display:grid; place-items:center; padding:20px; background:rgba(15,23,42,.42); }.platform-modal { width:min(520px,100%); padding:24px; border:1px solid var(--p-border); border-radius:10px; background:var(--p-panel); box-shadow:0 22px 60px rgba(15,23,42,.25); }.platform-modal h2 { margin:0 0 12px; font-size:20px; }.platform-confirm-detail { white-space:pre-line; line-height:1.7; color:var(--p-muted); }
@media (max-width: 1000px) { .platform-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); }.platform-grid,.platform-json { grid-template-columns:1fr; }.platform-detail-grid { grid-template-columns:repeat(2,1fr); } }
@media (max-width: 680px) { .platform-dashboard { padding:22px 16px 32px; }.platform-header h1 { font-size:24px; }.platform-kpis { grid-template-columns:1fr; }.platform-filters { grid-template-columns:1fr; }.platform-detail-grid { grid-template-columns:1fr; }.platform-form-actions { align-items:flex-start; flex-direction:column; } }
@media (prefers-reduced-motion: reduce) { .spin { animation:none; } }
</style>
