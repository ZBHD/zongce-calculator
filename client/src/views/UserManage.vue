<script setup>
import { ref, computed, onMounted } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage, ElMessageBox } from 'element-plus'
import { readStoredUser } from '../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const ax = createApiClient(API)

// ── 列表状态 ──
const list = ref([])
const loading = ref(false)
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const keyword = ref('')
const roleFilter = ref('')
const classFilter = ref('')
const gradeFilter = ref('')
const grades = ref([])
const activeTab = ref('normal') // 'normal' | 'archived'

// ── 多选 ──
const selectedIds = ref([])

// ── 统计 ──
const roleCounts = ref({ student: 0, class_committee: 0, counselor: 0, college_admin: 0 })
const statStudent = computed(() => roleCounts.value.student)
const statCommittee = computed(() => roleCounts.value.class_committee)
const statAdmin = computed(() => roleCounts.value.counselor)
const statCollegeAdmin = computed(() => roleCounts.value.college_admin)

// ── 单个用户弹窗 ──
const dialogVisible = ref(false)
const dialogMode = ref('add')
const form = ref({ id: null, student_id: '', name: '', password: '', role: 'student', class_name: '', college_id: null })
const saving = ref(false)
const colleges = ref([])
const classOptions = ref([])
const currentUser = readStoredUser()
const isCounselor = computed(() => currentUser.role === 'counselor')

// 与后端 usersController.MANAGEABLE_ROLES 保持同一张矩阵：校级只负责学院级及
// 以上账号，学生/班委/辅导员归院级。前端这里只是让界面不给出必然 403 的选项，
// 真正的判定仍在服务端。
const MANAGEABLE_ROLES_FE = {
  school_admin: [['college_admin', '院学工办']],
  college_admin: [['student', '学生'], ['class_committee', '班委'], ['counselor', '辅导员']],
  counselor: [['student', '学生'], ['class_committee', '班委']],
}
const assignableRoles = computed(() => MANAGEABLE_ROLES_FE[currentUser.role] || [])
const canManageRow = (row) => (MANAGEABLE_ROLES_FE[currentUser.role] || [])
  .some(([value]) => value === row.role)
const canManageUsers = computed(() => ['school_admin', 'college_admin', 'counselor'].includes(currentUser.role))

// ── 批量导入 ──
const importVisible = ref(false)
const importPreview = ref([])
const importFile = ref(null)
const importResult = ref(null)
const importUsers = ref([])
const importing = ref(false)

// ── 批量修改弹窗 ──
const batchEditVisible = ref(false)
const batchForm = ref({ role: '', class_name: '' })
const batchSaving = ref(false)

// ── 辅导员班级设置 ──
const classDialogVisible = ref(false)
const classDialogCounselor = ref(null)
const allCollegeClasses = ref([])
const allCounselorClasses = ref([])
const selectedClasses = ref([])
const classSaving = ref(false)

const ROLE_MAP = { counselor: '辅导员', class_committee: '班委', student: '学生', college_admin: '院学工办', school_admin: '校学工办' }

async function fetchRoleCounts() {
  const roles = ['student', 'class_committee', 'counselor', 'college_admin']
  const results = await Promise.all(roles.map(r =>
    ax.get('/users', { params: { role: r, page: 1, pageSize: 1, archived: '0' } }).catch(() => ({ data: { total: 0 } }))
  ))
  roleCounts.value = {
    student: results[0].data.total || 0,
    class_committee: results[1].data.total || 0,
    counselor: results[2].data.total || 0,
    college_admin: results[3].data.total || 0,
  }
}

async function fetchList() {
  loading.value = true
  selectedIds.value = []
  try {
    const params = {
      archived: activeTab.value === 'archived' ? '1' : '0',
      page: page.value,
      pageSize: pageSize.value,
    }
    if (keyword.value.trim()) params.keyword = keyword.value.trim()
    if (roleFilter.value) params.role = roleFilter.value
    if (classFilter.value) params.class_name = classFilter.value
    if (gradeFilter.value) params.grade = gradeFilter.value
    const res = await ax.get('/users', { params })
    list.value = res.data.data || []
    total.value = res.data.total || 0
  } catch { ElMessage.error('加载用户列表失败') }
  finally { loading.value = false }
}

async function fetchGrades() {
  try {
    const res = await ax.get('/users/classes')
    const gradeSet = new Set()
    ;(res.data.data || []).forEach(className => {
      const m = String(className || '').match(/^(\d{4})级/)
      if (m) gradeSet.add(m[1])
    })
    grades.value = [...gradeSet].sort().reverse()
  } catch {}
}

