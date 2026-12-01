<script setup>
import { computed, ref, onMounted } from 'vue'
import axios from 'axios'
import { formatAnnouncementTargetRole, getAnnouncementTargetOptions, shouldLockAnnouncementClass } from '../../utils/announcementScope'
import { readStoredUser } from '../../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const currentUser = computed(() => readStoredUser())
const announcementTargetOptions = computed(() => getAnnouncementTargetOptions(currentUser.value.role))
const lockAnnouncementClass = computed(() => shouldLockAnnouncementClass(currentUser.value.role))

const list = ref([])
const showForm = ref(false)
const saving = ref(false)
const classList = ref([])
const annDetail = ref(null)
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
  const { data } = await axios.get(`${API}/announcements/all`, {
    headers: { Authorization: `Bearer ${token()}` },
  })
  list.value = data.data || []
}

async function fetchClassList() {
  const { data } = await axios.get(`${API}/users/classes`, {
    headers: { Authorization: `Bearer ${token()}` },
  })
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
    }, {
      headers: { Authorization: `Bearer ${token()}` },
    })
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
  } catch (e) {
    alert(e.response?.data?.message || '发布失败')
  } finally {
    saving.value = false
  }
}

async function remove(id) {
  if (!confirm('确定删除此公告？')) return
  await axios.delete(`${API}/announcements/${id}`, {
    headers: { Authorization: `Bearer ${token()}` },
  })
  await fetchData()
}

onMounted(async () => {
  await fetchData()
  await fetchClassList()
})
</script>

<template>
  <div class="cma-root">
    <div class="cma-head">
      <div>
        <h2 class="cma-title">公告管理</h2>
      </div>
      <button class="cma-add-btn" @click="showForm = !showForm">
        {{ showForm ? '收起' : '＋ 发布' }}
      </button>
    </div>

    <div class="cma-form" v-if="showForm">
      <input class="cma-input" v-model="form.title" placeholder="标题（必填）" />
      <textarea class="cma-textarea" v-model="form.content" placeholder="内容（必填）" rows="4" />
      <div class="cma-form-row cma-form-row-grid">
        <select class="cma-select" v-model="form.priority">
          <option value="normal">普通</option>
          <option value="urgent">紧急</option>
        </select>
        <select class="cma-select" v-model="form.target_role">
          <option v-for="option in announcementTargetOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
      <select class="cma-select" v-model="form.target_class" :disabled="lockAnnouncementClass">
        <option value="">{{ lockAnnouncementClass ? '当前账号固定为本班' : '全部班级' }}</option>
        <option v-for="cls in classList" :key="cls" :value="cls">{{ cls }}</option>
      </select>
      <div class="cma-form-row cma-form-row-grid">
        <input class="cma-input cma-date-input" v-model="form.starts_at" type="datetime-local" />
        <input class="cma-input cma-date-input" v-model="form.expires_at" type="datetime-local" />
      </div>
      <div class="cma-form-btns">
        <button class="cma-btn cma-btn-save" :disabled="saving" @click="save">
          {{ saving ? '发布中…' : '发布公告' }}
        </button>
        <button class="cma-btn cma-btn-cancel" @click="showForm = false">取消</button>
      </div>
    </div>

    <div class="cma-list" v-if="list.length">
      <div v-for="ann in list" :key="ann.id" class="cma-item" @click="annDetail = ann">
        <div class="cma-item-top">
          <span class="cma-badge" :class="ann.priority === 'urgent' ? 'badge-urgent' : 'badge-normal'">
            {{ ann.priority === 'urgent' ? '紧急' : '普通' }}
          </span>
          <span class="cma-ann-title">{{ ann.title }}</span>
        </div>
        <div class="cma-item-meta-row">
          <span class="cma-meta">
            <template v-if="ann.creator_name">发布者：{{ ann.creator_name }}</template>
            <template v-if="ann.target_role && ann.target_role !== 'all'"> · {{ formatAnnouncementTargetRole(ann.target_role) }}</template>
            <template v-if="ann.target_class"> · {{ ann.target_class }}</template>
            <template v-if="ann.expires_at"> · 至 {{ ann.expires_at.slice(0,10) }}</template>
          </span>
        </div>
        <div class="cma-item-meta">
          <span class="cma-date">{{ ann.created_at ? new Date(ann.created_at).toLocaleDateString() : '' }}</span>
          <button class="cma-del-btn" @click="remove(ann.id)">删除</button>
        </div>
      </div>
    </div>
    <div class="cma-empty" v-else>暂无公告</div>

    <!-- 公告详情 Sheet -->
    <transition name="sheet">
      <div v-if="annDetail" class="cma-overlay" @click.self="annDetail = null">
        <div class="cma-sheet">
          <div class="cma-sheet-tag">公告</div>
          <div class="cma-sheet-title">{{ annDetail.title }}</div>
          <div v-if="annDetail.creator_name" class="cma-sheet-meta">发布者：{{ annDetail.creator_name }}</div>
          <div class="cma-sheet-content">{{ annDetail.content }}</div>
          <div class="cma-sheet-time">{{ annDetail.created_at?.slice(0,16)?.replace('T',' ') }}</div>
          <button class="cma-sheet-close" @click="annDetail = null">关闭</button>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');
