<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const list = ref([])
const showForm = ref(false)
const form = ref({ name: '', short_name: '' })
const saving = ref(false)
const editId = ref(null)

async function fetchData() {
  const { data } = await axios.get(`${API}/colleges`, { headers: { Authorization: `Bearer ${token()}` } })
  list.value = data.data || []
}
async function save() {
  if (!form.value.name) return
  saving.value = true
  try {
    if (editId.value) {
      await axios.put(`${API}/colleges/${editId.value}`, form.value, { headers: { Authorization: `Bearer ${token()}` } })
    } else {
      await axios.post(`${API}/colleges`, form.value, { headers: { Authorization: `Bearer ${token()}` } })
    }
    showForm.value = false; form.value = { name: '', short_name: '' }; editId.value = null
    await fetchData()
  } catch (e) {
    alert(e.response?.data?.message || '保存失败')
  } finally { saving.value = false }
}
async function remove(id) {
  if (!confirm('确定删除该学院？')) return
  try {
    await axios.delete(`${API}/colleges/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '删除失败') }
}
function startEdit(col) { editId.value = col.id; form.value = { name: col.name, short_name: col.short_name || '' }; showForm.value = true }
onMounted(fetchData)
</script>
<template>
  <div class="page-head col-manage">
    <div class="cm-header">
      <h2 class="cm-title">学院管理</h2>
      <button class="cm-add-btn" @click="showForm=true;editId=null;form={name:'',short_name:''}">＋ 新增学院</button>
    </div>
    <div class="cm-form main-block" v-if="showForm">
      <input class="cm-input" v-model="form.name" placeholder="学院全名（必填）" />
      <input class="cm-input" v-model="form.short_name" placeholder="简称（选填）" />
      <button class="cm-save-btn" @click="save" :disabled="saving">{{ saving ? '保存中...' : '保存' }}</button>
      <button class="cm-cancel-btn" @click="showForm=false">取消</button>
    </div>
    <div class="cm-list main-block">
      <div v-for="col in list" :key="col.id" class="cm-row">
        <span class="cm-name">{{ col.name }}</span>
        <span class="cm-short">{{ col.short_name }}</span>
        <button class="cm-edit-btn" @click="startEdit(col)">编辑</button>
        <button class="cm-del-btn" @click="remove(col.id)">删除</button>
      </div>
      <div v-if="!list.length" class="cm-empty">暂无学院</div>
    </div>
  </div>
</template>
<style scoped>
@keyframes pageFadeUp { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:translateY(0); } }
.col-manage { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; padding: 32px; }
.cm-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px; }
.cm-title { font-size: 22px; font-weight: 700; color: var(--text-1); }
.cm-add-btn { padding: 8px 18px; background: #C8392B; color: #fff; border: none; border-radius: 8px; cursor: pointer; font-size: 14px; }
.cm-form { display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.main-block { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.cm-input { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card-bg); color: var(--text-1); font-size: 14px; min-width: 200px; }
.cm-save-btn { padding: 8px 16px; background: #C8392B; color: #fff; border: none; border-radius: 8px; cursor: pointer; font-size: 14px; }
.cm-cancel-btn { padding: 8px 16px; background: var(--border); color: var(--text-2); border: none; border-radius: 8px; cursor: pointer; font-size: 14px; }
.cm-list { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
.cm-row { display: flex; align-items: center; gap: 16px; padding: 12px 16px; border-bottom: 1px solid var(--border); font-size: 14px; }
.cm-name { flex: 1; font-weight: 600; color: var(--text-1); }
.cm-short { color: var(--text-3); min-width: 60px; }
.cm-edit-btn { padding: 4px 12px; background: var(--border); border: none; border-radius: 6px; cursor: pointer; color: var(--text-2); font-size: 13px; }
.cm-del-btn { padding: 4px 12px; background: #C8392B18; border: none; border-radius: 6px; cursor: pointer; color: #C8392B; font-size: 13px; }
.cm-empty { padding: 20px; text-align: center; color: var(--text-3); font-size: 14px; }
</style>
