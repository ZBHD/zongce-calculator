<script setup>
import { ref, onMounted, inject, watch, computed } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage, ElMessageBox } from 'element-plus'
import { formatAnnouncementTargetRole, getAnnouncementTargetOptions, shouldLockAnnouncementClass } from '../utils/announcementScope'
import ExportJobsPanel from '../components/ExportJobsPanel.vue'
import { useExportJobs } from '../composables/useExportJobs'
import {
  tierOptionsOf,
  tierIdOfRow,
  tierLabelOfRow,
  parseExtraData,
  formatDateTime as formatTime,
  collectAttachmentUrls as attachmentUrls,
  useAttachmentPreviews,
} from '../composables/useAuditReview'
import { readStoredUser } from '../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const axiosAuth = createApiClient(API)

const auditInitTab = inject('auditInitTab', ref('pending'))
const activeTab = ref(auditInitTab.value)
watch(auditInitTab, v => { activeTab.value = v })
const pendingList = ref([])
const reviewedList = ref([])
const appealingList = ref([])
const loading = ref(false)
const detailVisible = ref(false)
const current = ref(null)
const imageVisible = ref(false)
const currentImage = ref('')
const {
  attachmentSrc,
  clearAttachmentPreviewUrls,
  loadAttachment,
  preloadAttachments,
} = useAttachmentPreviews(current, () => {
  imageVisible.value = false
  currentImage.value = ''
})
const currentUser = readStoredUser()
const isSelfApplication = computed(() =>
  Boolean(current.value && currentUser.id && String(current.value.user_id) === String(currentUser.id))
)
const reviewRemark = ref('')
const reviewing = ref(false)
const approvedScore = ref(0)

// ── 审核时改正档位 ──────────────────────────────────────────────────────
// 学生按某个档位申报，审核人可按实际材料判为另一档（例如上报「省级第2名」、实际
// 达到「国家级第3名」；下调同理）。分值由服务端按该指标 score_config 重新反算，
// 并按指标/板块上限裁剪；改动会写进 extra_data 与审计的前后状态。
// 注：申诉处理走的是另一条接口，暂不支持改档位（已单独记录）。
const revisedTier = ref('')

function onTierChange() {
  const opt = tierOptionsOf(current.value).find(o => o.key === revisedTier.value)
  if (opt) approvedScore.value = Number(opt.score)
}
function resetTierAndScore() {
  revisedTier.value = tierIdOfRow(current.value)
  approvedScore.value = current.value?.score_claimed ?? 0
}
function isTierChanged() {
  return current.value?.score_type === 'tiered'
    && revisedTier.value !== '' && revisedTier.value !== tierIdOfRow(current.value)
}

const exporting = ref(false)
const exported = ref(false)
// 佐证材料 ZIP 一个班上百兆，同步下载必然撞前端 axios 的 20 秒全局超时，
// 改成后台打包 + 面板下载。
const exportJobs = useExportJobs(API, token)
const jobsPanel = ref(null)
const lastCreatedId = ref('')

// 批量操作
const selectedIds = ref(new Set())
const batchReviewing = ref(false)
const batchRejectRemark = ref('')