.cma-root {
  padding: 16px 14px 24px;
  max-width: 480px;
  margin: 0 auto;
}
.cma-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 16px;
}
.cma-title {
  font-family: 'Lora', serif;
  font-size: 26px;
  font-weight: 400;
  color: var(--text);
  margin: 0;
}
.cma-add-btn {
  padding: 8px 16px;
  background: #C8392B;
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  cursor: pointer;
  white-space: nowrap;
  margin-top: 4px;
}
.cma-form {
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 12px;
  padding: 16px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cma-input,
.cma-select {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 8px;
  background: var(--bg, #fff);
  color: var(--text-1, #111);
  font-size: 14px;
}
.cma-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 10px 12px;
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 8px;
  background: var(--bg, #fff);
  color: var(--text-1, #111);
  font-size: 14px;
  resize: vertical;
}
.cma-form-row {
  display: flex;
  gap: 8px;
}
.cma-form-row-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.cma-date-input {
  flex: 1;
}
.cma-form-btns {
  display: flex;
  gap: 8px;
}
.cma-btn {
  flex: 1;
  padding: 10px 0;
  font-size: 14px;
  font-weight: 500;
  border: none;
  border-radius: 8px;
  cursor: pointer;
}
.cma-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.cma-btn-save {
  background: #C8392B;
  color: #fff;
}
.cma-btn-cancel {
  background: var(--border, #e5e5e5);
  color: var(--text-2, #666);
}
.cma-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cma-item {
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 12px;
  padding: 14px;
}
.cma-item-top {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.cma-item-meta-row {
  margin-bottom: 8px;
}
.cma-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
  white-space: nowrap;
  flex-shrink: 0;
}
.badge-urgent {
  background: rgba(200, 57, 43, 0.1);
  color: #C8392B;
}
.badge-normal {
  background: var(--border, #e5e5e5);
  color: var(--text-3, #777);
}
.cma-ann-title {
  font-size: 15px;
  font-weight: 500;
  color: var(--text-1, #111);
}
.cma-meta {
  font-size: 12px;
  color: var(--text-3, #777);
}
.cma-item-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.cma-date {
  font-size: 12px;
  color: var(--text-3, #777);
}
.cma-del-btn {
  border: none;
  background: rgba(200, 57, 43, 0.12);
  color: #C8392B;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 13px;
}
.cma-empty {
  text-align: center;
  color: var(--text-3, #777);
  padding: 28px 0;
}
@media (max-width: 520px) {
  .cma-form-row-grid {
    grid-template-columns: 1fr;
  }
}

/* 公告详情 Sheet */
.cma-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 100;
  display: flex;
  align-items: flex-end;
}
.cma-sheet {
  width: 100%;
  background: var(--bg-card, #fff);
  border-radius: 18px 18px 0 0;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 75vh;
  overflow-y: auto;
}
.cma-sheet-tag {
  font-size: 10px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-3, #777);
}
.cma-sheet-title {
  font-size: 18px;
  font-weight: 700;
  color: var(--text-1, #111);
  line-height: 1.4;
}
.cma-sheet-meta {
  font-size: 12px;
  color: var(--text-3, #777);
}
.cma-sheet-content {
  font-size: 14px;
  color: var(--text-2, #666);
  line-height: 1.8;
  white-space: pre-wrap;
}
.cma-sheet-time {
  font-size: 11px;
  color: var(--text-3, #777);
}
.cma-sheet-close {
  width: 100%;
  padding: 14px;
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 10px;
  font-size: 14px;
  background: none;
  color: var(--text-2, #666);
  cursor: pointer;
  margin-top: 4px;
}
.cma-sheet-close:active { background: var(--border, #e5e5e5); }

.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .cma-sheet { transition: transform 0.26s cubic-bezier(0.22,1,0.36,1); }
.sheet-leave-active .cma-sheet { transition: transform 0.2s ease; }
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .cma-sheet, .sheet-leave-to .cma-sheet { transform: translateY(100%); }
</style>
