<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = localStorage.getItem('token')
const ax = axios.create({ baseURL: API, headers: { Authorization: `Bearer ${token}` } })

const list = ref([])
const loading = ref(false)
const dialogVisible = ref(false)
const dialogMode = ref('add')
const form = ref({ id: null, name: '', start_date: '', end_date: '', submit_deadline: '' })
const saving = ref(false)

const STATUS_MAP = { active: '活跃', archived: '归档', normal: '普通' }
const STATUS_CLASS = { active: 'tag-active', archived: 'tag-archived', normal: 'tag-normal' }

async function fetchList() {
  loading.value = true
  try {
    const res = await ax.get('/semesters')
    list.value = res.data.data || res.data || []
  } catch { ElMessage.error('加载学期列表失败') }
  finally { loading.value = false }
}

onMounted(fetchList)

function openAdd() {
  form.value = { id: null, name: '', start_date: '', end_date: '', submit_deadline: '' }
  dialogMode.value = 'add'
  dialogVisible.value = true
}

function openEdit(row) {
  form.value = {
    id: row.id,
    name: row.name,
    start_date: row.start_date ? row.start_date.slice(0, 10) : '',
    end_date: row.end_date ? row.end_date.slice(0, 10) : '',
    submit_deadline: row.submit_deadline ? row.submit_deadline.slice(0, 10) : ''
  }
  dialogMode.value = 'edit'
  dialogVisible.value = true
}

async function saveSemester() {
  if (!form.value.name) return ElMessage.warning('学期名称不能为空')
  saving.value = true
  try {
    if (dialogMode.value === 'add') {
      await ax.post('/semesters', form.value)
    } else {
      await ax.put(`/semesters/${form.value.id}`, form.value)
    }
    ElMessage.success(dialogMode.value === 'add' ? '新增成功' : '更新成功')
    dialogVisible.value = false
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '操作失败') }
  finally { saving.value = false }
}

async function activateSemester(row) {
  try {
    await ax.put(`/semesters/${row.id}`, {
      ...row,
      start_date: row.start_date ? row.start_date.slice(0, 10) : null,
      end_date: row.end_date ? row.end_date.slice(0, 10) : null,
      submit_deadline: row.submit_deadline ? row.submit_deadline.slice(0, 10) : null,
      is_active: 1
    })
    ElMessage.success(`「${row.name}」已激活`)
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '激活失败') }
}

