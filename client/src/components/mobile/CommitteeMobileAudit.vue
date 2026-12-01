<script setup>
import { computed, ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'
import {
  tierOptionsOf,
  tierIdOfRow,
  tierLabelOfRow,
  collectAttachmentUrls,
  useAttachmentPreviews,
} from '../../composables/useAuditReview'

const route = useRoute()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')

// 支持从路由 query 参数设置初始 tab
const VALID_TABS = ['pending', 'appealing', 'reviewed']
const activeTab = ref(VALID_TABS.includes(route.query.tab) ? route.query.tab : 'pending')
const tabs = [
  { key: 'pending',   label: '待审核' },
  { key: 'appealing', label: '申诉中' },
  { key: 'reviewed',  label: '已审核' },
]

const pendingList   = ref([])
const appealingList = ref([])
const reviewedList  = ref([])
const loading = ref(false)

const detail      = ref(null)
const imageViewer = ref(null)
const approvedScore = ref(0)
// 认定档位：学生按某档申报，审核人可按实际材料判为同类型的另一档（上调/下调同理），
// 分值一律由服务端按指标 score_config 反算并做累计上限裁剪。
const revisedTier = ref('')

function onTierChange() {
  const opt = tierOptionsOf(detail.value).find(o => o.key === revisedTier.value)
  if (opt) approvedScore.value = Number(opt.score)
}
function isTierChanged() {
  return detail.value?.score_type === 'tiered'
    && !!revisedTier.value && revisedTier.value !== tierIdOfRow(detail.value)
}
const reviewRemark  = ref('')
const submitting    = ref(false)

const {
  attachmentSrc,
  clearAttachmentPreviewUrls,
  loadAttachment,
  preloadAttachments,
} = useAttachmentPreviews(detail, () => { imageViewer.value = null })

const detailAttachmentUrls = computed(() => collectAttachmentUrls(detail.value))

async function openImage(url) {
  const source = await loadAttachment(url)
  if (source) imageViewer.value = source
  else ElMessage.error('附件加载失败')
}

async function fetchAll() {
  loading.value = true
  try {
    const [p, ap, a, r, appealResponse] = await Promise.all([
      axios.get(`${API}/applications?status=pending`,   { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=appealing`, { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=approved`,  { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=rejected`,  { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/appeals?status=pending`,         { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: { data: [] } })),
    ])
    const appealByApplicationId = new Map()
    for (const appeal of appealResponse?.data?.data || []) {
      const key = String(appeal.application_id)
      if (!appealByApplicationId.has(key)) appealByApplicationId.set(key, appeal)
    }
    pendingList.value   = p.data.data  || []
    appealingList.value = (ap.data.data || []).map(app => {
      const appeal = appealByApplicationId.get(String(app.id))
      return {
        ...app,
        appeal_id: appeal?.id || null,
        appeal_attachment_urls: appeal?.attachment_urls || null,
      }
    })
    reviewedList.value  = [...(a.data.data || []), ...(r.data.data || [])]
      .sort((a, b) => new Date(b.reviewed_at || b.created_at) - new Date(a.reviewed_at || a.created_at))
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  loading.value = false
}

function openDetail(app) {
  clearAttachmentPreviewUrls()
  detail.value = app
  approvedScore.value = app.score_claimed ?? 0
  revisedTier.value   = tierIdOfRow(app)
  reviewRemark.value  = app.review_remark || ''
  preloadAttachments(app)
}

async function doReview(action) {
  if (!detail.value) return
  const app = detail.value
  const status = action === 'approve' ? 'approved' : 'rejected'
  // 服务端要求改档位必须写明依据（≥5 字）；在客户端先拦一次，
  // 避免审核人在手机上填完才发现被拒。
  if (action === 'approve' && isTierChanged() && (reviewRemark.value || '').trim().length < 5) {
    ElMessage.warning('改正档位时请填写审核意见（至少 5 个字）说明依据')
    return
  }
  const isAppeal = app.status === 'appealing'
  if (isAppeal && !app.appeal_id) {
    ElMessage.error('未找到待处理的申诉记录')
    return
  }
  submitting.value = true
  try {
    const headers = { Authorization: `Bearer ${token()}` }
    let reviewRes = null
    if (isAppeal) {
      reviewRes = (await axios.put(`${API}/appeals/${app.appeal_id}/handle`, {
        status,
        score_approved: action === 'approve' ? Number(approvedScore.value) : undefined,
        handler_remark: reviewRemark.value.trim() || undefined,
      }, { headers })).data
    } else {
      reviewRes = (await axios.put(`${API}/applications/${app.id}/review`, {
        status,
        score_approved: action === 'approve' ? Number(approvedScore.value) : undefined,
        review_remark: reviewRemark.value.trim() || undefined,
        // 改档位：只传档位标识；分值与档位名由服务端按指标配置生成（不采信前端）
        ...(action === 'approve' && isTierChanged()
          ? (() => {
              const opt = tierOptionsOf(detail.value).find(o => o.key === revisedTier.value)
              return opt ? { tiered_key: opt.configKey, ...(opt.rank ? { tiered_rank: opt.rank } : {}) } : {}
            })()
          : {}),
      }, { headers })).data
    }
    closeDetail()
    await fetchAll()
    // warnings 里是累计上限裁剪结果（如「已累计 6 分，上限 8 分，本次最多可加 2 分」）。
    // 此前直接丢弃，审核人会以为批准的就是界面上填的分值。
    if (reviewRes?.warnings?.length) {
      ElMessage.warning({ message: reviewRes.warnings.join('\n'), duration: 6000, showClose: true })
    } else {
      ElMessage.success(status === 'approved' ? '已通过' : '已驳回')
    }
  } catch (e) {
    ElMessage.error('操作失败：' + (e.response?.data?.message || e.message))
  } finally {
    submitting.value = false
  }
}

function closeDetail() {
  detail.value = null
  clearAttachmentPreviewUrls()
}

function fmtDate(s) { return s ? s.slice(0, 10) : '' }
/** 审核时间要精确到分钟：同一天多名班委审同一条，只显示日期分不清先后。 */
function fmtDateTime(s) {
  if (!s) return ''
  const d = new Date(String(s).replace(' ', 'T'))
  if (Number.isNaN(d.getTime())) return String(s).slice(0, 16)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const statusMap = {
  pending:   { label: '待审核', color: '#C8392B' },
  approved:  { label: '已通过', color: '#2E7D52' },
  rejected:  { label: '已驳回', color: '#888' },
  appealing: { label: '申诉中', color: '#1A6EA8' },
}

onMounted(fetchAll)
</script>

<template>
  <div class="cma-root">
    <!-- 顶部标题 -->
    <header class="cma-header">
      <h1 class="cma-title">班级审核</h1>
    </header>
    <div class="cma-divider"></div>

    <!-- Tab 切换 -->
    <div class="cma-tabs">
      <button
        v-for="t in tabs"
        :key="t.key"
        class="cma-tab"
        :class="{ active: activeTab === t.key }"
        @click="activeTab = t.key"
      >
        {{ t.label }}
        <span v-if="t.key === 'pending' && pendingList.length" class="cma-badge">{{ pendingList.length }}</span>
        <span v-if="t.key === 'appealing' && appealingList.length" class="cma-badge cma-badge-blue">{{ appealingList.length }}</span>
      </button>
    </div>

    <!-- 加载中 -->
    <div v-if="loading" class="cma-empty">加载中…</div>

    <!-- 待审核列表 -->
    <div v-else-if="activeTab === 'pending'">
      <div v-if="!pendingList.length" class="cma-empty">暂无待审核申请</div>
      <div v-else class="cma-list">
        <div
          v-for="(app, i) in pendingList"
          :key="app.id"
          class="cma-row"
          :style="{ animationDelay: (i * 0.03) + 's' }"
          @click="openDetail(app)"
        >
          <div class="cma-row-main">
            <div class="cma-metric">{{ app.metric_name }}</div>
            <div class="cma-score-chip">{{ app.score_claimed }} 分</div>
          </div>
          <div class="cma-row-sub">
            <span class="cma-who">{{ app.student_name || app.student_id }}</span>
            <span class="cma-date">{{ fmtDate(app.created_at) }}</span>
          </div>
          <div v-if="app.remark" class="cma-remark">{{ app.remark }}</div>
        </div>
      </div>
    </div>

    <!-- 申诉中列表 -->
    <div v-else-if="activeTab === 'appealing'">
      <div v-if="!appealingList.length" class="cma-empty">暂无申诉</div>
      <div v-else class="cma-list">
        <div
          v-for="(app, i) in appealingList"
          :key="app.id"
          class="cma-row"
          :style="{ animationDelay: (i * 0.03) + 's' }"
          @click="openDetail(app)"
        >
          <div class="cma-row-main">
            <div class="cma-metric">{{ app.metric_name }}</div>
            <div class="cma-score-chip cma-chip-blue">申诉中</div>
          </div>
          <div class="cma-row-sub">
            <span class="cma-who">{{ app.student_name || app.student_id }}</span>
            <span class="cma-date">{{ fmtDate(app.created_at) }}</span>
          </div>
          <div v-if="app.appeal_reason" class="cma-appeal-reason">申诉理由：{{ app.appeal_reason }}</div>
        </div>
      </div>
    </div>

    <!-- 已审核列表 -->
    <div v-else-if="activeTab === 'reviewed'">
      <div v-if="!reviewedList.length" class="cma-empty">暂无已审核记录</div>
      <div v-else class="cma-list">
        <div
          v-for="(app, i) in reviewedList"
          :key="app.id"
          class="cma-row"
          :style="{ animationDelay: (i * 0.03) + 's' }"
          @click="openDetail(app)"
        >
          <div class="cma-row-main">
            <div class="cma-metric">{{ app.metric_name }}</div>
            <div
              class="cma-score-chip"
              :style="{ color: statusMap[app.status]?.color, background: `${statusMap[app.status]?.color}14` }"
            >{{ statusMap[app.status]?.label }}</div>
          </div>
          <div class="cma-row-sub">
            <span class="cma-who">{{ app.student_name || app.student_id }}</span>
            <span v-if="app.score_approved != null" class="cma-approved-score">通过 {{ app.score_approved }} 分</span>
            <!-- 审核人：一个班有多名班委，「已审核」里不写是谁审的，出了问题无法追溯。
                 接口一直返回 reviewer_name，只是移动端没渲染。（与桌面端「审核员 · 时间」同口径） -->
            <span v-if="app.reviewer_name" class="cma-reviewer">审核人 {{ app.reviewer_name }}</span>
            <span class="cma-date">{{ fmtDate(app.reviewed_at) }}</span>
          </div>
          <div v-if="app.review_remark" class="cma-remark">{{ app.review_remark }}</div>
        </div>
      </div>
    </div>

    <!-- 审核详情 Sheet -->
    <transition name="sheet">
      <div v-if="detail" class="cma-overlay" @click.self="closeDetail">
        <div class="cma-sheet">
          <div class="cma-sheet-tag">申报详情</div>
          <div class="cma-sheet-title">{{ detail.metric_name }}</div>

          <div class="cma-sheet-meta">
            <div class="cma-meta-row">
              <span class="cma-meta-label">申请人</span>
              <span class="cma-meta-val">
                {{ detail.student_name || '未知' }}
                <!-- 姓名是主要识别信息；学号作次要信息保留，便于同名时核对 -->
                <span v-if="detail.student_id" class="cma-meta-sub">{{ detail.student_id }}</span>
              </span>
            </div>
            <div class="cma-meta-row">
              <span class="cma-meta-label">申报分</span>
              <span class="cma-meta-val">{{ detail.score_claimed }} 分</span>
            </div>
            <!-- 一个班有多名班委，谁审的、什么时候审的必须能查到，否则出了问题无从追溯 -->
            <div class="cma-meta-row" v-if="detail.reviewer_name || detail.reviewed_at">
              <span class="cma-meta-label">审核人</span>
              <span class="cma-meta-val">
                {{ detail.reviewer_name || '—' }}
                <span v-if="detail.reviewed_at" class="cma-meta-sub">{{ fmtDateTime(detail.reviewed_at) }}</span>
              </span>
            </div>
            <div class="cma-meta-row" v-if="detail.review_remark">
              <span class="cma-meta-label">审核意见</span>
              <span class="cma-meta-val">{{ detail.review_remark }}</span>
            </div>
            <div class="cma-meta-row" v-if="detail.remark">
              <span class="cma-meta-label">备注</span>
              <span class="cma-meta-val">{{ detail.remark }}</span>
            </div>
            <div class="cma-meta-row" v-if="detail.appeal_reason">
              <span class="cma-meta-label">申诉理由</span>
              <span class="cma-meta-val" style="color:#1A6EA8">{{ detail.appeal_reason }}</span>
            </div>
          </div>

          <!-- 附件图片 -->
          <div v-if="detailAttachmentUrls.length" class="cma-attachments">
            <div class="cma-att-label">证明材料</div>
            <div class="cma-att-grid">
              <template v-for="url in detailAttachmentUrls" :key="url">
                <img
                  v-if="attachmentSrc(url)"
                  :src="attachmentSrc(url)"
                  class="cma-att-img"
                  alt="证明材料缩略图"
                  @click="openImage(url)"
                />
                <div v-else class="cma-att-img cma-att-loading" @click="openImage(url)">加载中…</div>
              </template>
            </div>
          </div>

          <!-- 审核操作（仅 pending 和 appealing 状态可操作） -->
          <template v-if="detail.status === 'pending' || detail.status === 'appealing'">
            <!-- 认定档位：学生报的档位与审核人改判的档位 -->
            <div class="cma-review-block" v-if="detail.score_type === 'tiered'">
              <label class="cma-field-label">认定档位</label>
              <select class="cma-tier-select" v-model="revisedTier" @change="onTierChange">
                <option v-for="opt in tierOptionsOf(detail)" :key="opt.key" :value="opt.key">
                  {{ opt.label }}（+{{ opt.score }} 分）
                </option>
              </select>
              <div class="cma-tier-origin">学生申报：{{ tierLabelOfRow(detail) }}</div>
              <div class="cma-tier-changed" v-if="isTierChanged()">已改正档位，分数已按新档位更新；该改动会记入审计留痕</div>
            </div>
            <div class="cma-review-block">
              <label class="cma-field-label">通过分数</label>
              <input
                type="number"
                class="cma-score-input"
                v-model.number="approvedScore"
                :min="0"
                step="0.5"
              />
            </div>
            <div class="cma-review-block">
              <label class="cma-field-label">审核意见（选填）</label>
              <textarea
                class="cma-remark-input"
                v-model="reviewRemark"
                placeholder="填写意见或驳回理由…"
                rows="3"
              ></textarea>
            </div>
            <div class="cma-sheet-actions">
              <button class="cma-btn cma-btn-approve" :disabled="submitting" @click="doReview('approve')">
                {{ submitting ? '提交中…' : '通过' }}
              </button>
              <button class="cma-btn cma-btn-reject" :disabled="submitting" @click="doReview('reject')">
                驳回
              </button>
            </div>
          </template>

          <button class="cma-btn" @click="closeDetail">关闭</button>
        </div>
      </div>
    </transition>

    <!-- 图片查看器 -->
    <transition name="fade">
      <div v-if="imageViewer" class="cma-img-viewer" @click="imageViewer = null">
        <img :src="imageViewer" class="cma-img-full" />
      </div>
    </transition>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');

@keyframes fadeUp {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes rowIn {
  from { opacity: 0; transform: translateY(6px); }
  to   { opacity: 1; transform: translateY(0); }
}

.cma-root { min-height: 100%; background: var(--bg); padding-bottom: 32px; }

.cma-header { padding: 24px 20px 14px; animation: fadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both; }
.cma-title { font-family: 'Lora', serif; font-size: 26px; font-weight: 400; color: var(--text); margin: 0; }
.cma-divider { height: 1px; background: var(--border); margin: 0 20px; }

.cma-tabs {
  display: flex;
  padding: 0 20px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
  animation: fadeUp 0.32s cubic-bezier(0.22,1,0.36,1) 0.04s both;
}
.cma-tab {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px;
  padding: 12px 0; background: none; border: none;
  border-bottom: 2px solid transparent;
  font-size: 13px; color: var(--text-faint); cursor: pointer;
  transition: all 0.15s; margin-bottom: -1px;
}
.cma-tab.active { color: var(--text); border-bottom-color: var(--text); font-weight: 600; }
.cma-badge { font-size: 10px; padding: 1px 5px; border-radius: 10px; background: rgba(200,57,43,0.12); color: #C8392B; font-weight: 700; }
.cma-badge-blue { background: rgba(26,110,168,0.12); color: #1A6EA8; }

.cma-empty { padding: 48px 20px; text-align: center; color: var(--text-faint); font-size: 14px; }
.cma-list { padding: 0 20px; }
.cma-row { padding: 14px 0; border-bottom: 1px solid var(--border); cursor: pointer; animation: rowIn 0.36s cubic-bezier(0.22,1,0.36,1) both; }
.cma-row:active { opacity: 0.6; }
.cma-row-main { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 5px; }
.cma-metric { font-size: 14px; font-weight: 600; color: var(--text); flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cma-score-chip { font-size: 11px; padding: 2px 8px; border-radius: 20px; background: rgba(200,57,43,0.10); color: #C8392B; flex-shrink: 0; font-weight: 600; }
.cma-chip-blue { background: rgba(26,110,168,0.10); color: #1A6EA8; }
.cma-row-sub { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cma-who { font-size: 12px; color: var(--text-muted); }
.cma-approved-score { font-size: 12px; color: #2E7D52; }
.cma-date { font-size: 11px; color: var(--text-faint); margin-left: auto; }
.cma-reviewer { font-size: 11px; color: var(--text-faint); }
.cma-remark { font-size: 12px; color: var(--text-faint); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cma-appeal-reason { font-size: 12px; color: #1A6EA8; margin-top: 4px; line-height: 1.4; }

.cma-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 100; display: flex; align-items: flex-end; }
.cma-sheet {
  width: 100%; background: var(--bg); border-radius: 18px 18px 0 0;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; gap: 14px;
  max-height: 85vh; overflow-y: auto;
}
/* 认定档位（移动端审核改档位） */
.cma-tier-select {
  width: 100%; min-height: 40px; padding: 8px 10px;
  border: 1px solid var(--border); border-radius: 8px;
  background: var(--bg-card); color: var(--text); font-size: 14px;
}
.cma-tier-origin { margin-top: 6px; font-size: 12px; color: var(--text-faint); }
.cma-tier-changed { margin-top: 4px; font-size: 12px; color: var(--m-accent); font-weight: 600; }
.cma-att-empty { font-size: 13px; color: var(--text-faint); padding: 8px 0; }
.cma-sheet-tag { font-size: 9px; letter-spacing: 3px; text-transform: uppercase; color: var(--text-faint); }
.cma-sheet-title { font-size: 18px; font-weight: 700; color: var(--text); line-height: 1.3; }
.cma-sheet-meta { display: flex; flex-direction: column; gap: 8px; }
.cma-meta-row { display: flex; gap: 12px; align-items: flex-start; }
.cma-meta-label { font-size: 11px; color: var(--text-faint); width: 56px; flex-shrink: 0; padding-top: 1px; }
/* 次要信息（学号）：弱化但不隐藏，同名时用来核对 */
.cma-meta-sub { margin-left: 8px; font-size: 12px; color: var(--text-faint); font-weight: 400; }
.cma-meta-val { font-size: 13px; color: var(--text); line-height: 1.5; flex: 1; }

.cma-att-label { font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: var(--text-faint); margin-bottom: 8px; }
.cma-att-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.cma-att-img { width: 80px; height: 80px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border); cursor: pointer; }
.cma-att-loading { display: flex; align-items: center; justify-content: center; color: var(--text-faint); font-size: 11px; }
.cma-att-img:active { opacity: 0.7; }

.cma-review-block { display: flex; flex-direction: column; gap: 6px; }
.cma-field-label { font-size: 11px; color: var(--text-faint); letter-spacing: 0.5px; }
.cma-score-input, .cma-remark-input {
  width: 100%; padding: 10px 12px;
  border: 1px solid var(--border); border-radius: 8px;
  background: var(--bg); color: var(--text); font-size: 13px;
  box-sizing: border-box; outline: none; font-family: inherit;
}
.cma-remark-input { resize: none; line-height: 1.6; }
.cma-score-input:focus, .cma-remark-input:focus { border-color: var(--text-muted); }

.cma-sheet-actions { display: flex; gap: 10px; }
.cma-btn {
  flex: 1; padding: 13px;
  border: 1px solid var(--border); border-radius: 10px;
  font-size: 14px; background: none; color: var(--text-muted);
  cursor: pointer; transition: background 0.15s; font-family: inherit;
}
.cma-btn:active { background: var(--border); }
.cma-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.cma-btn-approve { background: var(--text); color: var(--bg); border-color: var(--text); font-weight: 600; }
.cma-btn-approve:active { opacity: 0.8; }
.cma-btn-reject { border-color: #C8392B; color: #C8392B; }
.cma-btn-reject:active { background: rgba(200,57,43,0.08); }

.cma-img-viewer { position: fixed; inset: 0; background: rgba(0,0,0,0.9); z-index: 200; display: flex; align-items: center; justify-content: center; }
.cma-img-full { max-width: 95vw; max-height: 90vh; object-fit: contain; border-radius: 4px; }

.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .cma-sheet { transition: transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .cma-sheet { transition: transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .cma-sheet, .sheet-leave-to .cma-sheet { transform: translateY(100%); }
.fade-enter-active, .fade-leave-active { transition: opacity 0.18s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
