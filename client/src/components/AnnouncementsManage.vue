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

const emptyForm = () => ({
  title: '',
  content: '',
  priority: 'normal',
  starts_at: '',
  expires_at: '',
  target_roles: ['all'],
  target_classes: [],
})
const form = ref(emptyForm())

// 多选角色 toggle
function toggleRole(val) {
  if (val === 'all') {
    form.value.target_roles = ['all']
    return
  }
  const roles = form.value.target_roles.filter(r => r !== 'all')
  const idx = roles.indexOf(val)
  if (idx >= 0) roles.splice(idx, 1)
  else roles.push(val)
  form.value.target_roles = roles.length ? roles : ['all']
}

// 多选班级 toggle
function toggleClass(cls) {
  const classes = form.value.target_classes
  const idx = classes.indexOf(cls)
  if (idx >= 0) classes.splice(idx, 1)
  else classes.push(cls)
}

function isRoleSelected(val) {
  if (val === 'all') return form.value.target_roles.includes('all')
  return form.value.target_roles.includes(val)
}

function formatTargetRoles(targetRoleRaw) {
  if (!targetRoleRaw) return ''
  return targetRoleRaw.split(',').map(r => formatAnnouncementTargetRole(r.trim())).join('、')
}

function formatTargetClasses(targetClassRaw) {
  if (!targetClassRaw) return ''
  return targetClassRaw.split(',').map(c => c.trim()).join('、')
}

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
      target_roles: form.value.target_roles,
      target_classes: lockAnnouncementClass.value ? [] : form.value.target_classes,
    }, { headers: { Authorization: `Bearer ${token()}` } })
    showForm.value = false
    form.value = emptyForm()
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
      <button class="am-add-btn" @click="showForm = !showForm">{{ showForm ? '收起' : '＋ 发布公告' }}</button>
    </div>

    <div class="am-form main-block" v-if="showForm">
      <input class="am-input" v-model="form.title" placeholder="标题" />
      <textarea class="am-textarea" v-model="form.content" placeholder="内容" rows="3"></textarea>

      <div class="am-field-group">
        <label class="am-field-label">优先级</label>
        <div class="am-tag-row">
          <button
            class="am-tag"
            :class="{ active: form.priority === 'normal' }"
            @click="form.priority = 'normal'"
            type="button"
          >普通</button>
          <button
            class="am-tag am-tag-urgent"
            :class="{ active: form.priority === 'urgent' }"
            @click="form.priority = 'urgent'"
            type="button"
          >紧急</button>
        </div>
      </div>

      <div class="am-field-group">
        <label class="am-field-label">目标角色 <span class="am-field-hint">可多选</span></label>
        <div class="am-tag-row">
          <button
            v-for="opt in announcementTargetOptions"
            :key="opt.value"
            class="am-tag"
            :class="{ active: isRoleSelected(opt.value) }"
            @click="toggleRole(opt.value)"
            type="button"
          >{{ opt.label }}</button>
        </div>
      </div>

      <div class="am-field-group" v-if="!lockAnnouncementClass">
        <label class="am-field-label">目标班级 <span class="am-field-hint">可多选，不选则全部</span></label>
        <div class="am-tag-row am-tag-wrap">
          <button
            v-for="cls in classList"
            :key="cls"
            class="am-tag am-tag-sm"
            :class="{ active: form.target_classes.includes(cls) }"
            @click="toggleClass(cls)"
            type="button"
          >{{ cls }}</button>
          <span v-if="!classList.length" class="am-field-hint">暂无班级数据</span>
        </div>
      </div>
      <div class="am-field-group" v-else>
        <label class="am-field-label">目标班级</label>
        <div class="am-tag-row">
          <span class="am-tag active" style="cursor:default">本班（固定）</span>
        </div>
      </div>

      <div class="am-grid two-cols">
        <div class="am-field-group">
          <label class="am-field-label">生效时间</label>
          <input class="am-input" v-model="form.starts_at" type="datetime-local" />
        </div>
        <div class="am-field-group">
          <label class="am-field-label">过期时间</label>
          <input class="am-input" v-model="form.expires_at" type="datetime-local" />
        </div>
      </div>

      <div class="am-form-actions">
        <button class="am-save-btn" @click="save" :disabled="saving">{{ saving ? '发布中…' : '发布' }}</button>
        <button class="am-cancel-btn" @click="showForm = false; form = emptyForm()">取消</button>
      </div>
    </div>

    <div class="am-list main-block">
      <div v-for="ann in list" :key="ann.id" class="am-row">
        <div class="am-row-left">
          <span class="am-badge" :class="ann.priority === 'urgent' ? 'badge-urgent' : 'badge-normal'">
            {{ ann.priority === 'urgent' ? '紧急' : '普通' }}
          </span>
          <div class="am-row-copy">
            <span class="am-ann-title">{{ ann.title }}</span>
            <p class="am-summary">{{ ann.content }}</p>
            <span class="am-meta">
              <template v-if="ann.creator_name">发布者：{{ ann.creator_name }}</template>
              <template v-if="ann.target_role && ann.target_role !== 'all'"> · {{ formatTargetRoles(ann.target_role) }}</template>
              <template v-if="ann.target_class"> · {{ formatTargetClasses(ann.target_class) }}</template>
              <template v-if="ann.expires_at"> · 至 {{ ann.expires_at.slice(0, 10) }}</template>
            </span>
          </div>
        </div>
        <div class="am-row-right">
          <span class="am-date">{{ ann.created_at?.slice(0, 10) }}</span>
          <button class="am-del-btn" @click="remove(ann.id)">删除</button>
        </div>
      </div>
      <div v-if="!list.length" class="am-empty">暂无公告</div>
    </div>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px) } to { opacity: 1; transform: translateY(0) } }