async function archiveSemester(row) {
  await ElMessageBox.confirm(`确定归档「${row.name}」吗？归档后不可提交。`, '归档确认', { confirmButtonText: '归档', cancelButtonText: '取消', type: 'warning' })
  try {
    await ax.post(`/semesters/${row.id}/archive`)
    ElMessage.success('已归档')
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '归档失败') }
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div class="page-title">学期管理</div>
      <button class="btn-primary" @click="openAdd">+ 新增学期</button>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>学期名称</th><th>开始日期</th><th>结束日期</th><th>提交截止日</th><th>状态</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in list" :key="row.id">
            <td class="name-cell">{{ row.name }}</td>
            <td>{{ row.start_date ? row.start_date.slice(0,10) : '—' }}</td>
            <td>{{ row.end_date ? row.end_date.slice(0,10) : '—' }}</td>
            <td>{{ row.submit_deadline ? row.submit_deadline.slice(0,10) : '—' }}</td>
            <td>
              <span class="status-tag" :class="STATUS_CLASS[row.status] || 'tag-normal'">
                {{ STATUS_MAP[row.status] || row.status || '普通' }}
              </span>
            </td>
            <td>
              <button class="op-btn" @click="openEdit(row)">编辑</button>
              <button class="op-btn" @click="activateSemester(row)" v-if="row.status !== 'active'">激活</button>
              <button class="op-btn danger" @click="archiveSemester(row)" v-if="row.status !== 'archived'">归档</button>
            </td>
          </tr>
          <tr v-if="!list.length && !loading">
            <td colspan="6" class="empty">暂无学期数据</td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 新增/编辑弹窗 -->
    <div v-if="dialogVisible" class="modal-mask" @click.self="dialogVisible = false">
      <div class="modal">
        <div class="modal-head">{{ dialogMode === 'add' ? '新增学期' : '编辑学期' }}</div>
        <div class="modal-body">
          <div class="form-row">
            <label>学期名称 *</label>
            <input v-model="form.name" class="form-input" placeholder="如：2024-2025学年第一学期" />
          </div>
          <div class="form-row">
            <label>开始日期</label>
            <input v-model="form.start_date" type="date" class="form-input" />
          </div>
          <div class="form-row">
            <label>结束日期</label>
            <input v-model="form.end_date" type="date" class="form-input" />
          </div>
          <div class="form-row">
            <label>提交截止日</label>
            <input v-model="form.submit_deadline" type="date" class="form-input" />
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn-secondary" @click="dialogVisible = false">取消</button>
          <button class="btn-primary" @click="saveSemester" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding: 40px 48px; background: var(--bg, #FAFAF8); min-height: 100vh; }
.page-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 28px; }
.page-title { font-family: 'Noto Serif SC', serif; font-size: 22px; font-weight: 700; color: var(--text, #1A1A1A); }
.btn-primary { background: var(--accent, #C8392B); color: #fff; border: none; padding: 8px 18px; font-size: 13px; cursor: pointer; letter-spacing: 0.5px; transition: opacity 0.15s; }
.btn-primary:hover { opacity: 0.88; }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-secondary { background: none; border: 1px solid var(--border, #E0DED8); padding: 8px 16px; font-size: 13px; color: var(--text-sub, #444); cursor: pointer; transition: all 0.15s; }
.btn-secondary:hover { border-color: var(--text, #1A1A1A); color: var(--text, #1A1A1A); }
.table-wrap { border: 1px solid var(--border, #E0DED8); overflow: auto; }
.data-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.data-table th { background: var(--bg-sub, #F4F3F0); color: var(--text-muted, #888); font-weight: 500; text-align: left; padding: 10px 14px; border-bottom: 1px solid var(--border, #E0DED8); font-size: 11px; letter-spacing: 1px; }
.data-table td { padding: 11px 14px; border-bottom: 1px solid #ECEAE4; color: var(--text-sub, #444); }
.data-table tr:last-child td { border-bottom: none; }
.data-table tr:hover td { background: var(--bg-hover, #F0EFEC); }
.name-cell { font-weight: 500; color: var(--text, #1A1A1A); }
.empty { text-align: center; color: var(--text-muted, #888); padding: 40px; }
.status-tag { font-size: 11px; padding: 2px 8px; letter-spacing: 0.5px; }
.tag-active { background: #e6f4ec; color: var(--green, #2E7D52); }
.tag-archived { background: var(--bg-sub, #F4F3F0); color: var(--text-muted, #888); }
.tag-normal { background: #fdf3e6; color: #b07d2a; }
.op-btn { background: none; border: none; font-size: 12px; color: var(--text-muted, #888); cursor: pointer; padding: 2px 6px; transition: color 0.15s; }
.op-btn:hover { color: var(--text, #1A1A1A); }
.op-btn.danger:hover { color: var(--accent, #C8392B); }
.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 500; display: flex; align-items: center; justify-content: center; }
.modal { background: var(--bg, #FAFAF8); width: 440px; border: 1px solid var(--border, #E0DED8); }
.modal-head { padding: 20px 24px 0; font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text, #1A1A1A); }
.modal-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }
.modal-foot { padding: 0 24px 20px; display: flex; gap: 10px; justify-content: flex-end; }
.form-row { display: flex; flex-direction: column; gap: 5px; }
.form-row label { font-size: 11px; color: var(--text-muted, #888); letter-spacing: 0.5px; }
.form-input { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; }
.form-input:focus { border-color: var(--text, #1A1A1A); }

@keyframes smFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.page-head  { animation: smFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.table-wrap { animation: smFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
</style>
