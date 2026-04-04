<script setup>
import { computed, ref, onMounted } from 'vue'
import axios from 'axios'
import { formatAnnouncementTargetRole, getAnnouncementTargetOptions, shouldLockAnnouncementClass } from '../utils/announcementScope'
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const currentUser = computed(() => JSON.parse(localStorage.getItem('user') || '{}'))
const announcementTargetOptions = computed(() => getAnnouncementTargetOptions(currentUser.value.role))
const lockAnnouncementClass = computed(() => shouldLockAnnouncementClass(currentUser.value.role))
const list = ref([])
const showForm = ref(false)
const saving = ref(false)
const classList = ref([])
const form = ref({
  title: '',
  content: '',
  priority: 'normal',
  starts_at: '',
  expires_at: '',
  target_role: 'all',
  target_class: '',
})

async function fetchData() {
  const { data } = await axios.get(`${API}/announcements/all`, { headers: { Authorization: `Bearer ${token()}` } })
  list.value = data.data || []
}

async function fetchClassList() {
  const { data } = await axios.get(`${API}/users/classes`, { headers: { Authorization: `Bearer ${token()}` } })
  classList.value = data.data || data || []
}

async function save() {
  const title = form.value.title.trim()
  const content = form.value.content.trim()
  if (!title || !content) return
  saving.value = true
  try {
    await axios.post(`${API}/announcements`, {
      title,
      content,
      priority: form.value.priority,
      starts_at: form.value.starts_at || null,
      expires_at: form.value.expires_at || null,
      target_role: form.value.target_role || 'all',
      target_class: form.value.target_class || null,
    }, { headers: { Authorization: `Bearer ${token()}` } })
    showForm.value = false
    form.value = {
      title: '',
      content: '',
      priority: 'normal',
      starts_at: '',
      expires_at: '',
      target_role: 'all',
      target_class: '',
    }
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '发布失败') } finally { saving.value = false }
}
async function remove(id) {
  if (!confirm('确定删除？')) return
  await axios.delete(`${API}/announcements/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
  await fetchData()
}
onMounted(async () => { await fetchData(); await fetchClassList() })
</script>
<template>
  <div class="page-head ann-manage">
    <div class="am-header">
      <h2 class="am-title">公告管理</h2>
      <button class="am-add-btn" @click="showForm = !showForm">{{ showForm ? '收起表单' : '＋ 发布公告' }}</button>
    </div>
    <div class="am-form main-block" v-if="showForm">
      <input class="am-input" v-model="form.title" placeholder="标题" />
      <textarea class="am-textarea" v-model="form.content" placeholder="内容" rows="3"></textarea>
      <div class="am-grid two-cols">
        <select class="am-select" v-model="form.priority"><option value="normal">普通</option><option value="urgent">紧急</option></select>
        <select class="am-select" v-model="form.target_role">
          <option v-for="option in announcementTargetOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
      <select class="am-select" v-model="form.target_class" :disabled="lockAnnouncementClass">
        <option value="">{{ lockAnnouncementClass ? '当前账号固定为本班' : '全部班级' }}</option>
        <option v-for="cls in classList" :key="cls" :value="cls">{{ cls }}</option>
      </select>
      <div class="am-grid two-cols">
        <input class="am-input" v-model="form.starts_at" type="datetime-local" />
        <input class="am-input" v-model="form.expires_at" type="datetime-local" />
      </div>
      <button class="am-save-btn" @click="save" :disabled="saving">{{ saving?'发布中...':'发布' }}</button>
      <button class="am-cancel-btn" @click="showForm=false">取消</button>
    </div>
    <div class="am-list main-block">
      <div v-for="ann in list" :key="ann.id" class="am-row">
        <div class="am-row-left">
          <span class="am-badge" :class="ann.priority==='urgent'?'badge-urgent':'badge-normal'">{{ ann.priority==='urgent'?'紧急':'普通' }}</span>
          <div class="am-row-copy">
            <span class="am-ann-title">{{ ann.title }}</span>
            <p class="am-summary">{{ ann.content }}</p>
            <span class="am-meta">
              <template v-if="ann.creator_name">发布者：{{ ann.creator_name }}</template>
              <template v-if="ann.target_role && ann.target_role !== 'all'"> · {{ formatAnnouncementTargetRole(ann.target_role) }}</template>
              <template v-if="ann.target_class"> · {{ ann.target_class }}</template>
              <template v-if="ann.expires_at"> · 至 {{ ann.expires_at.slice(0,10) }}</template>
            </span>
          </div>
        </div>
        <div class="am-row-right">
          <span class="am-date">{{ ann.created_at?.slice(0,10) }}</span>
          <button class="am-del-btn" @click="remove(ann.id)">删除</button>
        </div>
      </div>
      <div v-if="!list.length" class="am-empty">暂无公告</div>
    </div>
  </div>
</template>
<style scoped>
@keyframes pageFadeUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
.ann-manage{animation:pageFadeUp 0.38s cubic-bezier(.22,1,.36,1) both;padding:32px}
.am-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px}
.am-title{font-size:22px;font-weight:700;color:var(--text-1)}
.am-add-btn{padding:8px 18px;background:#C8392B;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}
.main-block{animation:pageFadeUp 0.42s cubic-bezier(.22,1,.36,1) .08s both}
.am-form{display:flex;flex-direction:column;gap:10px;margin-bottom:20px;background:var(--card-bg);border:1px solid var(--border);border-radius:10px;padding:16px}
.am-grid{display:grid;gap:10px}
.two-cols{grid-template-columns:repeat(2,minmax(0,1fr))}
.am-input,.am-textarea,.am-select{padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text-1);font-size:14px}
.am-textarea{resize:vertical}
.am-save-btn{padding:8px 16px;background:#C8392B;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px;align-self:flex-start}
.am-cancel-btn{padding:8px 16px;background:var(--border);color:var(--text-2);border:none;border-radius:8px;cursor:pointer;font-size:14px;align-self:flex-start}
.am-list{border:1px solid var(--border);border-radius:10px;overflow:hidden}
.am-row{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid var(--border);gap:12px}
.am-row-left{display:flex;align-items:flex-start;gap:10px;min-width:0}
.am-row-copy{display:flex;flex-direction:column;gap:4px;min-width:0}
.am-row-right{display:flex;align-items:center;gap:12px;flex-shrink:0}
.am-badge{font-size:11px;padding:2px 8px;border-radius:20px;flex-shrink:0}
.badge-urgent{background:#C8392B18;color:#C8392B}
.badge-normal{background:var(--border);color:var(--text-3)}
.am-ann-title{font-size:14px;color:var(--text-1)}
.am-summary{margin:0;font-size:13px;line-height:1.6;color:var(--text-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.am-meta{font-size:12px;color:var(--text-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-date{font-size:12px;color:var(--text-3)}
.am-del-btn{padding:4px 10px;background:#C8392B18;border:none;border-radius:6px;cursor:pointer;color:#C8392B;font-size:13px}
.am-empty{padding:20px;text-align:center;color:var(--text-3);font-size:14px}
@media (max-width: 640px){.two-cols{grid-template-columns:1fr}.am-row{flex-direction:column;align-items:flex-start}.am-row-right{width:100%;justify-content:space-between}}
</style>
