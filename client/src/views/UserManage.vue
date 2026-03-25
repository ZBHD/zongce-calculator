<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'
import * as XLSX from 'xlsx'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = localStorage.getItem('token')
const ax = axios.create({ baseURL: API, headers: { Authorization: `Bearer ${token}` } })

const list = ref([])
const loading = ref(false)
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const keyword = ref('')
const roleFilter = ref('')
const classFilter = ref('')

const dialogVisible = ref(false)
const dialogMode = ref('add')
const form = ref({ id: null, student_id: '', name: '', password: '', role: 'student', class_name: '' })
const saving = ref(false)

const importVisible = ref(false)
const importPreview = ref([])
const importFile = ref(null)
const importResult = ref(null)
const importUsers = ref([])
const importing = ref(false)

async function fetchList() {
  loading.value = true
  try {
    const res = await ax.get('/users', { params: { keyword: keyword.value, role: roleFilter.value, class_name: classFilter.value, page: page.value, pageSize: pageSize.value } })
    list.value = res.data.data || []
    total.value = res.data.total || 0
  } catch { ElMessage.error('加载用户列表失败') }
  finally { loading.value = false }
}

onMounted(fetchList)

function openAdd() {
  form.value = { id: null, student_id: '', name: '', password: '', role: 'student', class_name: '' }
  dialogMode.value = 'add'
  dialogVisible.value = true
}

function openEdit(row) {
  form.value = { ...row, password: '' }
  dialogMode.value = 'edit'
  dialogVisible.value = true
}

async function saveUser() {
  if (!form.value.student_id || !form.value.name) return ElMessage.warning('学号和姓名不能为空')
  if (dialogMode.value === 'add' && !form.value.password) return ElMessage.warning('新增用户密码不能为空')
  saving.value = true
  try {
    if (dialogMode.value === 'add') {
      await ax.post('/users', form.value)
    } else {
      const payload = { ...form.value }
      if (!payload.password) delete payload.password
      await ax.put(`/users/${form.value.id}`, payload)
    }
    ElMessage.success(dialogMode.value === 'add' ? '新增成功' : '更新成功')
    dialogVisible.value = false
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '操作失败') }
  finally { saving.value = false }
}

async function deleteUser(row) {
  await ElMessageBox.confirm(`确定删除用户「${row.name}」吗？`, '删除确认', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' })
  try {
    await ax.delete(`/users/${row.id}`)
    ElMessage.success('已删除')
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '删除失败') }
}

function handleFileChange(file) {
  importFile.value = file.raw
  importResult.value = null
  importUsers.value = []
  const reader = new FileReader()
  reader.onload = (e) => {
    const wb = XLSX.read(e.target.result, { type: 'array' })
    const ws = wb.Sheets[wb.SheetNames[0]]
    const json = XLSX.utils.sheet_to_json(ws, { header: 1 })
    importPreview.value = json.slice(0, 6)
    // 跳过表头行，映射字段
    importUsers.value = json.slice(1).filter(r => r[0]).map(r => ({
      student_id: String(r[0]),
      name: String(r[1]),
      class_name: String(r[3] || ''),
      role: String(r[4] || 'student'),
      password: String(r[5]),
    }))
  }
  reader.readAsArrayBuffer(file.raw)
}

async function doImport() {
  if (!importFile.value) return ElMessage.warning('请先选择文件')
  if (!importUsers.value.length) return ElMessage.warning('文件中没有可导入的数据')
  importing.value = true
  try {
    const res = await ax.post('/users/batch', { users: importUsers.value })
    importResult.value = res.data
    ElMessage.success('导入完成')
    fetchList()
  } catch (e) { ElMessage.error(e.response?.data?.message || '导入失败') }
  finally { importing.value = false }
}

