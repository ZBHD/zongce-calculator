<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const auth = () => ({ headers: { Authorization: `Bearer ${token()}` } })

const activeTab = ref('pending')
const apps = ref([])
const appeals = ref([])
const loading = ref(false)
const selected = ref([])

async function fetchApps() {
  loading.value = true
  try {
    const status = activeTab.value === 'pending' ? 'pending' : activeTab.value === 'appealing' ? 'appealing' : ''
    const params = status ? { status } : {}
    const { data } = await axios.get(`${API}/applications`, { params, ...auth() })
    apps.value = data.data || []
  } catch (e) {
    ElMessage.error('加载失败')
  } finally {
    loading.value = false
  }
}

async function fetchAppeals() {
  try {
    const { data } = await axios.get(`${API}/appeals?status=pending`, auth())
    appeals.value = data.data || []
  } catch (e) { console.error(e) }
}

onMounted(() => { fetchApps(); fetchAppeals() })

async function doReview(id, status) {
  try {
    const remark = status === 'rejected'
      ? await ElMessageBox.prompt('请输入驳回理由', '审核')
      : ''
    await axios.put(`${API}/applications/${id}/review`, { status, review_remark: remark?.value || remark || '' }, auth())
    ElMessage.success(status === 'approved' ? '已通过' : '已驳回')
    fetchApps()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('操作失败')
  }
}

async function doBatchReview() {
  if (!selected.value.length) return ElMessage.warning('请先勾选')
  try {
    await axios.put(`${API}/applications/batch-review`, {
      ids: selected.value.map(a => a.id),
      status: 'approved',
    }, auth())
    ElMessage.success(`已批量通过 ${selected.value.length} 条`)
    selected.value = []
    fetchApps()
  } catch (e) {
    ElMessage.error('批量审核失败')
  }
}

async function doHandleAppeal(id, status) {
  try {
    const remark = status === 'rejected'
      ? await ElMessageBox.prompt('请输入处理理由', '处理申诉')
      : ''
    await axios.put(`${API}/appeals/${id}`, { status, handler_remark: remark?.value || remark || '' }, auth())
    ElMessage.success('已处理')
    fetchAppeals(); fetchApps()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('操作失败')
  }
}

function toggleSelect(app) {
  const idx = selected.value.findIndex(a => a.id === app.id)
  if (idx >= 0) selected.value.splice(idx, 1)
  else selected.value.push(app)
}

function goBack() { router.push('/home') }
</script>

<template>
  <div class="page-root">
    <header class="page-head">
      <button class="back-btn" @click="goBack">← 返回</button>
      <h1 class="page-title">审核管理</h1>
    </header>

    <div class="tabs">
      <button :class="['tab', { active: activeTab === 'pending' }]" @click="activeTab = 'pending'; fetchApps()">待审核</button>
      <button :class="['tab', { active: activeTab === 'appealing' }]" @click="activeTab = 'appealing'; fetchApps()">申诉中</button>
      <button :class="['tab', { active: activeTab === 'reviewed' }]" @click="activeTab = 'reviewed'; fetchApps()">已审核</button>
    </div>

    <div class="toolbar" v-if="activeTab === 'pending'">
      <button class="btn btn-primary" :disabled="!selected.length" @click="doBatchReview">批量通过 ({{ selected.length }})</button>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th v-if="activeTab === 'pending'"><input type="checkbox" @change="e => selected = e.target.checked ? [...apps] : []" /></th>
            <th>学号</th><th>姓名</th><th>指标</th><th>自评分</th><th>状态</th><th>提交时间</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="app in apps" :key="app.id">
            <td v-if="activeTab === 'pending'"><input type="checkbox" :checked="selected.some(a => a.id === app.id)" @change="toggleSelect(app)" /></td>
            <td>{{ app.student_id }}</td>
            <td>{{ app.student_name }}</td>
            <td>{{ app.metric_name }}</td>
            <td>{{ app.score_claimed }}</td>
            <td><span class="status-badge" :class="app.status">{{ { pending:'待审核', approved:'已通过', rejected:'已驳回', appealing:'申诉中' }[app.status] }}</span></td>
            <td>{{ new Date(app.created_at).toLocaleString() }}</td>
            <td class="actions">
              <template v-if="app.status === 'pending'">
                <button class="btn-sm success" @click="doReview(app.id, 'approved')">通过</button>
                <button class="btn-sm danger" @click="doReview(app.id, 'rejected')">驳回</button>
              </template>
              <span v-else-if="app.status === 'rejected' || app.status === 'appealing'" class="review-remark">{{ app.review_remark || '-' }}</span>
              <span v-else>-</span>
            </td>
          </tr>
          <tr v-if="!apps.length"><td :colspan="activeTab === 'pending' ? 8 : 7" class="empty">暂无数据</td></tr>
        </tbody>
      </table>
    </div>

    <!-- 申诉列表 -->
    <div v-if="activeTab === 'appealing' && appeals.length" class="appeals-section">
      <h3 class="section-title">待处理申诉</h3>
      <div v-for="ap in appeals" :key="ap.id" class="appeal-card">
        <div class="appeal-info">
          <span class="appeal-student">{{ ap.student_name }} ({{ ap.student_id }})</span>
          <span class="appeal-metric">{{ ap.metric_name }}</span>
        </div>
        <p class="appeal-reason">{{ ap.reason }}</p>
        <div class="appeal-actions">
          <button class="btn-sm success" @click="doHandleAppeal(ap.id, 'approved')">通过</button>
          <button class="btn-sm danger" @click="doHandleAppeal(ap.id, 'rejected')">驳回</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page-root { max-width: 960px; margin: 0 auto; padding: 24px; }
