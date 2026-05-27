<script setup>
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as XLSX from 'xlsx'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const auth = () => ({ headers: { Authorization: `Bearer ${token()}` } })

const students = ref([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(50)
const keyword = ref('')
const loading = ref(false)
const selected = ref([])

// Excel 导入弹窗
const importDialog = ref(false)
const importData = ref([])
const importing = ref(false)

// 编辑弹窗
const editDialog = ref(false)
const editForm = reactive({ id: null, name: '', student_id: '' })

async function fetchStudents() {
  loading.value = true
  try {
    const { data } = await axios.get(`${API}/students`, {
      params: { keyword: keyword.value, page: page.value, pageSize: pageSize.value },
      ...auth(),
    })
    students.value = data.data || []
    total.value = data.total || 0
  } catch (e) {
    ElMessage.error('加载失败')
  } finally {
    loading.value = false
  }
}

onMounted(fetchStudents)

// Excel 导入
function handleFileChange(e) {
  const file = e.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = (ev) => {
    const wb = XLSX.read(ev.target.result, { type: 'array' })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(ws)
    importData.value = rows.map(r => ({
      student_id: String(r['学号'] || r['student_id'] || '').trim(),
      name: String(r['姓名'] || r['name'] || '').trim(),
    })).filter(r => r.student_id && r.name)
    importDialog.value = true
  }
  reader.readAsArrayBuffer(file)
  e.target.value = ''
}

async function doImport() {
  importing.value = true
  try {
    const { data } = await axios.post(`${API}/students/import`, { students: importData.value }, auth())
    ElMessage.success(`导入完成：新增 ${data.created}，跳过 ${data.skipped}`)
    importDialog.value = false
    importData.value = []
    fetchStudents()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '导入失败')
  } finally {
    importing.value = false
  }
}

// 编辑
function openEdit(s) {
  editForm.id = s.id
  editForm.name = s.name
  editForm.student_id = s.student_id
  editDialog.value = true
}

async function doEdit() {
  try {
    await axios.put(`${API}/students/${editForm.id}`, {
      name: editForm.name,
      student_id: editForm.student_id,
    }, auth())
    ElMessage.success('修改成功')
    editDialog.value = false
    fetchStudents()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '修改失败')
  }
}

// 重置密码
async function doResetPwd(s) {
  try {
    await ElMessageBox.confirm(`确认重置 ${s.name} 的密码为默认密码？`, '重置密码')
    const { data } = await axios.put(`${API}/students/${s.id}/reset-password`, {}, auth())
    ElMessage.success(`密码已重置为：${data.default_password}`)
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('重置失败')
  }
}

// 删除
async function doDelete(s) {
  try {
    await ElMessageBox.confirm(`确认删除学生 ${s.name}？此操作不可撤销。`, '删除学生', { type: 'warning' })
    await axios.delete(`${API}/students/${s.id}`, auth())
    ElMessage.success('已删除')
    fetchStudents()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e.response?.data?.message || '删除失败')
  }
}

// 批量修改
async function doBatchUpdate() {
  if (!selected.value.length) return ElMessage.warning('请先勾选学生')
  try {
    const { value: newName } = await ElMessageBox.prompt('请输入新的姓名（将批量应用到所有选中学生）', '批量修改')
    if (!newName) return
    await axios.post(`${API}/students/batch-update`, { ids: selected.value.map(s => s.id), name: newName }, auth())
    ElMessage.success('批量修改成功')
    selected.value = []
    fetchStudents()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error('修改失败')
  }
}

function handleSelectionChange(val) {
  selected.value = val
}

function goBack() { router.push('/home') }
</script>