const ROLE_MAP = { admin: '管理员', class_committee: '班委', student: '学生' }
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div class="page-title">用户管理</div>
      <div class="toolbar">
        <input v-model="keyword" class="search-input" placeholder="学号 / 姓名" @keyup.enter="fetchList" />
        <select v-model="roleFilter" class="filter-select" @change="fetchList">
          <option value="">全部角色</option>
          <option value="student">学生</option>
          <option value="class_committee">班委</option>
          <option value="admin">管理员</option>
        </select>
        <input v-model="classFilter" class="search-input" placeholder="班级筛选" @keyup.enter="fetchList" style="width:120px" />
        <button class="btn-primary" @click="openAdd">+ 新增用户</button>
        <button class="btn-secondary" @click="importVisible = true">批量导入</button>
      </div>
    </div>

    <div class="table-wrap">
      <table class="data-table" v-loading="loading">
        <thead>
          <tr>
            <th>学号</th><th>姓名</th><th>角色</th><th>班级</th><th>创建时间</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in list" :key="row.id">
            <td>{{ row.student_id }}</td>
            <td>{{ row.name }}</td>
            <td><span class="role-tag" :class="row.role">{{ ROLE_MAP[row.role] || row.role }}</span></td>
            <td>{{ row.class_name || '—' }}</td>
            <td>{{ row.created_at ? row.created_at.slice(0,10) : '—' }}</td>
            <td>
              <button class="op-btn" @click="openEdit(row)">编辑</button>
              <button class="op-btn danger" @click="deleteUser(row)">删除</button>
            </td>
          </tr>
          <tr v-if="!list.length && !loading">
            <td colspan="6" class="empty">暂无数据</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pagination">
      <span class="page-info">共 {{ total }} 条</span>
      <button class="pg-btn" :disabled="page <= 1" @click="page--; fetchList()">上一页</button>
      <span class="pg-cur">{{ page }}</span>
      <button class="pg-btn" :disabled="page * pageSize >= total" @click="page++; fetchList()">下一页</button>
    </div>

    <!-- 新增/编辑弹窗 -->
    <div v-if="dialogVisible" class="modal-mask" @click.self="dialogVisible = false">
      <div class="modal">
        <div class="modal-head">{{ dialogMode === 'add' ? '新增用户' : '编辑用户' }}</div>
        <div class="modal-body">
          <div class="form-row">
            <label>学号</label>
            <input v-model="form.student_id" class="form-input" placeholder="请输入学号" :disabled="dialogMode === 'edit'" />
          </div>
          <div class="form-row">
            <label>姓名</label>
            <input v-model="form.name" class="form-input" placeholder="请输入姓名" />
          </div>
          <div class="form-row">
            <label>密码</label>
            <input v-model="form.password" type="password" class="form-input" :placeholder="dialogMode === 'add' ? '请输入密码（必填）' : '留空则不修改'" />
          </div>
          <div class="form-row">
            <label>角色</label>
            <select v-model="form.role" class="form-select">
              <option value="student">学生</option>
              <option value="class_committee">班委</option>
              <option value="admin">管理员</option>
            </select>
          </div>
          <div class="form-row">
            <label>班级</label>
            <input v-model="form.class_name" class="form-input" placeholder="如：计算机2201" />
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn-secondary" @click="dialogVisible = false">取消</button>
          <button class="btn-primary" @click="saveUser" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>

    <!-- 批量导入弹窗 -->
    <div v-if="importVisible" class="modal-mask" @click.self="importVisible = false">
      <div class="modal" style="width:600px">
        <div class="modal-head">批量导入用户</div>
        <div class="modal-body">
          <p class="import-hint">请上传 xlsx 文件，表头格式：学号、姓名、密码、角色、班级</p>
          <el-upload
            action="#"
            :auto-upload="false"
            accept=".xlsx,.xls"
            :on-change="handleFileChange"
            :show-file-list="true"
            :limit="1"
          >
            <button class="btn-secondary" type="button">选择文件</button>
          </el-upload>
          <div v-if="importPreview.length" class="preview-wrap">
            <div class="preview-title">预览（前5行）</div>
            <table class="preview-table">
              <tbody>
                <tr v-for="(row, ri) in importPreview" :key="ri">
                  <td v-for="(cell, ci) in row" :key="ci">{{ cell }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="importResult" class="import-result">
            <div class="result-ok">成功导入 {{ importResult.created }} 条</div>
            <div class="result-skip">跳过 {{ importResult.skipped }} 条</div>
            <div v-if="importResult.errors?.length" class="result-errors">
              <div class="err-title">错误明细：</div>
              <div v-for="(e, i) in importResult.errors" :key="i" class="err-item">{{ e }}</div>
            </div>
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn-secondary" @click="importVisible = false">关闭</button>
          <button class="btn-primary" @click="doImport" :disabled="importing || !importFile">{{ importing ? '导入中…' : '确认导入' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
:root { --accent:#C8392B; --green:#2E7D52; --bg:#FAFAF8; --text:#1A1A1A; --text-sub:#444; --text-muted:#888; --border:#E0DED8; --bg-sub:#F4F3F0; --bg-hover:#F0EFEC; }
.page { padding: 40px 48px; background: var(--bg, #FAFAF8); min-height: 100vh; }
.page-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 28px; }
.page-title { font-family: 'Noto Serif SC', serif; font-size: 22px; font-weight: 700; color: var(--text, #1A1A1A); }
.toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.search-input { padding: 7px 12px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; width: 160px; }
.search-input:focus { border-color: var(--text, #1A1A1A); }
.filter-select { padding: 7px 10px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; cursor: pointer; }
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
.empty { text-align: center; color: var(--text-muted, #888); padding: 40px; }
.role-tag { font-size: 11px; padding: 2px 8px; letter-spacing: 0.5px; }
.role-tag.admin { background: #fde8e6; color: var(--accent, #C8392B); }
.role-tag.class_committee { background: #e6f4ec; color: var(--green, #2E7D52); }
.role-tag.student { background: var(--bg-sub, #F4F3F0); color: var(--text-muted, #888); }
.op-btn { background: none; border: none; font-size: 12px; color: var(--text-muted, #888); cursor: pointer; padding: 2px 6px; transition: color 0.15s; }
.op-btn:hover { color: var(--text, #1A1A1A); }
.op-btn.danger:hover { color: var(--accent, #C8392B); }
.pagination { display: flex; align-items: center; gap: 12px; margin-top: 16px; font-size: 13px; color: var(--text-muted, #888); }
.pg-btn { background: none; border: 1px solid var(--border, #E0DED8); padding: 4px 12px; font-size: 12px; cursor: pointer; color: var(--text-sub, #444); }
.pg-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.pg-cur { color: var(--text, #1A1A1A); font-weight: 600; }
.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 500; display: flex; align-items: center; justify-content: center; }
.modal { background: var(--bg, #FAFAF8); width: 480px; max-height: 90vh; overflow-y: auto; border: 1px solid var(--border, #E0DED8); }
.modal-head { padding: 20px 24px 0; font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text, #1A1A1A); }
.modal-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }
.modal-foot { padding: 0 24px 20px; display: flex; gap: 10px; justify-content: flex-end; }
.form-row { display: flex; flex-direction: column; gap: 5px; }
.form-row label { font-size: 11px; color: var(--text-muted, #888); letter-spacing: 0.5px; }
.form-input { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; }
.form-input:focus { border-color: var(--text, #1A1A1A); }
.form-input:disabled { background: var(--bg-sub, #F4F3F0); color: var(--text-muted, #888); }
.form-select { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; cursor: pointer; }
.import-hint { font-size: 12px; color: var(--text-muted, #888); margin-bottom: 12px; }
.preview-wrap { margin-top: 14px; }
.preview-title { font-size: 11px; color: var(--text-muted, #888); letter-spacing: 0.5px; margin-bottom: 6px; }
.preview-table { width: 100%; border-collapse: collapse; font-size: 12px; }
.preview-table td { padding: 5px 8px; border: 1px solid var(--border, #E0DED8); color: var(--text-sub, #444); }
.import-result { margin-top: 14px; padding: 12px; background: var(--bg-sub, #F4F3F0); font-size: 13px; }
.result-ok { color: var(--green, #2E7D52); margin-bottom: 4px; }
.result-skip { color: var(--text-muted, #888); margin-bottom: 4px; }
.err-title { color: var(--accent, #C8392B); font-size: 12px; margin-top: 6px; }
.err-item { font-size: 12px; color: var(--text-muted, #888); line-height: 1.8; }

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.page-head  { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.table-wrap { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.pagination { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.15s both; }
</style>