.ann-manage { animation: pageFadeUp 0.38s cubic-bezier(.22,1,.36,1) both; padding: 32px }
.am-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 24px }
.am-title { font-size: 22px; font-weight: 700; color: var(--text-1) }
.am-add-btn { padding: 8px 18px; background: #C8392B; color: #fff; border: none; border-radius: 8px; cursor: pointer; font-size: 14px }
.main-block { animation: pageFadeUp 0.42s cubic-bezier(.22,1,.36,1) .08s both }

.am-form { display: flex; flex-direction: column; gap: 12px; margin-bottom: 20px; background: var(--card-bg); border: 1px solid var(--border); border-radius: 10px; padding: 16px }
.am-field-group { display: flex; flex-direction: column; gap: 6px }
.am-field-label { font-size: 12px; color: var(--text-3); font-weight: 500 }
.am-field-hint { font-size: 11px; color: var(--text-3); font-weight: 400; margin-left: 4px }

.am-tag-row { display: flex; flex-wrap: wrap; gap: 6px }
.am-tag-wrap { max-height: 120px; overflow-y: auto }
.am-tag {
  padding: 4px 12px; border: 1px solid var(--border); border-radius: 20px;
  background: var(--bg); color: var(--text-2); font-size: 13px; cursor: pointer;
  transition: all 0.15s ease; white-space: nowrap;
}
.am-tag:hover { border-color: #C8392B; color: #C8392B }
.am-tag.active { background: #C8392B; border-color: #C8392B; color: #fff }
.am-tag-urgent.active { background: #C8392B; border-color: #C8392B }
.am-tag-sm { padding: 3px 10px; font-size: 12px }

.am-grid { display: grid; gap: 10px }
.two-cols { grid-template-columns: repeat(2, minmax(0, 1fr)) }
.am-input, .am-textarea { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text-1); font-size: 14px; width: 100%; box-sizing: border-box }
.am-textarea { resize: vertical }

.am-form-actions { display: flex; gap: 8px; margin-top: 4px }
.am-save-btn { padding: 8px 16px; background: #C8392B; color: #fff; border: none; border-radius: 8px; cursor: pointer; font-size: 14px }
.am-cancel-btn { padding: 8px 16px; background: var(--border); color: var(--text-2); border: none; border-radius: 8px; cursor: pointer; font-size: 14px }

.am-list { border: 1px solid var(--border); border-radius: 10px; overflow: hidden }
.am-row { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--border); gap: 12px }
.am-row-left { display: flex; align-items: flex-start; gap: 10px; min-width: 0 }
.am-row-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0 }
.am-row-right { display: flex; align-items: center; gap: 12px; flex-shrink: 0 }
.am-badge { font-size: 11px; padding: 2px 8px; border-radius: 20px; flex-shrink: 0 }
.badge-urgent { background: #C8392B18; color: #C8392B }
.badge-normal { background: var(--border); color: var(--text-3) }
.am-ann-title { font-size: 14px; color: var(--text-1) }
.am-summary { margin: 0; font-size: 13px; line-height: 1.6; color: var(--text-2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }
.am-meta { font-size: 12px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.am-date { font-size: 12px; color: var(--text-3) }
.am-del-btn { padding: 4px 10px; background: #C8392B18; border: none; border-radius: 6px; cursor: pointer; color: #C8392B; font-size: 13px }
.am-empty { padding: 20px; text-align: center; color: var(--text-3); font-size: 14px }

@media (max-width: 640px) {
  .two-cols { grid-template-columns: 1fr }
  .am-row { flex-direction: column; align-items: flex-start }
  .am-row-right { width: 100%; justify-content: space-between }
}
</style>