.page-head { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.back-btn { background: none; border: none; font-size: 14px; color: var(--text-muted); cursor: pointer; }
.back-btn:hover { color: #C8392B; }
.page-title { font-size: 20px; font-weight: 700; }

.tabs { display: flex; gap: 0; margin-bottom: 16px; border-bottom: 2px solid var(--border); animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.05s both; }
.tab { padding: 10px 20px; border: none; background: transparent; font-size: 14px; cursor: pointer; color: var(--text-muted); border-bottom: 2px solid transparent; margin-bottom: -2px; transition: all 0.15s; }
.tab.active { color: #C8392B; border-bottom-color: #C8392B; }
.tab:hover { color: var(--text); }

.toolbar { margin-bottom: 16px; }
.btn { padding: 8px 16px; border: 1px solid var(--border); border-radius: 4px; font-size: 13px; cursor: pointer; background: var(--bg-card); color: var(--text); }
.btn-primary { background: #C8392B; color: #fff; border-color: #C8392B; }
.btn-primary:hover { background: #a82e24; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }

.table-wrap { overflow-x: auto; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.data-table { width: 100%; border-collapse: collapse; background: var(--bg-card); border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
.data-table th { padding: 12px 16px; text-align: left; font-size: 12px; color: var(--text-muted); border-bottom: 1px solid var(--border); background: var(--bg); }
.data-table td { padding: 12px 16px; font-size: 14px; border-bottom: 1px solid var(--border); }
.data-table tr:last-child td { border-bottom: none; }
.empty { text-align: center; color: var(--text-faint); padding: 32px; }
.actions { display: flex; gap: 6px; }
.btn-sm { padding: 4px 10px; border: 1px solid var(--border); border-radius: 3px; font-size: 12px; cursor: pointer; background: transparent; color: var(--text); }
.btn-sm.success:hover { border-color: #4CAF50; background: #4CAF50; color: #fff; }
.btn-sm.danger:hover { border-color: #C8392B; background: #C8392B; color: #fff; }
.review-remark { font-size: 12px; color: var(--text-faint); }

.status-badge { padding: 2px 8px; border-radius: 10px; font-size: 11px; }
.status-badge.pending { background: #FFF3E0; color: #E65100; }
.status-badge.approved { background: #E8F5E9; color: #2E7D32; }
.status-badge.rejected { background: #FFEBEE; color: #C62828; }
.status-badge.appealing { background: #E3F2FD; color: #1565C0; }

.appeals-section { margin-top: 32px; }
.section-title { font-size: 16px; font-weight: 700; margin-bottom: 12px; }
.appeal-card { background: var(--bg-card); border-radius: 6px; padding: 16px; margin-bottom: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
.appeal-info { display: flex; gap: 12px; margin-bottom: 8px; }
.appeal-student { font-weight: 600; font-size: 14px; }
.appeal-metric { font-size: 13px; color: var(--text-muted); }
.appeal-reason { font-size: 13px; color: var(--text-muted); line-height: 1.6; margin-bottom: 12px; }
.appeal-actions { display: flex; gap: 8px; }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
</style>