async function fetchColleges() {
  try {
    const res = await ax.get('/colleges')
    colleges.value = res.data.data || []
  } catch {}
}

async function fetchClassOptions() {
  try {
    const [userClasses, counselorClasses] = await Promise.all([
      ax.get('/users/classes'),
      isCounselor.value ? ax.get('/counselor-classes') : Promise.resolve({ data: { data: [] } })
    ])
    const existing = userClasses.data.data || []
    const assigned = (counselorClasses.data.data || []).map(row => row.class_name).filter(Boolean)
    classOptions.value = [...new Set([...existing, ...assigned])].sort()
  } catch { classOptions.value = [] }
}

function switchTab(tab) {
  activeTab.value = tab
  page.value = 1
  fetchList()
}

function search() {
  page.value = 1
  fetchList()
}

onMounted(() => { fetchList(); fetchRoleCounts(); fetchColleges(); fetchGrades(); fetchClassOptions() })

// ── 单个用户 CRUD ──
function openAdd() {
  form.value = { id: null, student_id: '', name: '', password: '', role: assignableRoles.value[0]?.[0] || 'student', class_name: '', college_id: isCounselor.value ? currentUser.college_id : null }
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
      ElMessage.success('新增成功')
    } else {
      const payload = { ...form.value }
      if (!payload.password) delete payload.password
      await ax.put(`/users/${form.value.id}`, payload)
      ElMessage.success('保存成功')
    }
    dialogVisible.value = false
      fetchList(); fetchRoleCounts(); fetchGrades(); fetchClassOptions()
  } catch (e) { ElMessage.error(e.response?.data?.message || '操作失败') }
  finally { saving.value = false }
}

