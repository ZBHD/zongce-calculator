<script setup>
import { ref, computed, onMounted, inject } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { formatAnnouncementTargetRole, getAnnouncementTargetOptions, shouldLockAnnouncementClass } from '../utils/announcementScope'
import { readStoredUser } from '../utils/safeUser'
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()
const router = useRouter()
const auditInitTab = inject('auditInitTab', ref('pending'))

function goAudit(tab) {
  auditInitTab.value = tab
  router.push('/committee/audit')
}

const semName = ref('')
const semId = ref(null)
const wf = ref(null)
const allApps = ref([])
const loading = ref(false)
const adminStats = ref({ pending: 0, appealing: 0, reviewed: 0, total: 0 })

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '已提交给辅导员',
  counselor_confirmed: '辅导员已确认',
  college_submitted: '院已提交',
  finalized: '已完成',
}

// 日历
const calendarMonth = ref(new Date())
const calendarData = computed(() => {
  const map = {}
  for (const app of allApps.value) {
    if (!app.reviewed_at) continue
    const day = app.reviewed_at.slice(0, 10)
    map[day] = (map[day] || 0) + 1
  }
  return map
})
const calendarDays = computed(() => {
  const d = calendarMonth.value
  const year = d.getFullYear()
  const month = d.getMonth()
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const days = []
  for (let i = 0; i < firstDay; i++) days.push(null)
  for (let i = 1; i <= daysInMonth; i++) {
    const key = `${year}-${String(month + 1).padStart(2,'0')}-${String(i).padStart(2,'0')}`
    days.push({ date: i, key, count: calendarData.value[key] || 0 })
  }
  return days
})
const calendarTitle = computed(() => {
  const d = calendarMonth.value
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`
})
function prevMonth() {
  const d = calendarMonth.value
  calendarMonth.value = new Date(d.getFullYear(), d.getMonth() - 1, 1)
}
function nextMonth() {
  const d = calendarMonth.value
  calendarMonth.value = new Date(d.getFullYear(), d.getMonth() + 1, 1)
}

// 公告
const announcements = ref([])
const annDialogVisible = ref(false)
const emptyAnnouncementForm = () => ({ title: '', content: '', priority: 'normal', starts_at: '', expires_at: '', target_role: 'all', target_class: '' })
const annForm = ref(emptyAnnouncementForm())
const annSaving = ref(false)
const classList = ref([])
const announcementTargetOptions = computed(() => getAnnouncementTargetOptions(user.role))
const lockAnnouncementClass = computed(() => shouldLockAnnouncementClass(user.role))

async function fetchAnnouncements() {
  try {
    const params = new URLSearchParams()
    if (user.role) params.set('role', user.role)
    if (user.class_name) params.set('class', user.class_name)
    if (user.college_id) params.set('college_id', user.college_id)
    if (user.id) params.set('user_id', user.id)
    const [visibleRes, allRes] = await Promise.all([
      axios.get(`${API}/announcements?${params.toString()}`, { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/announcements/all`, { headers: { Authorization: `Bearer ${token()}` } })
    ])
    if (allRes.data.success) {
      const visibleIds = new Set((visibleRes.data.data || []).map(item => item.id))
      announcements.value = (allRes.data.data || []).filter(item => visibleIds.has(item.id))
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}
async function fetchClassList() {
  try {
    const { data } = await axios.get(`${API}/users/classes`, { headers: { Authorization: `Bearer ${token()}` } })
    classList.value = data.data || data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}
function closeAnnouncementDialog() {
  annDialogVisible.value = false
  annForm.value = emptyAnnouncementForm()
}

async function createAnnouncement() {
  const title = annForm.value.title.trim()
  const content = annForm.value.content.trim()
  if (!title || !content) return
  annSaving.value = true
  try {
    await axios.post(`${API}/announcements`, {
      title,
      content,
      priority: annForm.value.priority,
      starts_at: annForm.value.starts_at || null,
      expires_at: annForm.value.expires_at || null,
      target_role: annForm.value.target_role || 'all',
      target_class: annForm.value.target_class || null
    }, { headers: { Authorization: `Bearer ${token()}` } })
    closeAnnouncementDialog()
    await fetchAnnouncements()
  } catch (e) {
    const { ElMessage } = await import('element-plus')
    ElMessage.error(e.response?.data?.message || '发布失败')
  } finally { annSaving.value = false }
}
async function deleteAnnouncement(id) {
  try {
    await axios.delete(`${API}/announcements/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
    await fetchAnnouncements()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function fetchData() {
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: {} }))
    const sem = semRes.data?.data
    semName.value = sem?.name || ''
    semId.value = sem?.id
    if (!semId.value || !user.class_name) return
    const [wfRes, appRes] = await Promise.all([
      axios.get(`${API}/workflow/status?semester_id=${semId.value}&class_name=${encodeURIComponent(user.class_name)}`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: {} })),
      axios.get(`${API}/applications?semester_id=${semId.value}`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: { data: [] } }))
    ])
    wf.value = wfRes.data.data || null
    const apps = appRes.data.data || []
    allApps.value = apps
    const pending = apps.filter(a => a.status === 'pending').length
    const appealing = apps.filter(a => a.status === 'appealing').length
    const reviewed = apps.filter(a => a.status === 'approved' || a.status === 'rejected').length
    adminStats.value = { pending, appealing, reviewed, total: apps.length }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  finally { loading.value = false }
}

onMounted(() => { fetchData(); fetchAnnouncements(); fetchClassList() })
</script>

<template>
  <div class="cmh-page">
    <!-- 顶部信息栏 -->
    <div class="cmh-banner">
      <div class="cmh-banner-left">
        <div class="ah-eyebrow">CLASS COMMITTEE · DASHBOARD</div>
        <h1 class="ah-title">{{ user.class_name || '班委工作台' }}</h1>
        <div class="cmh-sem" v-if="semName">当前学期：<strong>{{ semName }}</strong></div>
      </div>
      <div class="cmh-banner-right">
        <div class="ah-total-block" v-if="wf">
          <span class="cmh-stage-label">当前阶段</span>
          <span class="cmh-stage-val" :class="'stage-' + wf.stage">{{ stageLabel[wf.stage] || wf.stage }}</span>
        </div>
        <div class="ah-total-block">
          <span class="ah-total-num">{{ adminStats.total }}</span>
          <span class="ah-total-label">本学期申请总量</span>
        </div>
      </div>
    </div>
    <div class="cmh-banner-rule"></div>

    <!-- 退回提示 -->
    <div class="cmh-alert" v-if="wf?.returned_to === 'class' && wf?.return_reason">
      <span class="cmh-alert-icon">⚠</span>
      <div>
        <div class="cmh-alert-title">材料已被退回，请修改后重新提交</div>
        <div class="cmh-alert-reason">{{ wf.return_reason }}</div>
      </div>
    </div>

    <div v-if="loading" class="cmh-loading">加载中…</div>
    <template v-else>
      <div class="cmh-main">

        <!-- 左列：申请统计 -->
        <div class="cmh-col cmh-col-stats">
          <div class="ah-section-label">申请统计</div>
          <div class="ah-stat-cards-new">
            <div class="ah-scard" @click="goAudit('pending')">
              <div class="ah-scard-accent" style="background:#D97706"></div>
              <div class="ah-scard-body">
                <div class="ah-scard-main">
                  <div class="ah-scard-left">
                    <span class="ah-scard-tag" style="background:#FEF3C7;color:#92400E">待审核</span>
                    <div class="ah-scard-num" style="color:#D97706">{{ adminStats.pending }}</div>
                    <div class="ah-scard-bar"><div class="ah-scard-fill" :style="{'--progress': adminStats.total ? Math.min(adminStats.pending/adminStats.total*100,100)+'%':'0%',background:'#D97706'}"></div></div>
                  </div>
                  <span class="ah-scard-pct" style="color:#D97706">{{ adminStats.total ? Math.round(adminStats.pending/adminStats.total*100) : 0 }}%</span>
                </div>
              </div>
            </div>
            <div class="ah-scard" @click="goAudit('appealing')">
              <div class="ah-scard-accent" style="background:#C8392B"></div>
              <div class="ah-scard-body">
                <div class="ah-scard-main">
                  <div class="ah-scard-left">
                    <span class="ah-scard-tag" style="background:#FEE2E2;color:#991B1B">申诉中</span>
                    <div class="ah-scard-num" style="color:#C8392B">{{ adminStats.appealing }}</div>
                    <div class="ah-scard-bar"><div class="ah-scard-fill" :style="{'--progress': adminStats.total ? Math.min(adminStats.appealing/adminStats.total*100,100)+'%':'0%',background:'#C8392B'}"></div></div>
                  </div>
                  <span class="ah-scard-pct" style="color:#C8392B">{{ adminStats.total ? Math.round(adminStats.appealing/adminStats.total*100) : 0 }}%</span>
                </div>
              </div>
            </div>
            <div class="ah-scard" @click="goAudit('reviewed')">
              <div class="ah-scard-accent" style="background:#2E7D52"></div>
              <div class="ah-scard-body">
                <div class="ah-scard-main">
                  <div class="ah-scard-left">
                    <span class="ah-scard-tag" style="background:#D1FAE5;color:#065F46">已审批</span>
                    <div class="ah-scard-num" style="color:#2E7D52">{{ adminStats.reviewed }}</div>
                    <div class="ah-scard-bar"><div class="ah-scard-fill" :style="{'--progress': adminStats.total ? Math.min(adminStats.reviewed/adminStats.total*100,100)+'%':'0%',background:'#2E7D52'}"></div></div>
                  </div>
                  <span class="ah-scard-pct" style="color:#2E7D52">{{ adminStats.total ? Math.round(adminStats.reviewed/adminStats.total*100) : 0 }}%</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 中列：审核日历 -->
        <div class="cmh-col cmh-col-calendar">
          <div class="ah-section-label">审核日历</div>
          <div class="ah-card-wrap">
            <div class="ah-cal-header">
              <button class="ah-cal-btn" @click="prevMonth">‹</button>
              <span class="ah-cal-month">{{ calendarTitle }}</span>
              <button class="ah-cal-btn" @click="nextMonth">›</button>
            </div>
            <div class="ah-panel-sub">颜色深浅反映当日审核量</div>
            <div class="ah-panel-divider"></div>
            <div class="ah-calendar">
              <div class="ah-cal-weekdays">
                <span v-for="w in ['日','一','二','三','四','五','六']" :key="w">{{ w }}</span>
              </div>
              <div class="ah-cal-grid">
                <div
                  v-for="(day, idx) in calendarDays"
                  :key="idx"
                  class="ah-cal-cell"
                  :class="{
                    empty: !day,
                    'has-1': day && day.count === 1,
                    'has-2': day && day.count === 2,
                    'has-3': day && day.count >= 3 && day.count <= 5,
                    'has-many': day && day.count > 5,
                  }"
                  :data-count="day && day.count > 0 ? day.count + '条审批' : ''"
                >
                  <span v-if="day" class="ah-cal-date">{{ day.date }}</span>
                  <span v-if="day" class="ah-cal-count">{{ day.count > 0 ? day.count + '条' : '' }}</span>
                </div>
              </div>
              <div class="ah-cal-legend">
                <span>少</span>
                <span class="ah-leg-1"></span>
                <span class="ah-leg-2"></span>
                <span class="ah-leg-3"></span>
                <span class="ah-leg-4"></span>
                <span>多</span>
              </div>
            </div>
          </div>
        </div>

        <!-- 右列：公告管理 -->
        <div class="cmh-col cmh-col-ann">
          <div class="ah-ann-header">
            <div class="ah-section-label" style="margin-bottom:0">公告管理</div>
            <button class="ah-ann-publish-btn" @click="annDialogVisible = true">＋ 发布公告</button>
          </div>
          <div class="ah-ann-list-wrap">
            <div v-if="announcements.length === 0" class="ah-ann-empty">暂无公告记录</div>
            <div
              v-for="(ann, i) in announcements"
              :key="ann.id"
              class="ah-ann-item-new"
              :class="ann.priority === 'urgent' ? 'ann-item-urgent' : ''"
              :style="{ animationDelay: (0.08 + i * 0.06) + 's' }"
            >
              <div class="ah-ann-item-left">
                <div class="ah-ann-priority-bar" :style="{background: ann.priority === 'urgent' ? '#C8392B' : '#6B7280'}"></div>
              </div>
              <div class="ah-ann-item-body">
                <div class="ah-ann-item-top">
                  <span class="ah-ann-badge" :class="ann.priority === 'urgent' ? 'badge-urgent' : 'badge-normal'">{{ ann.priority === 'urgent' ? '紧急' : '普通' }}</span>
                  <span class="ah-ann-title-text">{{ ann.title }}</span>
                  <button class="ah-ann-del" @click="deleteAnnouncement(ann.id)">✕</button>
                </div>
                <div class="ah-ann-content">{{ ann.content }}</div>
                <div class="ah-ann-meta">
                  <span v-if="ann.target_role && ann.target_role !== 'all'">{{ formatAnnouncementTargetRole(ann.target_role) }}</span>
                  <span v-if="ann.target_class"> · {{ ann.target_class }}</span>
                  <span v-if="ann.expires_at"> · 至 {{ ann.expires_at.slice(0,10) }}</span>
                  <span v-else> · 长期</span>
                  <span v-if="ann.creator_name"> · by {{ ann.creator_name }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>
    </template>

    <!-- 发布公告弹窗 -->
    <div v-if="annDialogVisible" class="ann-overlay" @click.self="closeAnnouncementDialog()">
      <div class="ann-modal">
        <div class="ann-modal-head">
          <span class="ann-modal-title">发布公告</span>
          <button class="ann-modal-close" @click="closeAnnouncementDialog()">✕</button>
        </div>
        <div class="ann-modal-body">
          <div class="ann-field">
            <label>标题 <span class="ann-req">*</span></label>
            <input class="ann-input" v-model="annForm.title" placeholder="公告标题"/>
          </div>
          <div class="ann-field">
            <label>内容 <span class="ann-req">*</span></label>
            <textarea class="ann-textarea" v-model="annForm.content" placeholder="公告内容…" rows="4"></textarea>
          </div>
          <div class="ann-field-row">
            <div class="ann-field">
              <label>优先级</label>
              <select class="ann-select" v-model="annForm.priority">
                <option value="normal">普通</option>
                <option value="urgent">紧急</option>
              </select>
            </div>
            <div class="ann-field">
              <label>推送角色</label>
              <select class="ann-select" v-model="annForm.target_role">
                <option v-for="option in announcementTargetOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </div>
          </div>
          <div class="ann-field">
            <label>推送班级（选填）</label>
            <select class="ann-select" v-model="annForm.target_class" :disabled="lockAnnouncementClass">
              <option value="">{{ lockAnnouncementClass ? '当前账号固定为本班' : '全部班级' }}</option>
              <option v-for="cls in classList" :key="cls" :value="cls">{{ cls }}</option>
            </select>
          </div>
          <div class="ann-field-row">
            <div class="ann-field">
              <label>生效时间（选填）</label>
              <input class="ann-input" type="datetime-local" v-model="annForm.starts_at"/>
            </div>
            <div class="ann-field">
              <label>失效时间（选填）</label>
              <input class="ann-input" type="datetime-local" v-model="annForm.expires_at"/>
            </div>
          </div>
        </div>
        <div class="ann-modal-foot">
          <button class="ann-foot-cancel" @click="closeAnnouncementDialog()">取消</button>
          <button class="ann-foot-save" @click="createAnnouncement" :disabled="annSaving || !annForm.title.trim() || !annForm.content.trim()">
            {{ annSaving ? '发布中…' : '发布公告' }}
          </button>
        </div>
      </div>
    </div>

  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes ahFadeUp {
  from { opacity: 0; transform: translateY(16px); }
  to   { opacity: 1; transform: translateY(0); }
}
.cmh-page { height: 100%; display: flex; flex-direction: column; overflow: hidden; padding: 0; background: var(--bg); }
.cmh-banner { padding: 24px 28px 16px; flex-shrink: 0; background: var(--bg, #FAFAF8); border-bottom: 1px solid var(--border); animation: ahFadeUp 0.4s ease both; display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
.cmh-banner-left { flex: 1; }
.cmh-banner-right { flex-shrink: 0; text-align: right; padding-bottom: 4px; display: flex; flex-direction: column; align-items: flex-end; gap: 12px; }
.ah-eyebrow { font-size: 10px; letter-spacing: 4px; color: var(--text-faint, #bbb); margin-bottom: 10px; }
.ah-title { font-family: 'Noto Serif SC', serif; font-size: 28px; font-weight: 700; color: var(--text, #1A1A1A); margin: 0 0 20px; }
.ah-total-num { font-family: 'Noto Serif SC', serif; font-size: 40px; font-weight: 700; color: var(--text); line-height: 1; display: block; }
.ah-total-label { font-size: 10px; letter-spacing: 2px; color: var(--text-faint, #bbb); display: block; margin-top: 4px; }
.ah-total-block { text-align: right; }
.cmh-alert { display: flex; align-items: flex-start; gap: 12px; background: #FEF2F2; border-bottom: 1px solid #FECACA; padding: 12px 28px; flex-shrink: 0; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.04s both; }
.cmh-alert-icon { font-size: 16px; color: #C8392B; flex-shrink: 0; margin-top: 1px; }
.cmh-alert-title { font-size: 13px; font-weight: 600; color: #C8392B; margin-bottom: 2px; }
.cmh-alert-reason { font-size: 12px; color: #7F1D1D; }
.cmh-sem { font-size: 13px; color: var(--text-3, #999); }
.cmh-sem strong { color: var(--text-1, #1A1A1A); }
.cmh-banner-rule { height: 1px; background: var(--border); flex-shrink: 0; }
.cmh-stage-label { font-size: 10px; color: var(--text-3, #999); margin-bottom: 4px; letter-spacing: 1px; }
.cmh-stage-val { font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 20px; background: var(--border); color: var(--text-2); display: inline-block; }
.stage-student_filling { background: var(--border); color: var(--text-2); }
.stage-class_submitted { background: #FEF3C7; color: #92400E; }
.stage-counselor_confirmed { background: #DBEAFE; color: #1E40AF; }
.stage-college_submitted, .stage-finalized { background: #D1FAE5; color: #065F46; }
.cmh-loading { padding: 80px 0; text-align: center; font-size: 14px; color: var(--text-3); }
.cmh-main { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; padding: 20px 24px; align-items: stretch; flex: 1; overflow: auto; }
.cmh-col { display: flex; flex-direction: column; gap: 12px; min-height: 0; min-width: 0; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) both; }
.cmh-col:nth-child(1) { animation-delay: 0.05s; }
.cmh-col:nth-child(2) { animation-delay: 0.12s; }
.cmh-col:nth-child(3) { animation-delay: 0.19s; }
.cmh-col-ann { overflow: hidden; }
.cmh-col-calendar { flex: 1; }
.ah-section-label { font-size: 10px; font-weight: 700; letter-spacing: 1.8px; color: var(--text-muted, #999); text-transform: uppercase; margin-bottom: 8px; flex-shrink: 0; }
.ah-stat-cards-new { display: flex; flex-direction: column; gap: 10px; flex: 1; }
.ah-scard { display: flex; align-items: stretch; background: var(--bg, #FAFAF8); border: 1px solid var(--border, #E0DED8); border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); cursor: pointer; overflow: hidden; flex: 1; transition: box-shadow 0.18s ease, transform 0.18s ease; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.ah-scard:nth-child(1) { animation-delay: 0.05s; }
.ah-scard:nth-child(2) { animation-delay: 0.12s; }
.ah-scard:nth-child(3) { animation-delay: 0.19s; }
.ah-scard:hover { box-shadow: 0 6px 20px rgba(0,0,0,0.10); transform: translateY(-2px) scale(1.025); }
.ah-scard-accent { width: 4px; flex-shrink: 0; }
.ah-scard-body { flex: 1; padding: 14px 16px; display: flex; flex-direction: column; }
.ah-scard-main { display: flex; align-items: center; gap: 12px; flex: 1; }
.ah-scard-left { flex: 1; display: flex; flex-direction: column; gap: 6px; }
.ah-scard-tag { font-size: 10px; font-weight: 700; padding: 2px 8px; border-radius: 4px; letter-spacing: 0.5px; align-self: flex-start; }
.ah-scard-pct { font-size: 20px; font-weight: 800; letter-spacing: -0.5px; flex-shrink: 0; align-self: center; }
.ah-scard-num { font-size: 42px; font-weight: 800; line-height: 1; letter-spacing: -2px; }
.ah-scard-bar { height: 3px; background: var(--border, #E0DED8); border-radius: 2px; overflow: hidden; margin-top: 4px; }
.ah-scard-fill { width: 100%; height: 100%; border-radius: 2px; transform: scaleX(var(--progress, 0%)); transform-origin: left center; transition: transform 0.6s cubic-bezier(0.22,1,0.36,1); will-change: transform; }
.ah-card-wrap { background: var(--bg, #FAFAF8); border: 1px solid var(--border, #E0DED8); border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); padding: 16px; flex: 1; display: flex; flex-direction: column; min-width: 0; overflow: hidden; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.1s both; }
.ah-cal-header { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-shrink: 0; }
.ah-cal-btn { background: none; border: 1px solid var(--border); color: var(--text-muted); width: 22px; height: 22px; cursor: pointer; font-size: 14px; display: flex; align-items: center; justify-content: center; transition: border-color 0.15s; }
.ah-cal-btn:hover { border-color: var(--text); color: var(--text); }
.ah-cal-month { font-size: 12px; font-weight: 600; color: var(--text-muted); letter-spacing: 0.5px; flex: 1; text-align: center; }
.ah-panel-sub { font-size: 11px; color: var(--text-muted, #aaa); margin-bottom: 8px; flex-shrink: 0; }
.ah-panel-divider { height: 1px; background: var(--border); margin-bottom: 16px; }
.ah-calendar { display: flex; flex-direction: column; flex: 1; overflow: hidden; }
.ah-cal-weekdays { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; margin-bottom: 4px; }
.ah-cal-weekdays span { text-align: center; font-size: 9px; color: var(--text-muted); letter-spacing: 0.5px; padding: 2px 0; }
.ah-cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 2px; align-content: start; width: 100%; }
.ah-cal-cell { width: 100%; min-width: 0; aspect-ratio: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 3px; background: var(--bg-sub, #F5F4F0); font-size: 10px; position: relative; transition: background 0.15s, transform 0.15s ease; }
.ah-cal-cell:not(.empty):hover { transform: scale(1.18); z-index: 2; box-shadow: 0 2px 8px rgba(0,0,0,0.12); }
.ah-cal-count { font-size: 8px; color: var(--text-muted); line-height: 1; display: none; }
.ah-cal-cell:not(.empty):hover .ah-cal-date { display: none; }
.ah-cal-cell:not(.empty)[data-count]:not([data-count='']):hover .ah-cal-count { display: block; font-size: 9px; font-weight: 600; }
.ah-cal-cell.has-3:hover .ah-cal-count,.ah-cal-cell.has-many:hover .ah-cal-count { color: #fff; }
.ah-cal-cell.empty { background: transparent; }
.ah-cal-cell.has-1 { background: rgba(200,57,43,0.12); }
.ah-cal-cell.has-2 { background: rgba(200,57,43,0.28); }
.ah-cal-cell.has-3 { background: rgba(200,57,43,0.50); }
.ah-cal-cell.has-many { background: rgba(200,57,43,0.80); }
.ah-cal-date { font-size: 10px; color: var(--text-muted); line-height: 1; }
.ah-cal-count { font-size: 8px; color: var(--text-muted); line-height: 1; }
.ah-cal-cell.has-1 .ah-cal-date,.ah-cal-cell.has-2 .ah-cal-date { color: #C8392B; }
.ah-cal-cell.has-3 .ah-cal-date,.ah-cal-cell.has-many .ah-cal-date { color: #fff; }
.ah-cal-cell.has-3 .ah-cal-count,.ah-cal-cell.has-many .ah-cal-count { color: rgba(255,255,255,0.8); }
.ah-cal-legend { display: flex; align-items: center; gap: 4px; margin-top: 8px; font-size: 9px; color: var(--text-muted); flex-shrink: 0; }
.ah-leg-1,.ah-leg-2,.ah-leg-3,.ah-leg-4 { width: 12px; height: 12px; border-radius: 2px; }
.ah-leg-1 { background: rgba(200,57,43,0.12); }
.ah-leg-2 { background: rgba(200,57,43,0.28); }
.ah-leg-3 { background: rgba(200,57,43,0.50); }
.ah-leg-4 { background: rgba(200,57,43,0.80); }
.ah-ann-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; flex-shrink: 0; }
.ah-ann-publish-btn { padding: 6px 14px; background: var(--text, #1A1A1A); color: var(--bg, #FAFAF8); border: none; font-size: 12px; font-weight: 700; cursor: pointer; letter-spacing: 0.5px; transition: opacity 0.15s ease, transform 0.15s ease; white-space: nowrap; }
.ah-ann-publish-btn:hover { opacity: 0.8; transform: translateY(-1px); }
.ah-ann-list-wrap { display: flex; flex-direction: column; gap: 0; background: var(--bg, #FAFAF8); border: 1px solid var(--border, #E0DED8); border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); overflow-y: auto; flex: 1; min-height: 320px; max-height: 520px; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.14s both; }
.ah-ann-item-new { display: flex; align-items: stretch; border-bottom: 1px solid var(--border, #E0DED8); transition: background 0.12s; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.ah-ann-item-new:last-child { border-bottom: none; }
.ah-ann-item-new:hover { background: var(--bg-subtle, #F5F4F0); }
.ann-item-urgent { background: #FFF8F7; }
.ann-item-urgent:hover { background: #FEF2F2; }
.ah-ann-item-left { width: 4px; flex-shrink: 0; }
.ah-ann-priority-bar { width: 100%; height: 100%; border-radius: 0; }
.ah-ann-item-body { flex: 1; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.ah-ann-item-top { display: flex; align-items: center; gap: 6px; }
.ah-ann-badge { font-size: 10px; font-weight: 700; padding: 1px 6px; letter-spacing: 0.5px; }
.badge-urgent { background: rgba(200,57,43,0.12); color: #C8392B; }
.badge-normal { background: rgba(0,0,0,0.06); color: var(--text-muted); }
.ah-ann-title-text { flex: 1; font-size: 12px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ah-ann-del { background: none; border: none; color: var(--text-muted); font-size: 11px; cursor: pointer; padding: 2px 4px; line-height: 1; flex-shrink: 0; transition: color 0.12s; }
.ah-ann-del:hover { color: #C8392B; }
.ah-ann-content { font-size: 11px; color: var(--text-muted); line-height: 1.5; }
.ah-ann-meta { font-size: 10px; color: var(--text-muted); opacity: 0.7; }
.ah-ann-empty { font-size: 12px; color: var(--text-muted); padding: 40px 16px; text-align: center; flex: 1; display: flex; align-items: center; justify-content: center; }
.ann-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 2000; animation: pageFadeUp 0.2s cubic-bezier(0.22,1,0.36,1) both; }
.ann-modal { background: var(--bg, #FAFAF8); width: 520px; max-height: 90vh; overflow-y: auto; border: 1px solid var(--border, #E0DED8); box-shadow: 0 24px 64px rgba(0,0,0,0.18); animation: pageFadeUp 0.28s cubic-bezier(0.22,1,0.36,1) both; }
.ann-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 20px 24px 16px; border-bottom: 1px solid var(--border, #E0DED8); flex-shrink: 0; }
.ann-modal-title { font-size: 15px; font-weight: 700; color: var(--text, #1A1A1A); letter-spacing: -0.2px; }
.ann-modal-close { background: none; border: none; font-size: 14px; color: var(--text-muted, #999); cursor: pointer; padding: 2px 6px; transition: color 0.12s; }
.ann-modal-close:hover { color: var(--text, #1A1A1A); }
.ann-modal-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }
.ann-field { display: flex; flex-direction: column; gap: 5px; flex: 1; }
.ann-field label { font-size: 11px; color: var(--text-muted, #888); letter-spacing: 0.5px; font-weight: 500; }
.ann-req { color: #C62828; }
.ann-field-row { display: flex; gap: 12px; }
.ann-input { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); background: var(--bg, #FAFAF8); color: var(--text, #1A1A1A); font-size: 13px; outline: none; width: 100%; box-sizing: border-box; transition: border-color 0.15s; }
.ann-input:focus { border-color: var(--text, #1A1A1A); }
.ann-textarea { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); background: var(--bg, #FAFAF8); color: var(--text, #1A1A1A); font-size: 13px; outline: none; width: 100%; box-sizing: border-box; resize: vertical; font-family: inherit; transition: border-color 0.15s; }
.ann-textarea:focus { border-color: var(--text, #1A1A1A); }
.ann-select { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); background: var(--bg, #FAFAF8); color: var(--text, #1A1A1A); font-size: 13px; outline: none; width: 100%; cursor: pointer; transition: border-color 0.15s; }
.ann-select:focus { border-color: var(--text, #1A1A1A); }
.ann-modal-foot { display: flex; gap: 10px; justify-content: flex-end; padding: 14px 24px 20px; border-top: 1px solid var(--border, #E0DED8); }
.ann-foot-cancel { padding: 8px 20px; background: none; border: 1px solid var(--border, #E0DED8); color: var(--text-muted, #888); font-size: 13px; cursor: pointer; transition: border-color 0.12s, color 0.12s; }
.ann-foot-cancel:hover { border-color: var(--text, #1A1A1A); color: var(--text, #1A1A1A); }
.ann-foot-save { padding: 8px 24px; background: var(--text, #1A1A1A); color: var(--bg, #FAFAF8); border: none; font-size: 13px; font-weight: 700; cursor: pointer; transition: opacity 0.15s; letter-spacing: 0.5px; }
.ann-foot-save:disabled { opacity: 0.4; cursor: not-allowed; }
.ann-foot-save:not(:disabled):hover { opacity: 0.8; }
</style>
