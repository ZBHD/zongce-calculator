<script setup>
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const auth = () => ({ headers: { Authorization: `Bearer ${token()}` } })

const semesters = ref([])
const showDialog = ref(false)
const form = reactive({ name: '', start_date: '', end_date: '', submit_deadline: '' })
const editing = ref(null)

async function fetchSemesters() {
  try {
    const { data } = await axios.get(`${API}/semesters`, auth())
    semesters.value = data.data || []
  } catch (e) { console.error(e) }
}

onMounted(fetchSemesters)

function openCreate() {
  editing.value = null
  form.name = ''; form.start_date = ''; form.end_date = ''; form.submit_deadline = ''
  showDialog.value = true
}

function openEdit(s) {
  editing.value = s.id
  form.name = s.name; form.start_date = s.start_date || ''; form.end_date = s.end_date || ''; form.submit_deadline = s.submit_deadline || ''
  showDialog.value = true
}

async function doSave() {
  if (!form.name) return ElMessage.warning('请输入学期名称')
  try {
    if (editing.value) {
      await axios.put(`${API}/semesters/${editing.value}`, form, auth())
    } else {
      await axios.post(`${API}/semesters`, form, auth())
    }
    ElMessage.success('保存成功')
    showDialog.value = false
    fetchSemesters()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '保存失败')
  }
}

async function doActivate(id) {
  try {
    await axios.put(`${API}/semesters/${id}`, { is_active: 1 }, auth())
    ElMessage.success('已激活')
    fetchSemesters()
  } catch (e) { ElMessage.error('激活失败') }
}

async function doDelete(id) {
  try {
    await ElMessageBox.confirm('确认删除此学期？', '删除')
    await axios.delete(`${API}/semesters/${id}`, auth())
    ElMessage.success('已删除')
    fetchSemesters()
  } catch (e) { if (e !== 'cancel') ElMessage.error('删除失败') }
}

function goBack() { router.push('/home') }
</script>

<template>
  <div class="page-root">
    <header class="page-head">
      <button class="back-btn" @click="goBack">← 返回</button>
      <h1 class="page-title">学期管理</h1>
      <button class="btn btn-primary" @click="openCreate" style="margin-left:auto">+ 新建学期</button>
    </header>

    <div class="sem-list">
      <div v-for="s in semesters" :key="s.id" class="sem-card" :class="{ active: s.is_active }">
        <div class="sem-indicator"></div>
        <div class="sem-body">
          <div class="sem-name">{{ s.name }}</div>
          <div class="sem-dates">
            <span v-if="s.start_date">{{ s.start_date }} ~ {{ s.end_date || '未设置' }}</span>
            <span v-if="s.submit_deadline">截止：{{ s.submit_deadline }}</span>
          </div>
          <div class="sem-status">
            <span v-if="s.is_active" class="badge active">激活中</span>
            <span v-else class="badge inactive">未激活</span>
          </div>
        </div>
        <div class="sem-actions">
          <button v-if="!s.is_active" class="btn-sm" @click="doActivate(s.id)">激活</button>
          <button class="btn-sm" @click="openEdit(s)">编辑</button>
          <button class="btn-sm danger" @click="doDelete(s.id)">删除</button>
        </div>
      </div>
      <div v-if="!semesters.length" class="empty">暂无学期，请新建</div>
    </div>

    <!-- 弹窗 -->
    <div v-if="showDialog" class="modal-mask" @click.self="showDialog = false">
      <div class="modal-box">
        <h3 class="modal-title">{{ editing ? '编辑学期' : '新建学期' }}</h3>
        <div class="field-group">
          <label class="field-label">学期名称</label>
          <input v-model="form.name" class="field-input" placeholder="如：2024-2025第一学期" />
        </div>
        <div class="field-group">
          <label class="field-label">开始日期</label>
          <input v-model="form.start_date" type="date" class="field-input" />
        </div>
        <div class="field-group">
          <label class="field-label">结束日期</label>
          <input v-model="form.end_date" type="date" class="field-input" />
        </div>
        <div class="field-group">
          <label class="field-label">填报截止日期</label>
          <input v-model="form.submit_deadline" type="date" class="field-input" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-outline" @click="showDialog = false">取消</button>
          <button class="btn btn-primary" @click="doSave">保存</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page-root { max-width: 800px; margin: 0 auto; padding: 24px; }
.page-head { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.back-btn { background: none; border: none; font-size: 14px; color: var(--text-muted); cursor: pointer; }
.page-title { font-size: 20px; font-weight: 700; }

.btn { padding: 8px 16px; border: 1px solid var(--border); border-radius: 4px; font-size: 13px; cursor: pointer; }
.btn-primary { background: #C8392B; color: #fff; border-color: #C8392B; }
.btn-primary:hover { background: #a82e24; }
.btn-outline { background: transparent; color: var(--text); }
.btn-outline:hover { border-color: #C8392B; color: #C8392B; }

.sem-list { display: flex; flex-direction: column; gap: 12px; }
.sem-card { display: flex; align-items: center; background: var(--bg-card); border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.06); animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.sem-indicator { width: 4px; align-self: stretch; background: var(--border); }
.sem-card.active .sem-indicator { background: #4CAF50; }
.sem-body { flex: 1; padding: 16px 20px; }
.sem-name { font-size: 16px; font-weight: 600; margin-bottom: 4px; }
.sem-dates { font-size: 12px; color: var(--text-muted); display: flex; gap: 16px; }
.sem-status { margin-top: 6px; }
.badge { padding: 2px 10px; border-radius: 10px; font-size: 11px; }
.badge.active { background: #E8F5E9; color: #2E7D32; }
.badge.inactive { background: #f5f5f5; color: #999; }
.sem-actions { display: flex; gap: 6px; padding: 16px; }
.btn-sm { padding: 4px 10px; border: 1px solid var(--border); border-radius: 3px; font-size: 12px; cursor: pointer; background: transparent; color: var(--text); }
.btn-sm:hover { border-color: #C8392B; color: #C8392B; }
.btn-sm.danger:hover { background: #C8392B; color: #fff; }
.empty { text-align: center; padding: 48px; color: var(--text-faint); }

.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 100; backdrop-filter: blur(4px); }
.modal-box { background: var(--bg-card); border-radius: 8px; padding: 32px; width: 440px; max-width: 90vw; animation: pageFadeUp 0.25s ease; }
.modal-title { font-size: 18px; font-weight: 700; margin-bottom: 20px; }
.field-group { margin-bottom: 16px; }
.field-label { display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px; }
.field-input { width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: 4px; font-size: 14px; background: var(--bg); color: var(--text); }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 24px; }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
</style>