async function deleteUser(row) {
  try {
    await ElMessageBox.confirm(`确定删除用户「${row.name}」？`, '确认删除', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' })
    await ax.delete(`/users/${row.id}`)
    ElMessage.success('已删除')
    fetchList(); fetchRoleCounts()
  } catch (e) { if (e !== 'cancel') ElMessage.error('删除失败') }
}

// ── 多选 ──
function toggleSelect(id) {
  const idx = selectedIds.value.indexOf(id)
  if (idx === -1) selectedIds.value.push(id)
  else selectedIds.value.splice(idx, 1)
}

function toggleSelectAll() {
  if (selectedIds.value.length === list.value.length) {
    selectedIds.value = []
  } else {
    selectedIds.value = list.value.map(r => r.id)
  }
}

// ── 批量修改 ──
function openBatchEdit() {
  batchForm.value = { role: '', class_name: '' }
  batchEditVisible.value = true
}

async function doBatchUpdate() {
  if (!batchForm.value.role && !batchForm.value.class_name) {
    return ElMessage.warning('至少填写角色或班级之一')
  }
  batchSaving.value = true
  try {
    const payload = { ids: selectedIds.value }
    if (batchForm.value.role) payload.role = batchForm.value.role
    if (batchForm.value.class_name) payload.class_name = batchForm.value.class_name
    await ax.put('/users/batch-update', payload)
    ElMessage.success(`已修改 ${selectedIds.value.length} 名用户`)
    batchEditVisible.value = false
    selectedIds.value = []
    fetchList(); fetchRoleCounts(); fetchGrades()
  } catch (e) { ElMessage.error(e.response?.data?.message || '批量修改失败') }
  finally { batchSaving.value = false }
}

// ── 批量归档 ──
async function doBatchArchive() {
  try {
    await ElMessageBox.confirm(
      `确认将 ${selectedIds.value.length} 名用户归档？归档后可在「已归档用户」标签页中找回。`,
      '批量归档',
      { confirmButtonText: '确认归档', cancelButtonText: '取消', type: 'warning' }
    )
    await ax.put('/users/batch-archive', { ids: selectedIds.value })
    ElMessage.success(`已归档 ${selectedIds.value.length} 名用户`)
    selectedIds.value = []
    fetchList(); fetchRoleCounts()
  } catch (e) { if (e !== 'cancel') ElMessage.error('归档失败') }
}

// ── 批量恢复 ──
async function doBatchRestore() {
  try {
    await ElMessageBox.confirm(
      `确认恢复 ${selectedIds.value.length} 名用户？`,
      '批量恢复',
      { confirmButtonText: '确认恢复', cancelButtonText: '取消', type: 'success' }
    )
    await ax.put('/users/batch-restore', { ids: selectedIds.value })
    ElMessage.success(`已恢复 ${selectedIds.value.length} 名用户`)
    selectedIds.value = []
    fetchList(); fetchRoleCounts()
  } catch (e) { if (e !== 'cancel') ElMessage.error('恢复失败') }
}

// ── 批量导入 ──
async function handleFileChange(file) {
  importFile.value = file
  importResult.value = null
  importUsers.value = []
  importPreview.value = []
  if (!file?.raw) return
  try {
    const formData = new FormData()
    formData.append('file', file.raw)
    const { data } = await ax.post('/users/batch-parse', formData)
    if (!data?.success) throw new Error(data?.message || '解析失败')
    importUsers.value = data.data?.users || []
    importPreview.value = data.data?.preview || []
  } catch (e) {
    importUsers.value = []
    importPreview.value = []
    ElMessage.error(e.response?.data?.message || e.message || 'Excel 解析失败')
  }
}

async function doImport() {
  if (!importFile.value) return ElMessage.warning('请先选择文件')
  if (!importUsers.value.length) return ElMessage.warning('文件中没有可导入的数据')
  importing.value = true
  try {
    const res = await ax.post('/users/batch', { users: importUsers.value })
    importResult.value = res.data
    ElMessage.success('导入完成')
    fetchList(); fetchRoleCounts(); fetchGrades()
  } catch (e) { ElMessage.error(e.response?.data?.message || '导入失败') }
  finally { importing.value = false }
}

// ── 辅导员班级设置 ──
async function openClassDialog(row) {
  classDialogCounselor.value = { id: row.id, name: row.name }
  selectedClasses.value = []
  allCollegeClasses.value = []
  allCounselorClasses.value = []
  classDialogVisible.value = true
  try {
    const [classRes, ccRes] = await Promise.all([
      ax.get('/users/classes'),
      ax.get('/counselor-classes')
    ])
    allCollegeClasses.value = classRes.data.data || []
    allCounselorClasses.value = ccRes.data.data || []
    selectedClasses.value = allCounselorClasses.value
      .filter(c => c.counselor_id === row.id)
      .map(c => c.class_name)
  } catch { ElMessage.error('加载班级数据失败') }
}

function isClassTaken(className) {
  return allCounselorClasses.value.some(
    c => c.class_name === className && c.counselor_id !== classDialogCounselor.value.id
  )
}

function toggleClass(className) {
  if (isClassTaken(className)) return
  const idx = selectedClasses.value.indexOf(className)
  if (idx === -1) selectedClasses.value.push(className)
  else selectedClasses.value.splice(idx, 1)
}

async function saveClasses() {
  classSaving.value = true
  try {
    await ax.put('/counselor-classes/set-classes', {
      counselor_id: classDialogCounselor.value.id,
      class_names: selectedClasses.value
    })
    ElMessage.success('班级设置已保存')
    classDialogVisible.value = false
  } catch (e) { ElMessage.error(e.response?.data?.message || '保存失败') }
  finally { classSaving.value = false }
}
</script>

<template>
  <div class="um-page">
    <div class="um-head">
      <div class="um-head-left">
        <div class="um-eyebrow">{{ isCounselor ? 'COUNSELOR · CLASS MEMBERS' : 'ADMIN · USER MANAGEMENT' }}</div>
        <h1 class="um-title">{{ isCounselor ? '学生与班委' : '用户管理' }}</h1>
      </div>
      <div class="um-head-actions">
        <template v-if="canManageUsers">
          <button class="um-btn-secondary" @click="importVisible = true">批量导入</button>
          <button class="um-btn-primary" @click="openAdd">+ 新增用户</button>
        </template>
      </div>
    </div>
    <div class="um-stats">
      <div class="um-stat-card"><div class="um-stat-num">{{ statStudent }}</div><div class="um-stat-label">学生</div></div>
      <div class="um-stat-divider"></div>
      <div class="um-stat-card"><div class="um-stat-num" style="color:var(--green)">{{ statCommittee }}</div><div class="um-stat-label">班委</div></div>
      <div class="um-stat-divider"></div>
      <div v-if="!isCounselor" class="um-stat-card"><div class="um-stat-num" style="color:var(--accent)">{{ statAdmin }}</div><div class="um-stat-label">辅导员</div></div>
      <div v-if="!isCounselor" class="um-stat-divider"></div>
      <div v-if="!isCounselor" class="um-stat-card"><div class="um-stat-num" style="color:var(--primary,#C8392B)">{{ statCollegeAdmin }}</div><div class="um-stat-label">院学工办</div></div>
      <div v-if="!isCounselor" class="um-stat-divider"></div>
      <div class="um-stat-card"><div class="um-stat-num">{{ total }}</div><div class="um-stat-label">总计</div></div>
    </div>
    <div class="um-filter">
      <div class="um-search-wrap">
        <svg class="um-search-icon" viewBox="0 0 16 16" fill="none"><circle cx="6.5" cy="6.5" r="4" stroke="currentColor" stroke-width="1.4"/><path d="M10 10l3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
        <input v-model="keyword" class="um-search" placeholder="搜索姓名 / 学号" @keyup.enter="search" />
      </div>
      <select v-model="roleFilter" class="um-select" @change="search">
        <option value="">{{ isCounselor ? '学生与班委' : '全部角色' }}</option>
        <option value="student">学生</option>
        <option value="class_committee">班委</option>
        <option v-if="!isCounselor" value="counselor">辅导员</option>
        <option v-if="!isCounselor" value="college_admin">院学工办</option>
      </select>
      <select v-if="isCounselor" v-model="classFilter" class="um-select" @change="search" aria-label="按班级筛选">
        <option value="">全部管辖班级</option>
        <option v-for="cls in classOptions" :key="cls" :value="cls">{{ cls }}</option>
      </select>
      <input v-else v-model="classFilter" class="um-search" placeholder="搜索班级" @keyup.enter="search" style="width:120px;padding-left:12px" />
      <select v-model="gradeFilter" class="um-select" @change="search">
        <option value="">全部年级</option>
        <option v-for="g in grades" :key="g" :value="g">{{ g }}级</option>
      </select>
      <span class="um-filter-count">共 <strong>{{ total }}</strong> 条记录</span>
    </div>

    <!-- Tab 切换 -->
    <div class="um-tabs">
      <button class="um-tab" :class="{ active: activeTab === 'normal' }" @click="switchTab('normal')">正常用户</button>
      <button class="um-tab" :class="{ active: activeTab === 'archived' }" @click="switchTab('archived')">已归档用户</button>
    </div>

    <!-- 批量操作栏 -->
    <div v-if="selectedIds.length > 0 && canManageUsers" class="um-batch-bar">
      <span class="um-batch-count">已选 <strong>{{ selectedIds.length }}</strong> 人</span>
      <template v-if="activeTab === 'normal'">
        <button class="um-btn-secondary" @click="openBatchEdit">批量修改</button>
        <button class="um-btn-danger" @click="doBatchArchive">批量归档</button>
      </template>
      <template v-else>
        <button class="um-btn-secondary" @click="doBatchRestore">批量恢复</button>
      </template>
      <button class="um-btn-ghost" @click="selectedIds = []">取消选择</button>
    </div>

    <div class="um-table-wrap">
      <table class="um-table">
        <thead><tr>
          <th style="width:36px">
            <input type="checkbox" class="um-checkbox"
              :disabled="!canManageUsers"
              :checked="list.length > 0 && selectedIds.length === list.length"
              :indeterminate="selectedIds.length > 0 && selectedIds.length < list.length"
              @change="toggleSelectAll" />
          </th>
          <th style="width:40px">#</th><th>学号</th><th>姓名</th><th>角色</th><th>班级</th><th>创建日期</th><th style="min-width:136px; white-space:nowrap">操作</th>
        </tr></thead>
        <tbody>
          <tr v-for="(row, idx) in list" :key="row.id" class="um-row" :class="{ selected: selectedIds.includes(row.id) }">
            <td><input type="checkbox" class="um-checkbox" :disabled="!canManageUsers" :checked="selectedIds.includes(row.id)" @change="toggleSelect(row.id)" /></td>
            <td class="um-td-idx">{{ (page-1)*pageSize+idx+1 }}</td>
            <td class="um-td-id" v-text="row.student_id"></td>
            <td class="um-td-name" v-text="row.name"></td>
            <td><span class="um-role" :class="'um-role-'+row.role"><span class="um-role-dot"></span>{{ ROLE_MAP[row.role]||row.role }}</span></td>
            <td class="um-td-muted" v-text="row.class_name||'—'"></td>
            <td class="um-td-muted">{{ row.created_at?row.created_at.slice(0,10):'—' }}</td>
            <td class="um-td-ops">
              <template v-if="activeTab === 'normal' && canManageUsers && canManageRow(row)">
                <button class="um-op" @click="openEdit(row)">编辑</button><span class="um-op-sep">·</span>
                <button v-if="row.role==='counselor' && !isCounselor" class="um-op um-op-class" @click="openClassDialog(row)">班级</button>
                <span v-if="row.role==='counselor' && !isCounselor" class="um-op-sep">·</span>
                <button class="um-op um-op-del" @click="deleteUser(row)">删除</button>
              </template>
              <span v-else-if="activeTab === 'normal'" class="um-td-muted">只读</span>
              <template v-else>
                <span class="um-archived-tag">已归档</span>
              </template>
            </td>
          </tr>
          <tr v-if="!list.length&&!loading"><td colspan="8" class="um-empty"><div class="um-empty-icon">◎</div><div>{{ activeTab === 'archived' ? '暂无归档用户' : '暂无用户数据' }}</div></td></tr>
        </tbody>
      </table>
      <div v-if="loading" class="um-loading">加载中…</div>
    </div>
    <div class="um-pagination">
      <button class="um-pg-btn" :disabled="page<=1" @click="page--;fetchList()">← 上一页</button>
      <span class="um-pg-num">{{ page }}</span>
      <button class="um-pg-btn" :disabled="page*pageSize>=total" @click="page++;fetchList()">下一页 →</button>
      <span class="um-pg-info">{{ (page-1)*pageSize+1 }}–{{ Math.min(page*pageSize,total) }} / {{ total }}</span>
    </div>

    <!-- 新增/编辑弹窗 -->
    <div v-if="dialogVisible" class="um-mask" @click.self="dialogVisible=false">
      <div class="um-modal">
        <div class="um-modal-head"><div class="um-modal-title">{{ dialogMode==="add"?"新增用户":"编辑用户" }}</div><button class="um-modal-close" @click="dialogVisible=false">×</button></div>
        <div class="um-modal-body">
          <div class="um-field"><label class="um-label">学号</label><input v-model="form.student_id" class="um-input" :disabled="dialogMode==='edit'" placeholder="请输入学号" /></div>
          <div class="um-field"><label class="um-label">姓名</label><input v-model="form.name" class="um-input" placeholder="请输入姓名" /></div>
          <div class="um-field"><label class="um-label">{{ dialogMode==="add"?"密码":"新密码（留空不修改）" }}</label><input v-model="form.password" class="um-input" type="password" placeholder="请输入密码" /></div>
          <div class="um-field"><label class="um-label">角色</label><select v-model="form.role" class="um-input"><option v-for="[value, label] in assignableRoles" :key="value" :value="value">{{ label }}</option></select></div>
          <div class="um-field"><label class="um-label">班级</label><select v-if="isCounselor" v-model="form.class_name" class="um-input"><option value="">请选择管辖班级</option><option v-for="cls in classOptions" :key="cls" :value="cls">{{ cls }}</option></select><input v-else v-model="form.class_name" class="um-input" placeholder="如：2021级计算机1班" /></div>
          <div v-if="!isCounselor && ['counselor','college_admin'].includes(form.role)" class="um-field"><label class="um-label">所属学院</label><select v-model="form.college_id" class="um-input"><option :value="null">请选择学院</option><option v-for="c in colleges" :key="c.id" :value="c.id">{{ c.name }}</option></select></div>
        </div>
        <div class="um-modal-foot"><button class="um-btn-ghost" @click="dialogVisible=false">取消</button><button class="um-btn-primary" :disabled="saving" @click="saveUser">{{ saving?"保存中…":"保存" }}</button></div>
      </div>
    </div>

    <!-- 批量修改弹窗 -->
    <div v-if="batchEditVisible" class="um-mask" @click.self="batchEditVisible=false">
      <div class="um-modal">
        <div class="um-modal-head"><div class="um-modal-title">批量修改 · {{ selectedIds.length }} 名用户</div><button class="um-modal-close" @click="batchEditVisible=false">×</button></div>
        <div class="um-modal-body">
          <p class="um-hint">角色和班级均为选填，至少填写一项。</p>
          <div class="um-field">
            <label class="um-label">角色（可不填）</label>
            <select v-model="batchForm.role" class="um-input">
              <option value="">不修改角色</option>
              <option v-for="[value, label] in assignableRoles" :key="value" :value="value">{{ label }}</option>
            </select>
          </div>
          <div class="um-field">
            <label class="um-label">班级（可不填）</label>
            <select v-if="isCounselor" v-model="batchForm.class_name" class="um-input"><option value="">不修改班级</option><option v-for="cls in classOptions" :key="cls" :value="cls">{{ cls }}</option></select><input v-else v-model="batchForm.class_name" class="um-input" placeholder="如：2024级计算机1班" />
          </div>
        </div>
        <div class="um-modal-foot"><button class="um-btn-ghost" @click="batchEditVisible=false">取消</button><button class="um-btn-primary" :disabled="batchSaving" @click="doBatchUpdate">{{ batchSaving?"修改中…":"确认修改" }}</button></div>
      </div>
    </div>

    <!-- 批量导入弹窗 -->
    <div v-if="importVisible" class="um-mask" @click.self="importVisible=false">
      <div class="um-modal um-modal-lg">
        <div class="um-modal-head"><div class="um-modal-title">批量导入用户</div><button class="um-modal-close" @click="importVisible=false">×</button></div>
        <div class="um-modal-body">
          <p class="um-hint">Excel 列顺序：学号 / 姓名 / 角色 / 班级 / 学院ID / 密码，第一行为表头。{{ isCounselor ? '辅导员仅可导入自己管辖班级的学生和班委，学院字段由系统校验。' : '角色可填：student（学生）、class_committee（班委）、counselor（辅导员）。' }} 系统会自动读取所有 Sheet 并合并数据。</p>
          <el-upload action="#" :auto-upload="false" :on-change="handleFileChange" accept=".xlsx" :show-file-list="false"><button class="um-btn-secondary" type="button">选择 Excel 文件</button></el-upload>
          <div v-if="importPreview.length" class="um-preview"><div class="um-preview-title">预览（前6行）</div><table class="um-preview-table"><tr v-for="(row,i) in importPreview" :key="i"><td v-for="(cell,j) in row" :key="j">{{ cell }}</td></tr></table></div>
          <div v-if="importResult" class="um-import-result"><div class="um-result-ok">成功导入 {{ importResult.created }} 条</div><div class="um-result-skip" v-if="importResult.skipped">跳过 {{ importResult.skipped }} 条</div><div v-if="importResult.errors&&importResult.errors.length"><div class="um-result-err-title">错误记录</div><div v-for="(e,i) in importResult.errors" :key="i" class="um-result-err">{{ e }}</div></div></div>
        </div>
        <div class="um-modal-foot"><button class="um-btn-ghost" @click="importVisible=false">关闭</button><button class="um-btn-primary" :disabled="importing" @click="doImport">{{ importing?"导入中…":"确认导入" }}</button></div>
      </div>
    </div>

    <!-- 辅导员班级设置弹窗 -->
    <div v-if="classDialogVisible" class="um-mask" @click.self="classDialogVisible=false">
      <div class="um-modal um-modal-lg">
        <div class="um-modal-head">
          <div class="um-modal-title">设置班级 · {{ classDialogCounselor?.name }}</div>
          <button class="um-modal-close" @click="classDialogVisible=false">×</button>
        </div>
        <div class="um-modal-body">
          <p class="um-hint">点击班级即可选中/取消；灰色表示已被其他辅导员管辖，不可选。</p>
          <div class="um-class-grid">
            <div
              v-for="cls in allCollegeClasses" :key="cls"
              class="um-class-item"
              :class="{ selected: selectedClasses.includes(cls), taken: isClassTaken(cls) }"
              @click="toggleClass(cls)"
            >{{ cls }}</div>
            <div v-if="!allCollegeClasses.length" class="um-hint">暂无班级数据</div>
          </div>
          <div class="um-hint" style="margin-top:10px">已选 {{ selectedClasses.length }} 个班级</div>
        </div>
        <div class="um-modal-foot">
          <button class="um-btn-ghost" @click="classDialogVisible=false">取消</button>
          <button class="um-btn-primary" :disabled="classSaving" @click="saveClasses">{{ classSaving?'保存中…':'保存' }}</button>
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
.um-page { padding: 32px 36px; background: var(--bg); min-height: 100vh; }
@media (max-width: 1360px) { .um-page { padding: 24px 24px; } }
.um-head { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 32px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.um-head-left { display: flex; flex-direction: column; gap: 4px; }
.um-eyebrow { font-size: 10px; font-weight: 700; letter-spacing: 2.5px; color: var(--text-muted); text-transform: uppercase; }
.um-title { font-family: 'Noto Serif SC', serif; font-size: 28px; font-weight: 700; color: var(--text); line-height: 1; margin: 0; }
.um-head-actions { display: flex; gap: 10px; align-items: center; }
.um-btn-primary { background: var(--accent); color: #fff; border: none; padding: 9px 20px; font-size: 13px; cursor: pointer; letter-spacing: 0.5px; transition: opacity 0.15s; }
.um-btn-primary:hover { opacity: 0.88; }
.um-btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.um-btn-secondary { background: none; border: 1px solid var(--border); padding: 8px 16px; font-size: 13px; color: var(--text-sub); cursor: pointer; transition: all 0.15s; }
.um-btn-secondary:hover { border-color: var(--text); color: var(--text); }
.um-btn-ghost { background: none; border: 1px solid var(--border); padding: 8px 16px; font-size: 13px; color: var(--text-muted); cursor: pointer; transition: all 0.15s; }
.um-btn-ghost:hover { border-color: var(--text-muted); color: var(--text); }
.um-stats { display: flex; align-items: stretch; border: 1px solid var(--border); margin-bottom: 24px; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.05s both; }
.um-stat-card { flex: 1; padding: 20px 24px; display: flex; flex-direction: column; gap: 4px; }
.um-stat-num { font-family: 'Noto Serif SC', serif; font-size: 36px; font-weight: 700; line-height: 1; letter-spacing: -1px; color: var(--text); }
.um-stat-label { font-size: 10px; font-weight: 700; letter-spacing: 1.5px; color: var(--text-muted); text-transform: uppercase; }
.um-stat-divider { width: 1px; background: var(--border); flex-shrink: 0; }
.um-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 16px; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.um-search-wrap { position: relative; display: flex; align-items: center; }
.um-search-icon { position: absolute; left: 10px; width: 14px; height: 14px; color: var(--text-muted); pointer-events: none; }
.um-search { padding: 8px 12px 8px 30px; border: 1px solid var(--border); font-size: 13px; color: var(--text); background: var(--bg); outline: none; width: 180px; }
.um-search:focus { border-color: var(--text); }
.um-select { padding: 8px 10px; border: 1px solid var(--border); font-size: 13px; color: var(--text); background: var(--bg); outline: none; cursor: pointer; }
.um-filter-count { margin-left: auto; font-size: 12px; color: var(--text-muted); }
.um-filter-count strong { color: var(--text); font-weight: 600; }
.um-table-wrap { border: 1px solid var(--border); overflow-x: auto; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.1s both; }
.um-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.um-table th { background: var(--bg-sub); color: var(--text-muted); font-weight: 600; text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 10px; letter-spacing: 1.5px; text-transform: uppercase; }
.um-table td { padding: 11px 12px; border-bottom: 1px solid var(--border); color: var(--text-sub); vertical-align: middle; }
.um-table tr:last-child td { border-bottom: none; }
.um-row { position: relative; transition: background 0.12s; }
.um-row:hover td { background: var(--bg-sub); }
.um-row:hover .um-td-idx { color: var(--accent); font-weight: 700; }
.um-td-idx { color: var(--text-muted); font-size: 11px; font-weight: 500; }
.um-td-id { font-family: 'Noto Serif SC', serif; font-size: 13px; color: var(--text); letter-spacing: 0.3px; }
.um-td-name { font-weight: 600; color: var(--text); }
.um-td-muted { color: var(--text-muted); font-size: 12px; }
.um-role { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; letter-spacing: 0.5px; }
.um-role-dot { width: 6px; height: 14px; border-radius: 1px; flex-shrink: 0; }
.um-role-student .um-role-dot { background: var(--border); }
.um-role-student { color: var(--text-muted); }
.um-role-class_committee .um-role-dot { background: var(--green); }
.um-role-class_committee { color: var(--green); }
.um-role-admin .um-role-dot { background: var(--accent); }
.um-role-admin { color: var(--accent); }
.um-td-ops { white-space: nowrap; }
.um-op { background: none; border: none; font-size: 12px; color: var(--text-muted); cursor: pointer; padding: 2px 4px; transition: color 0.12s; letter-spacing: 0.3px; }
.um-op:hover { color: var(--text); }
.um-op-del:hover { color: var(--accent); }
.um-op-sep { color: var(--border); font-size: 12px; margin: 0 2px; }
.um-empty { text-align: center; padding: 60px 20px; color: var(--text-muted); }
.um-empty-icon { font-size: 32px; margin-bottom: 8px; opacity: 0.3; }
.um-loading { text-align: center; padding: 20px; color: var(--text-muted); font-size: 13px; }
.um-pagination { display: flex; align-items: center; gap: 16px; margin-top: 16px; font-size: 13px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.15s both; }
.um-pg-btn { background: none; border: none; color: var(--text-muted); cursor: pointer; font-size: 12px; padding: 4px 8px; letter-spacing: 0.5px; transition: color 0.12s; }
.um-pg-btn:hover:not(:disabled) { color: var(--text); }
.um-pg-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.um-pg-num { font-family: 'Noto Serif SC', serif; font-size: 18px; font-weight: 700; color: var(--accent); min-width: 24px; text-align: center; }
.um-pg-info { font-size: 11px; color: var(--text-muted); margin-left: auto; }
.um-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 1000; display: flex; align-items: center; justify-content: center; }
.um-modal { background: var(--bg); width: 460px; max-width: 96vw; max-height: 90vh; overflow-y: auto; display: flex; flex-direction: column; border: 1px solid var(--border); box-shadow: 0 20px 60px rgba(0,0,0,0.15); animation: pageFadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both; }
.um-modal-lg { width: 600px; }
.um-modal-head { display: flex; align-items: center; justify-content: space-between; padding: 20px 24px 16px; border-bottom: 1px solid var(--border); }
.um-modal-title { font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text); }
.um-modal-close { background: none; border: none; font-size: 20px; color: var(--text-muted); cursor: pointer; padding: 0 4px; line-height: 1; transition: color 0.12s; }
.um-modal-close:hover { color: var(--text); }
.um-modal-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; flex: 1; }
.um-modal-foot { padding: 12px 24px 20px; display: flex; gap: 10px; justify-content: flex-end; border-top: 1px solid var(--border); }
.um-field { display: flex; flex-direction: column; gap: 5px; }
.um-label { font-size: 10px; font-weight: 700; letter-spacing: 1px; color: var(--text-muted); text-transform: uppercase; }
.um-input { padding: 9px 12px; border: 1px solid var(--border); font-size: 13px; color: var(--text); background: var(--bg); outline: none; transition: border-color 0.12s; }
.um-input:focus { border-color: var(--text); }
.um-input:disabled { background: var(--bg-sub); color: var(--text-muted); cursor: not-allowed; }
.um-hint { font-size: 12px; color: var(--text-muted); line-height: 1.6; }
.um-preview { margin-top: 14px; }
.um-preview-title { font-size: 10px; font-weight: 700; letter-spacing: 1px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 6px; }
.um-preview-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.um-preview-table td { padding: 4px 8px; border: 1px solid var(--border); color: var(--text-sub); }
.um-import-result { margin-top: 14px; padding: 14px; background: var(--bg-sub); border: 1px solid var(--border); }
.um-result-ok { color: var(--green); font-size: 13px; font-weight: 600; margin-bottom: 4px; }
.um-result-skip { color: var(--text-muted); font-size: 12px; margin-bottom: 4px; }
.um-result-err-title { color: var(--accent); font-size: 11px; font-weight: 700; letter-spacing: 0.5px; margin-top: 8px; margin-bottom: 4px; }
.um-result-err { font-size: 12px; color: var(--text-muted); line-height: 1.8; }
.um-op-class:hover { color: #1565C0; }
.um-class-grid { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.um-class-item { padding: 6px 12px; border: 1px solid var(--border); font-size: 12px; color: var(--text); cursor: pointer; transition: all 0.12s; user-select: none; }
.um-class-item:hover:not(.taken) { border-color: var(--text); background: var(--bg-sub); }
.um-class-item.selected { background: var(--text); color: var(--bg); border-color: var(--text); }
.um-class-item.taken { color: var(--text-muted); border-color: var(--border); cursor: not-allowed; opacity: 0.5; }

/* ── Tab 切换 ── */
.um-tabs { display: flex; gap: 0; margin-bottom: 12px; border-bottom: 1px solid var(--border); animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.09s both; }
.um-tab { background: none; border: none; padding: 10px 20px; font-size: 13px; color: var(--text-muted); cursor: pointer; position: relative; letter-spacing: 0.3px; transition: color 0.15s; }
.um-tab::after { content: ''; position: absolute; bottom: -1px; left: 0; right: 0; height: 2px; background: var(--accent); transform: scaleX(0); transition: transform 0.2s cubic-bezier(0.22,1,0.36,1); }
.um-tab.active { color: var(--text); font-weight: 600; }
.um-tab.active::after { transform: scaleX(1); }
.um-tab:hover:not(.active) { color: var(--text-sub); }

/* ── 批量操作栏 ── */
.um-batch-bar { display: flex; align-items: center; gap: 10px; padding: 10px 16px; background: var(--bg-sub); border: 1px solid var(--border); margin-bottom: 10px; animation: pageFadeUp 0.3s cubic-bezier(0.22,1,0.36,1) both; }
.um-batch-count { font-size: 13px; color: var(--text); margin-right: 4px; }
.um-batch-count strong { color: var(--accent); font-weight: 700; }

/* ── 危险按钮 ── */
.um-btn-danger { background: none; border: 1px solid var(--accent); padding: 8px 16px; font-size: 13px; color: var(--accent); cursor: pointer; transition: all 0.15s; }
.um-btn-danger:hover { background: var(--accent); color: #fff; }

/* ── 复选框 ── */
.um-checkbox { width: 14px; height: 14px; cursor: pointer; accent-color: var(--accent); }

/* ── 选中行高亮 ── */
.um-row.selected td { background: rgb(247, 238, 236); background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
.um-row.selected:hover td { background: rgb(245, 231, 228); background: color-mix(in srgb, var(--accent) 10%, var(--bg)); }

/* ── 已归档标签 ── */
.um-archived-tag { font-size: 11px; color: var(--text-muted); letter-spacing: 0.5px; padding: 2px 8px; border: 1px solid var(--border); }
</style>
