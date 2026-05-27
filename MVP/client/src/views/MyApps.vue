<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const auth = () => ({ headers: { Authorization: `Bearer ${token()}` } })

const apps = ref([])
const loading = ref(false)

async function fetchApps() {
  loading.value = true
  try {
    const { data } = await axios.get(`${API}/applications`, auth())
    apps.value = data.data || []
  } catch (e) {
    ElMessage.error('加载失败')
  } finally {
    loading.value = false
  }
}

onMounted(fetchApps)

async function doRevoke(app) {
  try {
    await ElMessageBox.confirm('确认撤回此申报？', '撤回')
    await axios.delete(`${API}/applications/${app.id}`, auth())
    ElMessage.success('已撤回')
    fetchApps()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e.response?.data?.message || '撤回失败')
  }
}

async function doAppeal(app) {
  try {
    const { value: reason } = await ElMessageBox.prompt('请输入申诉理由', '申诉')
    if (!reason) return
    await axios.post(`${API}/appeals`, {
      application_id: app.id,
      reason,
    }, auth())
    ElMessage.success('申诉已提交')
    fetchApps()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('申诉失败')
  }
}

const statusMap = { pending: '待审核', approved: '已通过', rejected: '已驳回', appealing: '申诉中' }
const statusClass = { pending: 'pending', approved: 'approved', rejected: 'rejected', appealing: 'appealing' }

function goBack() { router.push('/home') }
</script>

<template>
  <div class="page-root">
    <header class="page-head">
      <button class="back-btn" @click="goBack">← 返回</button>
      <h1 class="page-title">我的申请</h1>
    </header>

    <div class="app-list">
      <div v-for="app in apps" :key="app.id" class="app-card">
        <div class="app-header">
          <span class="app-metric">{{ app.metric_name }}</span>
          <span class="status-badge" :class="statusClass[app.status]">{{ statusMap[app.status] }}</span>
        </div>
        <div class="app-body">
          <div class="app-row"><span class="label">自评分</span><span>{{ app.score_claimed }}</span></div>
          <div class="app-row" v-if="app.score_approved !== null"><span class="label">审批分</span><span>{{ app.score_approved }}</span></div>
          <div class="app-row" v-if="app.review_remark"><span class="label">审批备注</span><span>{{ app.review_remark }}</span></div>
          <div class="app-row"><span class="label">提交时间</span><span>{{ new Date(app.created_at).toLocaleString() }}</span></div>
          <div class="app-row" v-if="app.reviewed_at"><span class="label">审核时间</span><span>{{ new Date(app.reviewed_at).toLocaleString() }}</span></div>
        </div>
        <div class="app-actions">
          <button v-if="app.status === 'pending'" class="btn-sm" @click="doRevoke(app)">撤回</button>
          <button v-if="app.status === 'rejected'" class="btn-sm primary" @click="doAppeal(app)">申诉</button>
        </div>
      </div>
      <div v-if="!apps.length && !loading" class="empty">暂无申请记录</div>
    </div>
  </div>
</template>

<style scoped>
.page-root { max-width: 800px; margin: 0 auto; padding: 24px; }
.page-head { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.back-btn { background: none; border: none; font-size: 14px; color: var(--text-muted); cursor: pointer; }
.back-btn:hover { color: #C8392B; }
.page-title { font-size: 20px; font-weight: 700; }

.app-list { display: flex; flex-direction: column; gap: 12px; }
.app-card { background: var(--bg-card); border-radius: 8px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.app-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.app-metric { font-size: 16px; font-weight: 600; }
.app-body { margin-bottom: 12px; }
.app-row { display: flex; gap: 12px; font-size: 13px; margin-bottom: 4px; }
.app-row .label { color: var(--text-muted); min-width: 70px; }
.app-actions { display: flex; gap: 8px; }
.btn-sm { padding: 4px 14px; border: 1px solid var(--border); border-radius: 3px; font-size: 12px; cursor: pointer; background: transparent; color: var(--text); }
.btn-sm:hover { border-color: #C8392B; color: #C8392B; }
.btn-sm.primary { border-color: #C8392B; color: #C8392B; }
.btn-sm.primary:hover { background: #C8392B; color: #fff; }

.status-badge { padding: 2px 10px; border-radius: 10px; font-size: 12px; font-weight: 500; }
.status-badge.pending { background: #FFF3E0; color: #E65100; }
.status-badge.approved { background: #E8F5E9; color: #2E7D32; }
.status-badge.rejected { background: #FFEBEE; color: #C62828; }
.status-badge.appealing { background: #E3F2FD; color: #1565C0; }

.empty { text-align: center; padding: 48px; color: var(--text-faint); }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
</style>
