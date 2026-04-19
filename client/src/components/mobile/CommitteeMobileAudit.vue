<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import axios from 'axios'

const route = useRoute()
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const baseUrl = API.replace('/api', '')
const resolveUrl = (url) => {
  if (!url) return ''
  if (url.startsWith('http')) {
    try {
      const u = new URL(url)
      const base = new URL(baseUrl)
      if (u.origin !== base.origin) return ''
    } catch { return '' }
    return url
  }
  if (!url.startsWith('/uploads/')) return ''
  return baseUrl + url
}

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
const reviewRemark  = ref('')
const submitting    = ref(false)

async function fetchAll() {
  loading.value = true
  try {
    const [p, ap, a, r] = await Promise.all([
      axios.get(`${API}/applications?status=pending`,   { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=appealing`, { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=approved`,  { headers: { Authorization: `Bearer ${token()}` } }),
      axios.get(`${API}/applications?status=rejected`,  { headers: { Authorization: `Bearer ${token()}` } }),
    ])
    pendingList.value   = p.data.data  || []
    appealingList.value = ap.data.data || []
    reviewedList.value  = [...(a.data.data || []), ...(r.data.data || [])]
      .sort((a, b) => new Date(b.reviewed_at || b.created_at) - new Date(a.reviewed_at || a.created_at))
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  loading.value = false
}

function openDetail(app) {
  detail.value = app
  approvedScore.value = app.score_claimed ?? 0
  reviewRemark.value  = app.review_remark || ''
}

async function doReview(action) {
  if (!detail.value) return
  submitting.value = true
  try {
    await axios.post(`${API}/applications/${detail.value.id}/review`, {
      action,
      score_approved: action === 'approve' ? Number(approvedScore.value) : undefined,
      remark: reviewRemark.value.trim() || undefined,
    }, { headers: { Authorization: `Bearer ${token()}` } })
    detail.value = null
    await fetchAll()
  } catch (e) { if (e.response?.status === 401 || e.response?.status === 403) console.error("[Auth]", e.response.status, e.config?.url) }
  submitting.value = false
}

function fmtDate(s) { return s ? s.slice(0, 10) : '' }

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
            <span class="cma-who">{{ app.user_name || app.student_id }}</span>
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
            <span class="cma-who">{{ app.user_name || app.student_id }}</span>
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
            <span class="cma-who">{{ app.user_name || app.student_id }}</span>
            <span v-if="app.score_approved != null" class="cma-approved-score">通过 {{ app.score_approved }} 分</span>
            <span class="cma-date">{{ fmtDate(app.reviewed_at) }}</span>
          </div>
          <div v-if="app.review_remark" class="cma-remark">{{ app.review_remark }}</div>
        </div>
      </div>
    </div>

    <!-- 审核详情 Sheet -->
    <transition name="sheet">
      <div v-if="detail" class="cma-overlay" @click.self="detail = null">
        <div class="cma-sheet">
          <div class="cma-sheet-tag">申报详情</div>
          <div class="cma-sheet-title">{{ detail.metric_name }}</div>

          <div class="cma-sheet-meta">
            <div class="cma-meta-row">
              <span class="cma-meta-label">申请人</span>
              <span class="cma-meta-val">{{ detail.user_name || detail.student_id }}</span>
            </div>
            <div class="cma-meta-row">
              <span class="cma-meta-label">申报分</span>
              <span class="cma-meta-val">{{ detail.score_claimed }} 分</span>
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
          <div v-if="detail.attachment_urls?.length" class="cma-attachments">
            <div class="cma-att-label">证明材料</div>
            <div class="cma-att-grid">
              <img
                v-for="url in detail.attachment_urls"
                :key="url"
                :src="resolveUrl(url)"
                class="cma-att-img"
                @click="imageViewer = resolveUrl(url)"
              />
            </div>
          </div>

          <!-- 审核操作（仅 pending 和 appealing 状态可操作） -->
          <template v-if="detail.status === 'pending' || detail.status === 'appealing'">
            <div class="cma-review-block">
              <label class="cma-field-label">通过分数</label>
              <input
                type="number"
                class="cma-score-input"
                v-model.number="approvedScore"
                :min="0"
                :max="detail.score_claimed"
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

          <button class="cma-btn" @click="detail = null">关闭</button>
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
.cma-remark { font-size: 12px; color: var(--text-faint); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cma-appeal-reason { font-size: 12px; color: #1A6EA8; margin-top: 4px; line-height: 1.4; }

.cma-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 100; display: flex; align-items: flex-end; }
.cma-sheet {
  width: 100%; background: var(--bg); border-radius: 18px 18px 0 0;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; gap: 14px;
  max-height: 85vh; overflow-y: auto;
}
.cma-sheet-tag { font-size: 9px; letter-spacing: 3px; text-transform: uppercase; color: var(--text-faint); }
.cma-sheet-title { font-size: 18px; font-weight: 700; color: var(--text); line-height: 1.3; }
.cma-sheet-meta { display: flex; flex-direction: column; gap: 8px; }
.cma-meta-row { display: flex; gap: 12px; align-items: flex-start; }
.cma-meta-label { font-size: 11px; color: var(--text-faint); width: 56px; flex-shrink: 0; padding-top: 1px; }
.cma-meta-val { font-size: 13px; color: var(--text); line-height: 1.5; flex: 1; }

.cma-att-label { font-size: 10px; letter-spacing: 2px; text-transform: uppercase; color: var(--text-faint); margin-bottom: 8px; }
.cma-att-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.cma-att-img { width: 80px; height: 80px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border); cursor: pointer; }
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
