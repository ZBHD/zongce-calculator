<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const list = ref([])
const counselors = ref([])
const classes = ref([])
const form = ref({ counselor_id: '', class_name: '' })
const showForm = ref(false)
const saving = ref(false)
const importing = ref(false)

async function fetchData() {
  const [ccRes, usersRes, classRes] = await Promise.all([
    axios.get(`${API}/counselor-classes`, { headers: { Authorization: `Bearer ${token()}` } }),
    axios.get(`${API}/users?role=counselor&pageSize=200`, { headers: { Authorization: `Bearer ${token()}` } }),
    axios.get(`${API}/users/classes`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: { data: [] } }))
  ])
  list.value = ccRes.data.data || []
  counselors.value = usersRes.data.data || []
  classes.value = classRes.data.data || []
}
async function save() {
  if (!form.value.counselor_id || !form.value.class_name) return
  saving.value = true
  try {
    await axios.post(`${API}/counselor-classes`, form.value, { headers: { Authorization: `Bearer ${token()}` } })
    showForm.value = false; form.value = { counselor_id: '', class_name: '' }
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '保存失败') } finally { saving.value = false }
}
async function remove(id) {
  if (!confirm('确定删除该关联？')) return
  await axios.delete(`${API}/counselor-classes/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
  await fetchData()
}
async function onImport(e) {
  const file = e.target.files[0]; if (!file) return
  importing.value = true
  try {
    const fd = new FormData(); fd.append('file', file)
    const { data } = await axios.post(`${API}/counselor-classes/batch-import`, fd, { headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'multipart/form-data' } })
    alert(`导入完成：新增 ${data.created}，跳过 ${data.skipped}，失败 ${data.errors?.length || 0} 条`)
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '导入失败') } finally { importing.value = false; e.target.value = '' }
}
onMounted(fetchData)
</script>
<template>
  <div class="page-head cc-manage">
    <div class="cc-header">
      <h2 class="cc-title">辅导员-班级配置</h2>
      <div class="cc-actions">
        <label class="cc-import-btn">{{ importing ? '导入中...' : 'Excel导入' }}<input type="file" accept=".xlsx,.xls" @change="onImport" style="display:none" :disabled="importing" /></label>
        <button class="cc-add-btn" @click="showForm=true">＋ 新增关联</button>
      </div>
    </div>
    <div class="cc-tip">Excel 表头：counselor_username（辅导员登录账号）、class_name（班级名称）</div>
    <div class="cc-form main-block" v-if="showForm">
      <select class="cc-select" v-model="form.counselor_id">
        <option value="">选择辅导员</option>
        <option v-for="u in counselors" :key="u.id" :value="u.id">{{ u.name }}（{{ u.student_id }}）</option>
      </select>
      <select class="cc-select" v-model="form.class_name">
        <option value="">选择班级</option>
        <option v-for="cls in classes" :key="cls" :value="cls">{{ cls }}</option>
      </select>
      <button class="cc-save-btn" @click="save" :disabled="saving">{{ saving ? '保存中...' : '保存' }}</button>
      <button class="cc-cancel-btn" @click="showForm=false">取消</button>
    </div>
    <div class="cc-list main-block">
      <div class="cc-thead"><span>辅导员</span><span>班级</span><span>学院</span><span></span></div>
      <div v-for="row in list" :key="row.id" class="cc-row">
        <span>{{ row.counselor_name }}</span>
        <span>{{ row.class_name }}</span>
        <span>{{ row.college_name }}</span>
        <button class="cc-del-btn" @click="remove(row.id)">删除</button>
      </div>
      <div v-if="!list.length" class="cc-empty">暂无配置</div>
    </div>
  </div>
</template>
<style scoped>
@keyframes pageFadeUp { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:translateY(0); } }
.cc-manage { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; padding: 32px; }
.cc-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.cc-title { font-size: 22px; font-weight: 700; color: var(--text-1); }
.cc-actions { display: flex; gap: 10px; }
.cc-add-btn, .cc-import-btn { padding: 8px 16px; background: #C8392B; color: #fff; border: none; border-radius: 8px; cursor: pointer; font-size: 14px; }
.cc-import-btn { background: var(--border); color: var(--text-1); }
.cc-tip { font-size: 12px; color: var(--text-3); margin-bottom: 20px; }
.main-block { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.cc-form { display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; }
.cc-input, .cc-select { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-bg); color: var(--text-1); font-size: 14px; min-width: 180px; }
.cc-save-btn { padding: 8px 16px; background: #C8392B; color: #fff; border: none; border-radius: 8px; cursor: pointer; font-size: 14px; }
.cc-cancel-btn { padding: 8px 16px; background: var(--border); color: var(--text-2); border: none; border-radius: 8px; cursor: pointer; font-size: 14px; }
.cc-list { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.cc-thead { display: grid; grid-template-columns: 1fr 1fr 1fr 60px; padding: 10px 16px; background: var(--sidebar-bg); font-size: 12px; color: var(--text-3); font-weight: 600; }
.cc-row { display: grid; grid-template-columns: 1fr 1fr 1fr 60px; padding: 12px 16px; border-top: 1px solid var(--border); font-size: 14px; color: var(--text-1); align-items: center; }
.cc-del-btn { padding: 4px 10px; background: #C8392B18; border: none; border-radius: 6px; cursor: pointer; color: #C8392B; font-size: 13px; }
.cc-empty { padding: 20px; text-align: center; color: var(--text-3); font-size: 14px; }
</style>