// 导出排名
const exportingRanking = ref(false)
const exportingAcademic = ref(false)
const activeSemesterId = ref(null)
const activeSemesterName = ref('')
async function loadActiveSemester() {
  try {
    const { data } = await axiosAuth.get('/semesters/active')
    if (data.data?.id) {
      activeSemesterId.value = data.data.id
      activeSemesterName.value = data.data.name || `学期${data.data.id}`
    }
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function initData() {
  await Promise.all([loadActiveSemester(), loadClasses(), loadColleges()])
}
const user = readStoredUser()
const isCommittee = user.role === 'class_committee'
const rankingClass = ref(isCommittee ? (user.class_name || '') : '')
const classList = ref([])
const collegeList = ref([])
const announcementTargetOptions = computed(() => getAnnouncementTargetOptions(user.role))
const lockAnnouncementClass = computed(() => shouldLockAnnouncementClass(user.role))
const filteredClassList = computed(() => {
  // 根据用户角色返回不同的选择列表
  if (user.role === 'school_admin') {
    // 校级管理员看学院列表
    return collegeList.value.map(c => c.name)
  }
  // 院级管理员、辅导员、班委看班级列表
  return classList.value
})

async function loadColleges() {
  try {
    const { data } = await axiosAuth.get('/colleges')
    collegeList.value = data.data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function loadClasses() {
  try {
    const { data } = await axiosAuth.get('/users/classes')
    classList.value = data.data || []
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
}

async function exportMaterials() {
  if (!activeSemesterId.value) { ElMessage.warning('未找到活跃学期'); return }
  exporting.value = true
  try {
    const job = await exportJobs.create({
      kind: 'materials',
      semester_id: activeSemesterId.value,
      class_name: rankingClass.value || undefined,
    })
    if (!job) throw new Error(exportJobs.error.value || '提交导出任务失败')
    lastCreatedId.value = job.id
    jobsPanel.value?.refresh()
    exported.value = true
    ElMessage.success('已加入导出队列，完成后在下方「导出任务」中下载')
  } catch (e) {
    ElMessage.error('导出失败：' + (e.response?.data?.message || e.message))
  } finally {
    exporting.value = false
  }
}

onMounted(() => { fetchAll(); loadClasses(); loadActiveSemester() })

async function fetchAll() {
  loading.value = true
  selectedIds.value = new Set()
  try {
    const [p, a, r, ap, appealResponse] = await Promise.all([
      axiosAuth.get('/applications?status=pending'),
      axiosAuth.get('/applications?status=approved'),
      axiosAuth.get('/applications?status=rejected'),
      axiosAuth.get('/applications?status=appealing'),
      axiosAuth.get('/appeals?status=pending').catch(() => ({ data: { data: [] } })),
    ])
    const appealByApplicationId = new Map()
    for (const appeal of appealResponse?.data?.data || []) {
      const key = String(appeal.application_id)
      if (!appealByApplicationId.has(key)) appealByApplicationId.set(key, appeal)
    }
    pendingList.value = p.data.data || []
    appealingList.value = (ap.data.data || []).map(application => {
      const appeal = appealByApplicationId.get(String(application.id))
      return {
        ...application,
        appeal_id: appeal?.id || null,
        appeal_attachment_urls: appeal?.attachment_urls || null,
      }
    })
    reviewedList.value = [...(a.data.data || []), ...(r.data.data || [])]
      .sort((a, b) => new Date(b.reviewed_at) - new Date(a.reviewed_at))
  } catch {
    ElMessage.error('加载申请列表失败')
  } finally {
    loading.value = false
  }
}

function openDetail(row) {
  clearAttachmentPreviewUrls()
  current.value = row
  reviewRemark.value = row.review_remark || ''
  approvedScore.value = row.score_claimed ?? 0
  revisedTier.value = tierIdOfRow(row)
  detailVisible.value = true
  preloadAttachments(row)
}

async function openImage(url) {
  const source = await loadAttachment(url)
  if (!source) {
    ElMessage.error('附件加载失败')
    return
  }
  currentImage.value = source
  imageVisible.value = true
}

function closeDetail() {
  detailVisible.value = false
  current.value = null
  clearAttachmentPreviewUrls()
}

async function doReview(status) {
  const app = current.value
  if (!app) return
  const isAppeal = app.status === 'appealing'
  if (isAppeal && !app.appeal_id) {
    ElMessage.error('未找到待处理的申诉记录')
    return
  }
  const scoreApproved = status === 'approved' ? approvedScore.value : undefined
  try {
    await ElMessageBox.confirm(
      status === 'approved'
        ? (isTierChanged()
            ? `确认通过「${app.metric_name}」申请，并将档位由「${tierLabelOfRow(app)}」改为「${tierOptionsOf(app).find(o => o.key === revisedTier.value)?.label || revisedTier.value}」，批准 ${scoreApproved} 分？`
            : `确认通过「${app.metric_name}」申请，批准 ${scoreApproved} 分？`)
        : `确认驳回「${app.metric_name}」申请？`,
      status === 'approved' ? '通过审核' : '驳回申请',
      { confirmButtonText: '确认', cancelButtonText: '取消', type: status === 'approved' ? 'success' : 'warning' }
    )
  } catch { return }

  reviewing.value = true
  try {
    const reviewRes = isAppeal
      ? (await axiosAuth.put(`/appeals/${app.appeal_id}/handle`, {
        status,
        score_approved: scoreApproved,
        handler_remark: reviewRemark.value,
      })).data
      : (await axiosAuth.put(`/applications/${app.id}/review`, {
        status,
        score_approved: scoreApproved,
        review_remark: reviewRemark.value,
        // 改档位：只传档位标识与名次。分值与档位名都由服务端按指标配置生成——
        // 前端传的 label 会被忽略（伪造 label 可以把高档次伪装成低档次）。
        ...(status === 'approved' && isTierChanged()
          ? (() => {
              const opt = tierOptionsOf(app).find(o => o.key === revisedTier.value)
              return opt ? { tiered_key: opt.configKey, ...(opt.rank ? { tiered_rank: opt.rank } : {}) } : {}
            })()
          : {}),
      })).data
    if (reviewRes.warnings && reviewRes.warnings.length) {
      ElMessage.warning({ message: reviewRes.warnings.join('\n'), duration: 6000, showClose: true })
    } else {
      ElMessage.success(status === 'approved' ? '已通过' : '已驳回')
    }
    closeDetail()
    await fetchAll()
  } catch (e) {
    ElMessage.error('操作失败：' + (e.response?.data?.message || e.message))
  } finally {
    reviewing.value = false
  }
}

async function doBatchReview(status) {
  const ids = [...selectedIds.value]
  if (!ids.length) return
  let remark = ''
  if (status === 'rejected') {
    try {
      const { value } = await ElMessageBox.prompt('请填写驳回原因', '批量驳回', {
        confirmButtonText: '确认驳回', cancelButtonText: '取消',
        inputPlaceholder: '驳回原因（可选）',
      })
      remark = value || ''
    } catch { return }
  } else {
    try {
      await ElMessageBox.confirm(`确认批量通过选中的 ${ids.length} 条申请？`, '批量通过', {
        confirmButtonText: '确认', cancelButtonText: '取消', type: 'success'
      })
    } catch { return }
  }
  batchReviewing.value = true
  try {
    const user = readStoredUser()
    const { data } = await axiosAuth.post('/applications/batch-review', {
      ids,
      action: status,
      comment: remark,
    })
    ElMessage.success(`已${status === 'approved' ? '通过' : '驳回'} ${data.data?.count ?? ids.length} 条申请`)
    await fetchAll()
  } catch (e) {
    ElMessage.error('批量操作失败：' + (e.response?.data?.message || e.message))
  } finally {
    batchReviewing.value = false
  }
}

function toggleSelectAll(checked) {
  if (checked) {
    selectedIds.value = new Set(
      pendingList.value
        .filter(a => a.user_id !== user.id)
        .map(a => a.id)
    )
  } else {
    selectedIds.value = new Set()
  }
}

function toggleSelectOne(id) {
  const s = new Set(selectedIds.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  selectedIds.value = s
}

async function exportRanking(type) {
  const flag = type === 'ranking' ? exportingRanking : exportingAcademic
  flag.value = true
  try {
    const className = rankingClass.value || '全部班级'
    const url = `/export/${type}/${activeSemesterId.value}${rankingClass.value ? '?class_name=' + encodeURIComponent(rankingClass.value) : ''}`
    const res = await axiosAuth.get(url, { responseType: 'blob' })
    const blobUrl = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = `${className}${activeSemesterName.value}${type === 'ranking' ? '综合测评成绩排名' : '学习成绩排名'}.xlsx`
    a.click()
    URL.revokeObjectURL(blobUrl)
    ElMessage.success('下载成功')
  } catch (e) {
    ElMessage.error('导出失败：' + (e.response?.data?.message || e.message))
  } finally {
    flag.value = false
  }
}

// 公告管理
const annVisible = ref(false)
const emptyAnnouncementForm = () => ({ title: '', content: '', priority: 'normal', starts_at: '', expires_at: '', target_role: 'all', target_class: '' })
const annForm = ref(emptyAnnouncementForm())
const annPosting = ref(false)

function openAnnouncementDialog() {
  annForm.value = {
    ...emptyAnnouncementForm(),
    target_class: lockAnnouncementClass.value ? (user.class_name || '') : '',
  }
  annVisible.value = true
}

function closeAnnouncementDialog() {
  annVisible.value = false
  annForm.value = emptyAnnouncementForm()
}

watch(lockAnnouncementClass, locked => {
  if (locked && !annForm.value.target_class) {
    annForm.value = { ...annForm.value, target_class: user.class_name || '' }
  }
})

async function postAnnouncement() {
  if (!annForm.value.title.trim() || !annForm.value.content.trim()) {
    ElMessage.warning('标题和内容不能为空'); return
  }
  annPosting.value = true
  try {
    await axiosAuth.post('/announcements', {
      title: annForm.value.title.trim(),
      content: annForm.value.content.trim(),
      priority: annForm.value.priority,
      starts_at: annForm.value.starts_at || null,
      expires_at: annForm.value.expires_at || null,
      target_role: annForm.value.target_role || 'all',
      target_class: annForm.value.target_class || null,
    })
    ElMessage.success('公告已发布')
    closeAnnouncementDialog()
  } catch (e) {
    ElMessage.error('发布失败：' + (e.response?.data?.message || e.message))
  } finally {
    annPosting.value = false
  }
}
</script>

<template>
  <div class="audit-wrap">
    <!-- 页头 -->
    <div class="audit-head">
      <div>
        <div class="audit-title">审核管理</div>
        <div class="audit-sub">待审核 {{ pendingList.length }} 条 · 已审批 {{ reviewedList.length }} 条</div>
      </div>
      <div class="head-actions">
        <select v-if="!isCommittee" v-model="rankingClass" class="class-select">
          <option value="">全部班级</option>
          <option v-for="c in classList" :key="c" :value="c">{{ c }}</option>
        </select>
        <button class="hact-btn hact-export" :disabled="exportingRanking" @click="exportRanking('ranking')">
          <svg v-if="!exportingRanking" class="hact-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          {{ exportingRanking ? '导出中…' : '导出综测排名' }}
        </button>
        <button class="hact-btn hact-export" :disabled="exportingAcademic" @click="exportRanking('academic')">
          <svg v-if="!exportingAcademic" class="hact-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          {{ exportingAcademic ? '导出中…' : '导出学习成绩排名' }}
        </button>
        <button class="hact-btn hact-export" :class="{ done: exported }" @click="exportMaterials" :disabled="exporting">
          <svg v-if="!exporting && !exported" class="hact-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          {{ exporting ? '提交中…' : exported ? '✓ 已入队' : '导出佐证材料' }}
        </button>
        <button class="hact-btn hact-refresh" @click="fetchAll" :disabled="loading">
          {{ loading ? '刷新中…' : '刷新' }}
        </button>
      </div>
      <!-- 导出任务：ZIP 是分钟级打包，完成后在这里下载 -->
      <ExportJobsPanel
        ref="jobsPanel"
        class="au-jobs"
        :api-base="API"
        :token="token"
        :last-created-id="lastCreatedId"
      />
    </div>
    <div class="divider"></div>

    <!-- Tab -->
    <div class="tab-bar">
      <button class="tab-btn" :class="{ active: activeTab === 'pending' }" @click="activeTab = 'pending'">待审核</button>
      <button class="tab-btn" :class="{ active: activeTab === 'appealing' }" @click="activeTab = 'appealing'">申诉中 <span v-if="appealingList.length" class="tab-badge">{{ appealingList.length }}</span></button>
      <button class="tab-btn" :class="{ active: activeTab === 'reviewed' }" @click="activeTab = 'reviewed'">已审批</button>
    </div>

    <!-- 待审核列表 -->
    <template v-if="activeTab === 'pending'">
      <div v-if="!loading && pendingList.length === 0" class="empty">暂无待审核申请</div>
      <div v-else class="audit-list" v-loading="loading">
        <!-- 全选栏 -->
        <div class="batch-bar">
          <label class="batch-check-label">
            <input type="checkbox"
              :checked="pendingList.length > 0 && selectedIds.size === pendingList.length"
              :indeterminate.prop="selectedIds.size > 0 && selectedIds.size < pendingList.length"
              @change="e => toggleSelectAll(e.target.checked)"
              class="row-checkbox"
            />
            全选
          </label>
          <template v-if="selectedIds.size > 0">
            <span class="batch-count">已选 {{ selectedIds.size }} 条</span>
            <button class="batch-btn approve" :disabled="batchReviewing" @click="doBatchReview('approved')">批量通过</button>
            <button class="batch-btn reject" :disabled="batchReviewing" @click="doBatchReview('rejected')">批量驳回</button>
          </template>
        </div>
        <div v-for="app in pendingList" :key="app.id" class="audit-row" @click="openDetail(app)">
          <input type="checkbox" class="row-checkbox" :checked="selectedIds.has(app.id)" @click.stop @change="toggleSelectOne(app.id)" />
          <div class="row-left">
            <span class="row-name">{{ app.metric_name }}</span>
            <span class="row-meta">{{ app.student_name }} · {{ app.student_id }}</span>
          </div>
          <div class="row-right">
            <span class="row-score">申报 {{ app.score_claimed }} 分</span>
            <span class="row-time">{{ new Date(app.created_at).toLocaleDateString('zh-CN') }}</span>
            <span class="row-arrow">→</span>
          </div>
        </div>
      </div>
    </template>

    <!-- 申诉中列表 -->
    <template v-if="activeTab === 'appealing'">
      <div v-if="!loading && appealingList.length === 0" class="empty">暂无申诉中申请</div>
      <div v-else class="audit-list" v-loading="loading">
        <div v-for="app in appealingList" :key="app.id" class="audit-row" @click="openDetail(app)">
          <div class="row-left">
            <span class="row-name">{{ app.metric_name }}</span>
            <span class="row-meta">{{ app.student_name }} · {{ app.student_id }}</span>
          </div>
          <div class="row-right">
            <span v-if="app.appeal_reason" class="status-tag appealing" style="margin-right:6px;font-size:13px;max-width:none">{{ app.appeal_reason.slice(0, 50) }}{{ app.appeal_reason.length > 50 ? '…' : '' }}</span>
            <span class="status-tag appealing">申诉中</span>
            <span class="row-score">{{ app.score_claimed }} 分</span>
          </div>
        </div>
      </div>
    </template>

    <!-- 已审批列表 -->
    <template v-if="activeTab === 'reviewed'">
      <div v-if="!loading && reviewedList.length === 0" class="empty">暂无已审批记录</div>
      <div v-else class="audit-list" v-loading="loading">
        <div v-for="app in reviewedList" :key="app.id" class="audit-row" @click="openDetail(app)">
          <div class="row-left">
            <span class="row-name">{{ app.metric_name }}</span>
            <span class="row-meta">{{ app.student_name }} · {{ app.student_id }}</span>
          </div>
          <div class="row-right">
            <span class="status-tag" :class="app.status === 'approved' ? 'approved' : 'rejected'">
              {{ app.status === 'approved' ? '已通过' : '已驳回' }}
            </span>
            <span class="row-score">{{ app.status === 'approved' ? app.score_approved + ' 分' : '—' }}</span>
            <span class="row-time">{{ formatTime(app.reviewed_at) }}</span>
            <span class="row-arrow">→</span>
          </div>
        </div>
      </div>
    </template>

    <!-- 发布公告弹窗 -->
    <div v-if="annVisible" class="ann-overlay" @click.self="closeAnnouncementDialog()">
      <div class="ann-modal">
        <div class="ann-modal-head">
          <div>
            <div class="ann-modal-kicker">NOTICE BROADCAST</div>
            <span class="ann-modal-title">发布公告</span>
          </div>
          <button class="ann-modal-close" @click="closeAnnouncementDialog()">✕</button>
        </div>
        <div class="ann-modal-body">
          <div class="ann-field">
            <label class="ann-field-label">标题 <span class="ann-req">*</span></label>
            <input class="ann-input" v-model="annForm.title" placeholder="公告标题" />
          </div>
          <div class="ann-field">
            <label class="ann-field-label">内容 <span class="ann-req">*</span></label>
            <textarea class="ann-textarea" v-model="annForm.content" placeholder="公告内容…" rows="4"></textarea>
          </div>
          <div class="ann-field-row">
            <div class="ann-field">
              <label class="ann-field-label">优先级</label>
              <select class="ann-select" v-model="annForm.priority">
                <option value="normal">普通</option>
                <option value="urgent">紧急</option>
              </select>
            </div>
            <div class="ann-field">
              <label class="ann-field-label">推送角色</label>
              <select class="ann-select" v-model="annForm.target_role">
                <option v-for="option in announcementTargetOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
              <div class="ann-inline-hint">当前目标：{{ annForm.target_role === 'all' ? announcementTargetOptions[0]?.label || '全部用户' : formatAnnouncementTargetRole(annForm.target_role) }}</div>
            </div>
          </div>
          <div class="ann-field">
            <label class="ann-field-label">推送班级（选填）</label>
            <select class="ann-select" v-model="annForm.target_class" :disabled="lockAnnouncementClass">
              <option value="">{{ lockAnnouncementClass ? '当前账号固定为本班' : '全部班级' }}</option>
              <option v-for="cls in classList" :key="cls" :value="cls">{{ cls }}</option>
            </select>
          </div>
          <div class="ann-field-row">
            <div class="ann-field">
              <label class="ann-field-label">生效时间（选填）</label>
              <input class="ann-input" type="datetime-local" v-model="annForm.starts_at" />
            </div>
            <div class="ann-field">
              <label class="ann-field-label">失效时间（选填）</label>
              <input class="ann-input" type="datetime-local" v-model="annForm.expires_at" />
            </div>
          </div>
        </div>
        <div class="ann-modal-foot">
          <button class="ann-foot-cancel" @click="closeAnnouncementDialog()">取消</button>
          <button class="ann-foot-save" @click="postAnnouncement" :disabled="annPosting || !annForm.title.trim() || !annForm.content.trim()">
            {{ annPosting ? '发布中…' : '发布公告' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 详情侧栏 -->
    <div v-if="detailVisible" class="detail-mask" @click.self="closeDetail">
      <div class="detail-panel">
        <div class="detail-head">
          <span class="detail-title">申请详情</span>
          <button class="close-btn" @click="closeDetail">×</button>
        </div>
        <div class="detail-divider"></div>

        <template v-if="current">
          <div class="info-grid">
            <div class="info-item">
              <span class="info-label">学号</span>
              <span class="info-val">{{ current.student_id }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">姓名</span>
              <span class="info-val">{{ current.student_name }}</span>
            </div>
            <div class="info-item full">
              <span class="info-label">加分项</span>
              <span class="info-val">{{ current.metric_name }}</span>
            </div>
            <div class="info-item">
              <span class="info-label">申报分值</span>
              <span class="info-val score-val">{{ current.score_claimed }} 分</span>
            </div>
            <div class="info-item full" v-if="parseExtraData(current.extra_data)?.metric_name">
              <span class="info-label">申报奖项</span>
              <span class="info-val">{{ parseExtraData(current.extra_data).metric_name }}</span>
            </div>
            <div class="info-item" v-if="parseExtraData(current.extra_data)?.count > 1">
              <span class="info-label">申报次数</span>
              <span class="info-val">{{ parseExtraData(current.extra_data).count }} 次</span>
            </div>
            <div class="info-item" v-if="parseExtraData(current.extra_data)?.course_avg">
              <span class="info-label">课程均分</span>
              <span class="info-val">{{ parseExtraData(current.extra_data).course_avg }} 分</span>
            </div>
            <div class="info-item" v-if="current.status === 'approved' || current.status === 'rejected'">
              <span class="info-label">批准分值</span>
              <span class="info-val score-val" :style="current.status==='approved'?'color:#2E7D52':'color:#C8392B'">
                {{ current.status === 'approved' ? current.score_approved + ' 分' : '已驳回' }}
              </span>
            </div>
            <div class="info-item full" v-if="current.reviewer_name || current.reviewed_at">
              <span class="info-label">审批信息</span>
              <span class="info-val">{{ current.reviewer_name || '审核员' }} · {{ formatTime(current.reviewed_at) }}</span>
            </div>
            <div class="info-item full" v-if="current.status === 'rejected' && current.review_remark">
              <span class="info-label">驳回理由</span>
              <span class="info-val" style="color:#C8392B">{{ current.review_remark }}</span>
            </div>
            <div class="info-item full" v-if="current.status === 'appealing' && current.appeal_reason">
              <span class="info-label">申诉理由</span>
              <span class="info-val" style="color:#F59E0B">{{ current.appeal_reason }}</span>
            </div>
            <div class="info-item full" v-if="current.remark">
              <span class="info-label">学生备注</span>
              <span class="info-val">{{ current.remark }}</span>
            </div>
          </div>

          <!-- 附件 -->
          <div class="attach-section">
            <div class="attach-label">证明材料</div>
            <div v-if="!attachmentUrls(current).length" class="attach-empty">
              学生未上传证明材料
            </div>
            <div v-else class="attach-list">
              <div
                v-for="(url, i) in attachmentUrls(current)"
                :key="i"
                class="attach-item"
                @click="openImage(url)"
              >
                <img v-if="attachmentSrc(url)" :src="attachmentSrc(url)" class="attach-thumb" alt="证明材料缩略图" />
                <div v-else class="attach-thumb attach-loading">加载中…</div>
                <span class="attach-idx">附件 {{ i + 1 }}</span>
              </div>
            </div>
          </div>

          <!-- 审批分数 & 审核意见 -->
          <template v-if="current.status === 'pending' || current.status === 'appealing'">
          <!-- 认定档位：学生按某档位申报，可在此按实际材料改正（分值随之重算） -->
          <div class="remark-section" v-if="current.score_type === 'tiered'">
            <div class="remark-label">认定档位</div>
            <div class="tier-edit-row">
              <select v-model="revisedTier" class="tier-select" @change="onTierChange" aria-label="认定档位">
                <option v-for="opt in tierOptionsOf(current)" :key="opt.key" :value="opt.key">
                  {{ opt.label }}（+{{ opt.score }} 分）
                </option>
              </select>
              <span class="tier-origin">学生申报：{{ tierLabelOfRow(current) }}</span>
            </div>
            <div v-if="isTierChanged()" class="tier-changed">
              已改正档位，「批准分值」已按新档位自动更新；该改动会记入审计留痕。
            </div>
          </div>
          <div class="remark-section">
            <div class="remark-label">批准分值</div>
            <div class="score-input-row">
              <input
                type="number"
                v-model.number="approvedScore"
                class="score-input"
                min="0"
                step="0.5"
              />
              <span class="score-unit">分</span>
              <button class="score-reset" @click="resetTierAndScore">重置</button>
            </div>
          </div>
          <!-- 审核意见 -->
          <div class="remark-section">
            <div class="remark-label">审核意见</div>
            <textarea v-model="reviewRemark" class="remark-input" rows="3" placeholder="可填写审核意见或驳回原因…"></textarea>
          </div>

          <div v-if="isSelfApplication" class="self-review-hint">不能审核自己提交的申报</div>
          <div class="action-row">
            <button class="action-btn approve" :disabled="reviewing || isSelfApplication" @click="doReview('approved')">
              {{ reviewing ? '…' : '通过' }}
            </button>
            <button class="action-btn reject" :disabled="reviewing || isSelfApplication" @click="doReview('rejected')">
              {{ reviewing ? '…' : '驳回' }}
            </button>
          </div>
          </template>
        </template>
      </div>
    </div>

    <!-- 图片预览 -->
    <div v-if="imageVisible" class="img-mask" @click="imageVisible = false">
      <img :src="currentImage" class="img-preview" alt="附件预览" />
      <div class="img-hint">点击任意处关闭</div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');
* { box-sizing: border-box; }

.audit-wrap { padding: 40px 48px; }
.audit-head { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 20px; }
.audit-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 22px; font-weight: 700; color: var(--text);
}
.audit-sub { font-size: 12px; color: var(--text-faint); margin-top: 4px; letter-spacing: 1px; }
.head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.hact-btn {
  padding: 7px 16px;
  font-size: 12px;
  font-weight: 600;
  font-family: inherit;
  border-radius: 6px;
  cursor: pointer;
  letter-spacing: 0.3px;
  transition: all 0.15s ease;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  line-height: 1;
}
.hact-dl-icon {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  display: block;
}
.hact-export {
  background: #fff;
  color: #1A1A1A;
  border: 1px solid #E0DED8;
}
.hact-export:hover:not(:disabled) { background: #F5F4F0; transform: translateY(-1px); box-shadow: 0 3px 10px rgba(0,0,0,0.08); }
.hact-export.done { background: #fff; color: #2E7D52; border-color: rgba(46,125,82,0.4); }
.hact-export:disabled { opacity: 0.45; cursor: not-allowed; transform: none; box-shadow: none; }
.hact-refresh {
  background: none;
  border: 1px solid var(--border);
  color: var(--text-sub);
}
.hact-refresh:hover:not(:disabled) { border-color: var(--text); color: var(--text); background: var(--bg-subtle, #F5F4F0); }
.hact-refresh:disabled { opacity: 0.45; cursor: not-allowed; }
.divider { height: 1px; background: var(--border); margin-bottom: 0; }
.tab-bar { display: flex; gap: 0; margin-bottom: 24px; border-bottom: 1px solid var(--border); }
.tab-btn { background: none; border: none; padding: 12px 24px; font-size: 13px; color: var(--text-muted); cursor: pointer; letter-spacing: 1px; font-family: inherit; border-bottom: 2px solid transparent; margin-bottom: -1px; transition: all 0.15s; }
.tab-btn.active { color: var(--text); border-bottom-color: var(--accent); }
.tab-btn:hover:not(.active) { color: var(--text-sub); }
.status-tag { font-size: 11px; padding: 2px 8px; letter-spacing: 0.5px; }
.status-tag.approved { color: var(--green); border: 1px solid rgba(46,125,82,0.3); }
.status-tag.rejected { color: var(--accent); border: 1px solid rgba(200,57,43,0.3); }
.status-tag.appealing { color: #F59E0B; border: 1px solid rgba(245,158,11,0.4); }
.tab-badge { display: inline-block; background: #F59E0B; color: #fff; font-size: 10px; padding: 0 5px; border-radius: 8px; margin-left: 4px; vertical-align: middle; line-height: 16px; }
.empty { padding: 80px 0; text-align: center; font-size: 14px; color: var(--text-faint); }

/* 列表 */
.audit-list { display: flex; flex-direction: column; }
.audit-row {
  display: flex; align-items: center; justify-content: space-between;
  padding: 18px 16px; border-bottom: 1px solid var(--border-light);
  cursor: pointer; transition: background 0.12s;
}
.audit-row:hover { background: var(--bg-hover); }
.row-left { display: flex; flex-direction: column; gap: 4px; }
.row-name { font-size: 15px; color: var(--text); font-weight: 500; }
.row-meta { font-size: 12px; color: var(--text-muted); }
.row-right { display: flex; align-items: center; gap: 20px; }
.row-score { font-size: 13px; color: var(--text-sub); }
.row-time { font-size: 12px; color: var(--text-faint); }
.row-arrow { font-size: 16px; color: var(--border); }

/* 侧栏 */
.detail-mask {
  position: fixed; inset: 0; background: rgba(26,26,26,0.4);
  z-index: 500; display: flex; justify-content: flex-end;
  backdrop-filter: blur(2px);
}
.detail-panel {
  width: 440px; height: 100vh; background: var(--bg);
  overflow-y: auto; padding: 40px 36px;
  animation: slideIn 0.22s ease;
}
@keyframes slideIn { from { transform: translateX(40px); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
.detail-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 20px; }
.detail-title { font-family: 'Noto Serif SC', serif; font-size: 18px; font-weight: 700; color: var(--text); }
.close-btn {
  background: none; border: none; font-size: 22px; color: var(--text-faint);
  cursor: pointer; transition: color 0.15s; line-height: 1;
}
.close-btn:hover { color: var(--text); }
.detail-divider { height: 1px; background: var(--border); margin-bottom: 28px; }
.info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 24px; margin-bottom: 28px; }
.info-item { display: flex; flex-direction: column; gap: 4px; }
.info-item.full { grid-column: 1 / -1; }
.info-label { font-size: 11px; letter-spacing: 2px; color: var(--text-muted); text-transform: uppercase; }
.info-val { font-size: 14px; color: var(--text); }
.score-val { font-family: 'Noto Serif SC', serif; font-size: 20px; font-weight: 700; }

/* 附件 */
.attach-section { margin-bottom: 28px; }
.attach-label { font-size: 11px; letter-spacing: 2px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 12px; }
.attach-empty { font-size: 13px; color: var(--text-faint); }
.attach-list { display: flex; gap: 12px; flex-wrap: wrap; }
.attach-item { display: flex; flex-direction: column; align-items: center; gap: 4px; cursor: pointer; }
.attach-thumb { width: 80px; height: 80px; object-fit: cover;
  border: 1px solid var(--border); transition: border-color 0.15s;
}
.attach-loading { display: flex; align-items: center; justify-content: center; color: var(--text-faint); font-size: 11px; }
.attach-thumb:hover { border-color: var(--text); }
.attach-idx { font-size: 11px; color: var(--text-faint); }

/* 审核意见 */
.remark-section { margin-bottom: 28px; }
.remark-label { font-size: 11px; letter-spacing: 2px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 8px; }
.remark-input {
  width: 100%; border: none; border-bottom: 1px solid var(--border);
  background: transparent; padding: 10px 0; font-size: 14px;
  color: var(--text); outline: none; resize: none; font-family: inherit;
  transition: border-color 0.15s;
}
.remark-input:focus { border-bottom-color: var(--text); }
.remark-input::placeholder { color: var(--text-faint); }

/* 操作按钮 */
.score-input-row { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.score-input {
  width: 100px; padding: 6px 10px; border: 1px solid var(--border);
  font-size: 16px; font-family: 'Noto Serif SC', serif; color: var(--text);
  outline: none; background: var(--bg);
}
.score-input:focus { border-color: var(--text); }
.score-unit { font-size: 13px; color: var(--text-muted); }
/* 认定档位（审核改档位） */
.tier-edit-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.tier-select {
  flex: 1; min-width: 180px; padding: 8px 10px; border: 1px solid var(--border);
  border-radius: 8px; background: var(--bg-card); color: var(--text); font-size: 13px;
}
.tier-select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.tier-origin { font-size: 12px; color: var(--text-muted); }
.tier-changed { margin-top: 6px; font-size: 12px; color: var(--accent); font-weight: 600; }
.score-reset {
  background: none; border: 1px solid var(--border); padding: 4px 10px;
  font-size: 11px; color: var(--text-muted); cursor: pointer; letter-spacing: 0.5px;
  transition: all 0.15s;
}
.score-reset:hover { border-color: var(--accent); color: var(--accent); }
.self-review-hint { margin-bottom: 10px; padding: 8px 12px; border-radius: 6px; background: #FEF2F2; color: #C8392B; font-size: 12px; font-weight: 500; }
.action-row { display: flex; gap: 12px; }
.action-btn {
  flex: 1; padding: 13px 0; border: none;
  font-size: 13px; letter-spacing: 3px; cursor: pointer;
  transition: all 0.15s;
  font-family: inherit;
}
.action-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.action-btn.approve { background: var(--text); color: var(--bg); }
.action-btn.approve:hover:not(:disabled) { background: var(--green); color: #fff; }
.action-btn.reject { background: transparent; color: var(--accent); border: 1px solid var(--accent); }
.action-btn.reject:hover:not(:disabled) { background: var(--accent); color: #fff; }

.score-input-row { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.score-input {
  width: 100px; padding: 6px 10px; border: 1px solid var(--border);
  font-size: 16px; font-family: 'Noto Serif SC', serif; color: var(--text);
  outline: none; background: var(--bg);
}
.score-input:focus { border-color: var(--text); }
.score-unit { font-size: 13px; color: var(--text-muted); }
.score-reset {
  background: none; border: 1px solid var(--border); padding: 4px 10px;
  font-size: 11px; color: var(--text-muted); cursor: pointer; letter-spacing: 0.5px;
  transition: all 0.15s;
}
.score-reset:hover { border-color: var(--accent); color: var(--accent); }
.level-edit-row { display: flex; gap: 8px; margin-top: 6px; }
.level-select {
  flex: 1; padding: 6px 8px; border: 1px solid var(--border);
  font-size: 13px; color: var(--text); background: var(--bg);
  outline: none; cursor: pointer;
}
.level-select:focus { border-color: var(--text); }
.level-hint { font-size: 11px; color: var(--text-faint); margin-top: 4px; }

/* 图片预览 */
.img-mask {
  position: fixed; inset: 0; background: rgba(0,0,0,0.85);
  z-index: 1000; display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  cursor: pointer;
}
.img-preview { max-width: 90vw; max-height: 82vh; object-fit: contain; }
.img-hint { margin-top: 16px; font-size: 12px; color: rgba(255,255,255,0.4); letter-spacing: 1px; }

/* 批量操作 */
.batch-bar { display: flex; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border-light); background: var(--bg-sub); }
.batch-check-label { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-sub); cursor: pointer; }
.row-checkbox { width: 14px; height: 14px; cursor: pointer; accent-color: var(--accent); flex-shrink: 0; }
.batch-count { font-size: 12px; color: var(--text-muted); margin-left: 4px; }
.batch-btn { padding: 5px 14px; font-size: 12px; cursor: pointer; letter-spacing: 1px; font-family: inherit; border: none; transition: opacity 0.15s; }
.batch-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.batch-btn.approve { background: var(--green); color: #fff; }
.batch-btn.approve:hover:not(:disabled) { opacity: 0.85; }
.batch-btn.reject { background: var(--accent); color: #fff; }
.batch-btn.reject:hover:not(:disabled) { opacity: 0.85; }

/* 导出任务面板 */
.au-jobs { margin-top: 18px; }

/* 导出排名 */
.class-select { padding: 5px 10px; border: 1px solid var(--border); font-size: 12px; color: var(--text); background: var(--bg); outline: none; width: 130px; font-family: inherit; cursor: pointer; }
.class-select:focus { border-color: var(--text); }

.ann-post-btn {
  background: #F59E0B; color: #fff; border: none;
  font-size: 12px; padding: 6px 14px; cursor: pointer;
  letter-spacing: 1px; font-family: inherit; transition: background 0.15s;
}
.ann-post-btn:hover { background: #d97706; }
.ann-overlay {
  position: fixed; inset: 0; background: rgba(17, 24, 39, 0.42);
  backdrop-filter: blur(8px); z-index: 900;
  display: flex; align-items: center; justify-content: center;
  padding: 24px;
}
.ann-modal {
  width: min(640px, 100%); background: linear-gradient(180deg, rgba(255,255,255,0.98), rgba(250,248,242,0.98));
  border: 1px solid rgba(148, 163, 184, 0.18); border-radius: 20px; box-shadow: 0 24px 80px rgba(15, 23, 42, 0.18);
  overflow: hidden; animation: pageFadeUp 0.32s cubic-bezier(0.22,1,0.36,1) both;
}
.ann-modal-head {
  display: flex; align-items: flex-start; justify-content: space-between;
  padding: 22px 24px 16px; border-bottom: 1px solid rgba(148, 163, 184, 0.16);
  background: linear-gradient(135deg, rgba(245, 158, 11, 0.08), rgba(200, 57, 43, 0.05));
}
.ann-modal-kicker {
  font-size: 10px; letter-spacing: 3px; color: var(--text-faint); margin-bottom: 6px;
}
.ann-modal-title {
  font-family: 'Noto Serif SC', serif; font-size: 24px; font-weight: 700; color: var(--text);
}
.ann-modal-close {
  width: 34px; height: 34px; border: 1px solid rgba(148, 163, 184, 0.2); border-radius: 999px;
  background: rgba(255,255,255,0.72); color: var(--text-muted); cursor: pointer; transition: all 0.15s ease;
}
.ann-modal-close:hover { color: var(--text); border-color: rgba(245, 158, 11, 0.35); transform: rotate(90deg); }
.ann-modal-body {
  display: flex; flex-direction: column; gap: 16px; padding: 22px 24px 18px;
}
.ann-field { display: flex; flex-direction: column; gap: 8px; }
.ann-field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.ann-field-label { font-size: 12px; color: var(--text-muted); margin-bottom: 0; letter-spacing: 0.5px; }
.ann-req { color: #C8392B; }
.ann-input,
.ann-select,
.ann-textarea {
  width: 100%; border: 1px solid rgba(148, 163, 184, 0.24); border-radius: 12px; background: rgba(255,255,255,0.88);
  color: var(--text); font-family: inherit; font-size: 13px; padding: 11px 12px; outline: none; transition: all 0.15s ease;
}
.ann-textarea { resize: vertical; min-height: 112px; }
.ann-input:focus,
.ann-select:focus,
.ann-textarea:focus { border-color: rgba(245, 158, 11, 0.72); box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.12); }
.ann-inline-hint { font-size: 11px; color: var(--text-faint); }
.ann-modal-foot {
  display: flex; justify-content: flex-end; gap: 10px; padding: 16px 24px 22px;
}
.ann-foot-cancel,
.ann-foot-save {
  min-width: 112px; height: 42px; border-radius: 999px; border: none; font-size: 13px; font-family: inherit; cursor: pointer; transition: all 0.15s ease;
}
.ann-foot-cancel {
  background: rgba(226, 232, 240, 0.72); color: var(--text-muted);
}
.ann-foot-cancel:hover { background: rgba(203, 213, 225, 0.9); color: var(--text); }
.ann-foot-save {
  background: linear-gradient(135deg, #F59E0B, #C8392B); color: #fff; box-shadow: 0 12px 28px rgba(200, 57, 43, 0.22);
}
.ann-foot-save:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 16px 34px rgba(200, 57, 43, 0.28); }
.ann-foot-save:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.audit-head { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.audit-tabs { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.06s both; }
.audit-list { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.12s both; }

/* dark mode */
:root.dark .hact-export {
  background: #2a2a28;
  color: var(--text);
  border-color: var(--border);
}
:root.dark .hact-export:hover:not(:disabled) { background: #333331; }
:root.dark .hact-export.done { background: #2a2a28; color: #66bb6a; border-color: rgba(102,187,106,0.4); }</style>