<template>
  <div class="page-root">
    <header class="page-head">
      <button class="back-btn" @click="goBack">← 返回</button>
      <h1 class="page-title">用户管理</h1>
    </header>

    <div class="toolbar">
      <div class="toolbar-left">
        <input v-model="keyword" class="search-input" placeholder="搜索学号或姓名" @keyup.enter="fetchStudents" />
        <button class="btn btn-outline" @click="fetchStudents">搜索</button>
      </div>
      <div class="toolbar-right">
        <label class="btn btn-outline">
          📥 Excel 导入
          <input type="file" accept=".xlsx,.xls" style="display:none" @change="handleFileChange" />
        </label>
        <button class="btn btn-outline" :disabled="!selected.length" @click="doBatchUpdate">批量修改</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th><input type="checkbox" @change="e => selected = e.target.checked ? [...students] : []" /></th>
            <th>学号</th><th>姓名</th><th>状态</th><th>创建时间</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="s in students" :key="s.id">
            <td><input type="checkbox" :checked="selected.some(x => x.id === s.id)" @change="e => { if(e.target.checked) selected.push(s); else selected = selected.filter(x => x.id !== s.id) }" /></td>
            <td>{{ s.student_id }}</td>
            <td>{{ s.name }}</td>
            <td><span class="status-badge" :class="s.is_first_login ? 'pending' : 'active'">{{ s.is_first_login ? '未改密' : '正常' }}</span></td>
            <td>{{ new Date(s.created_at).toLocaleDateString() }}</td>
            <td class="actions">
              <button class="btn-sm" @click="openEdit(s)">编辑</button>
              <button class="btn-sm" @click="doResetPwd(s)">重置密码</button>
              <button class="btn-sm danger" @click="doDelete(s)">删除</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pagination" v-if="total > pageSize">
      <button :disabled="page <= 1" @click="page--; fetchStudents()">上一页</button>
      <span>{{ page }} / {{ Math.ceil(total / pageSize) }}</span>
      <button :disabled="page >= Math.ceil(total / pageSize)" @click="page++; fetchStudents()">下一页</button>
    </div>

    <!-- 导入弹窗 -->
    <div v-if="importDialog" class="modal-mask" @click.self="importDialog = false">
      <div class="modal-box">
        <h3 class="modal-title">确认导入</h3>
        <p class="modal-desc">共 {{ importData.length }} 条学生记录，默认密码：<code>Zongce@123</code></p>
        <div class="import-preview">
          <div v-for="(s, i) in importData.slice(0, 10)" :key="i" class="import-row">
            <span>{{ s.student_id }}</span><span>{{ s.name }}</span>
          </div>
          <div v-if="importData.length > 10" class="import-more">...还有 {{ importData.length - 10 }} 条</div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-outline" @click="importDialog = false">取消</button>
          <button class="btn btn-primary" :disabled="importing" @click="doImport">{{ importing ? '导入中...' : '确认导入' }}</button>
        </div>
      </div>
    </div>

    <!-- 编辑弹窗 -->
    <div v-if="editDialog" class="modal-mask" @click.self="editDialog = false">
      <div class="modal-box">
        <h3 class="modal-title">编辑学生</h3>
        <div class="field-group">
          <label class="field-label">学号</label>
          <input v-model="editForm.student_id" class="field-input" />
        </div>
        <div class="field-group">
          <label class="field-label">姓名</label>
          <input v-model="editForm.name" class="field-input" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-outline" @click="editDialog = false">取消</button>
          <button class="btn btn-primary" @click="doEdit">保存</button>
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

.toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; gap: 12px; flex-wrap: wrap; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.05s both; }
.toolbar-left, .toolbar-right { display: flex; gap: 8px; align-items: center; }
.search-input { padding: 8px 12px; border: 1px solid var(--border); border-radius: 4px; font-size: 14px; width: 200px; background: var(--bg-card); color: var(--text); }
.btn { padding: 8px 16px; border: 1px solid var(--border); border-radius: 4px; font-size: 13px; cursor: pointer; background: var(--bg-card); color: var(--text); transition: all 0.15s; }
.btn:hover { border-color: #C8392B; color: #C8392B; }
.btn-outline { background: transparent; }
.btn-primary { background: #C8392B; color: #fff; border-color: #C8392B; }
.btn-primary:hover { background: #a82e24; }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }

.table-wrap { overflow-x: auto; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.data-table { width: 100%; border-collapse: collapse; background: var(--bg-card); border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
.data-table th { padding: 12px 16px; text-align: left; font-size: 12px; color: var(--text-muted); border-bottom: 1px solid var(--border); background: var(--bg); }
.data-table td { padding: 12px 16px; font-size: 14px; border-bottom: 1px solid var(--border); }
.data-table tr:last-child td { border-bottom: none; }
.actions { display: flex; gap: 6px; }
.btn-sm { padding: 4px 10px; border: 1px solid var(--border); border-radius: 3px; font-size: 12px; cursor: pointer; background: transparent; color: var(--text); }
.btn-sm:hover { border-color: #C8392B; color: #C8392B; }
.btn-sm.danger:hover { border-color: #C8392B; background: #C8392B; color: #fff; }

.status-badge { padding: 2px 8px; border-radius: 10px; font-size: 11px; }
.status-badge.pending { background: #FFF3E0; color: #E65100; }
.status-badge.active { background: #E8F5E9; color: #2E7D32; }

.pagination { display: flex; justify-content: center; align-items: center; gap: 16px; margin-top: 16px; }
.pagination button { padding: 6px 16px; border: 1px solid var(--border); border-radius: 4px; background: transparent; cursor: pointer; }
.pagination button:disabled { opacity: 0.4; cursor: not-allowed; }

.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 100; backdrop-filter: blur(4px); }
.modal-box { background: var(--bg-card); border-radius: 8px; padding: 32px; width: 440px; max-width: 90vw; animation: pageFadeUp 0.25s ease; }
.modal-title { font-size: 18px; font-weight: 700; margin-bottom: 12px; }
.modal-desc { font-size: 13px; color: var(--text-muted); margin-bottom: 16px; }
.modal-desc code { background: #f5f5f5; padding: 2px 6px; border-radius: 3px; font-size: 12px; }
.modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 24px; }
.field-group { margin-bottom: 16px; }
.field-label { display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px; }
.field-input { width: 100%; padding: 8px 12px; border: 1px solid var(--border); border-radius: 4px; font-size: 14px; background: var(--bg); color: var(--text); }

.import-preview { max-height: 200px; overflow-y: auto; border: 1px solid var(--border); border-radius: 4px; padding: 8px; margin-bottom: 8px; }
.import-row { display: flex; gap: 16px; padding: 4px 8px; font-size: 13px; }
.import-more { text-align: center; color: var(--text-faint); font-size: 12px; padding: 8px; }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
</style>
