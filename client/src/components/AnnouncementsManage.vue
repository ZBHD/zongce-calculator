<script setup>
import { computed, ref, onMounted } from 'vue'
import axios from 'axios'
import { formatAnnouncementTargetRole, getAnnouncementTargetOptions, shouldLockAnnouncementClass } from '../utils/announcementScope'
import { readStoredUser } from '../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const currentUser = computed(() => readStoredUser())
const announcementTargetOptions = computed(() => getAnnouncementTargetOptions(currentUser.value.role))
const lockAnnouncementClass = computed(() => shouldLockAnnouncementClass(currentUser.value.role))

const list = ref([])
const statusFilter = ref('all')
const selectedAnnouncement = ref(null)
const loading = ref(false)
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
  loading.value = true
  const { data } = await axios.get(`${API}/announcements/all`, { params: { status: statusFilter.value }, headers: { Authorization: `Bearer ${token()}` } })
  list.value = data.data || []
  loading.value = false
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
  if (!confirm('确定撤回这条公告？撤回后普通用户将立即不可见，但审计记录会保留。')) return
  await axios.delete(`${API}/announcements/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
  await fetchData()
}

function statusLabel(ann) {
  if (ann.status === 'withdrawn') return '已撤回'
  const now = Date.now()
  if (ann.starts_at && new Date(ann.starts_at).getTime() > now) return '定时发布'
  if (ann.expires_at && new Date(ann.expires_at).getTime() <= now) return '已过期'
  return '已发布'
}

function statusClass(ann) {
  return { 'is-withdrawn': ann.status === 'withdrawn', 'is-scheduled': statusLabel(ann) === '定时发布', 'is-expired': statusLabel(ann) === '已过期' }
}

onMounted(async () => { await fetchData(); await fetchClassList() })
</script>

<template>
  <div class="am-page">
    <!-- 页面头部 -->
    <div class="am-head">
      <div class="am-head-left">
        <div class="am-eyebrow">ANNOUNCEMENTS</div>
        <h1 class="am-title">公告管理</h1>
      </div>
      <button class="am-add-btn" @click="showForm = !showForm">
        <span class="am-add-icon">{{ showForm ? '−' : '+' }}</span>
        {{ showForm ? '收起' : '发布公告' }}
      </button>
    </div>

    <div class="am-toolbar" role="toolbar" aria-label="公告筛选">
      <span class="am-toolbar-label">状态</span>
      <button v-for="opt in [{value:'all',label:'全部'}, {value:'published',label:'已发布'}, {value:'scheduled',label:'定时发布'}, {value:'expired',label:'已过期'}, {value:'withdrawn',label:'已撤回'}]" :key="opt.value" type="button" class="am-filter" :class="{ active: statusFilter === opt.value }" @click="statusFilter = opt.value; fetchData()">{{ opt.label }}</button>
      <span class="am-audit-hint" v-if="currentUser.role === 'school_admin'">校级全量审计视图</span>
    </div>

    <!-- 发布表单 -->
    <Transition name="am-form">
      <div class="am-form" v-if="showForm">
        <div class="am-form-section">
          <div class="am-field">
            <label class="am-label">公告标题 <span class="am-req">*</span></label>
            <input class="am-input" v-model="form.title" placeholder="请输入公告标题" />
          </div>
          <div class="am-field">
            <label class="am-label">公告内容 <span class="am-req">*</span></label>
            <textarea class="am-textarea" v-model="form.content" placeholder="请输入公告内容…" rows="4"></textarea>
          </div>
        </div>

        <div class="am-form-row">
          <div class="am-field">
            <label class="am-label">优先级</label>
            <div class="am-tag-group">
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

          <div class="am-field">
            <label class="am-label">目标角色 <span class="am-hint">可多选</span></label>
            <div class="am-tag-group am-tag-wrap">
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
        </div>

        <div class="am-field" v-if="!lockAnnouncementClass">
          <label class="am-label">目标班级 <span class="am-hint">可多选，不选则全部</span></label>
          <div class="am-tag-group am-tag-wrap">
            <button
              v-for="cls in classList"
              :key="cls"
              class="am-tag am-tag-sm"
              :class="{ active: form.target_classes.includes(cls) }"
              @click="toggleClass(cls)"
              type="button"
            >{{ cls }}</button>
            <span v-if="!classList.length" class="am-empty-hint">暂无班级数据</span>
          </div>
        </div>
        <div class="am-field" v-else>
          <label class="am-label">目标班级</label>
          <div class="am-tag-group">
            <span class="am-tag active" style="cursor:default">本班（固定）</span>
          </div>
        </div>

        <div class="am-form-row two-cols">
          <div class="am-field">
            <label class="am-label">生效时间</label>
            <input class="am-input" v-model="form.starts_at" type="datetime-local" />
          </div>
          <div class="am-field">
            <label class="am-label">过期时间</label>
            <input class="am-input" v-model="form.expires_at" type="datetime-local" />
          </div>
        </div>

        <div class="am-form-actions">
          <button class="am-btn am-btn-ghost" @click="showForm = false; form = emptyForm()">取消</button>
          <button class="am-btn am-btn-primary" @click="save" :disabled="saving">{{ saving ? '发布中…' : '发布公告' }}</button>
        </div>
      </div>
    </Transition>

    <!-- 公告列表 -->
    <div class="am-list">
      <div v-if="loading" class="am-empty"><span class="am-empty-icon">…</span><span>正在加载公告</span></div>
      <div v-else-if="!list.length" class="am-empty">
        <span class="am-empty-icon">◐</span>
        <span>暂无公告记录</span>
      </div>
      <div
        v-else
        v-for="(ann, i) in list"
        :key="ann.id"
        class="am-item"
        :class="{ 'am-item-urgent': ann.priority === 'urgent' }"
        :style="{ animationDelay: (0.05 + i * 0.05) + 's' }"
      >
        <div class="am-item-bar" :style="{ background: ann.priority === 'urgent' ? '#C8392B' : '#9CA3AF' }"></div>
        <div class="am-item-body">
          <div class="am-item-top">
            <span class="am-badge" :class="ann.priority === 'urgent' ? 'am-badge-urgent' : 'am-badge-normal'">
              {{ ann.priority === 'urgent' ? '紧急' : '普通' }}
            </span>
            <button class="am-item-title am-title-button" type="button" @click="selectedAnnouncement = ann">{{ ann.title }}</button>
            <span class="am-status" :class="statusClass(ann)">{{ statusLabel(ann) }}</span>
            <span class="am-item-date">{{ ann.created_at?.slice(0, 10) }}</span>
            <button v-if="ann.status !== 'withdrawn'" class="am-del-btn" @click="remove(ann.id)">撤回</button>
          </div>
          <p class="am-item-content">{{ ann.content }}</p>
          <div class="am-item-meta">
            <span v-if="ann.creator_name">发布者：{{ ann.creator_name }}</span>
            <span v-if="ann.target_role && ann.target_role !== 'all'"> · {{ formatTargetRoles(ann.target_role) }}</span>
            <span v-if="ann.target_class"> · {{ formatTargetClasses(ann.target_class) }}</span>
            <span v-if="ann.expires_at"> · 至 {{ ann.expires_at.slice(0, 10) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="selectedAnnouncement" class="am-modal-backdrop" @click.self="selectedAnnouncement = null">
      <section class="am-modal" role="dialog" aria-modal="true" aria-label="公告详情">
        <div class="am-modal-head"><div><span class="am-eyebrow">DETAIL</span><h2>{{ selectedAnnouncement.title }}</h2></div><button class="am-close" type="button" aria-label="关闭详情" @click="selectedAnnouncement = null">×</button></div>
        <div class="am-modal-meta"><span class="am-status" :class="statusClass(selectedAnnouncement)">{{ statusLabel(selectedAnnouncement) }}</span><span>{{ selectedAnnouncement.creator_name || '系统' }}</span><span>{{ selectedAnnouncement.created_at?.slice(0, 16) }}</span></div>
        <p class="am-modal-content">{{ selectedAnnouncement.content }}</p>
        <div class="am-modal-meta"><span>目标角色：{{ formatTargetRoles(selectedAnnouncement.target_role) || '全部' }}</span><span v-if="selectedAnnouncement.target_class">目标班级：{{ formatTargetClasses(selectedAnnouncement.target_class) }}</span><span v-if="selectedAnnouncement.expires_at">过期：{{ selectedAnnouncement.expires_at.slice(0, 16) }}</span></div>
        <div class="am-modal-actions"><button class="am-btn am-btn-ghost" type="button" @click="selectedAnnouncement = null">关闭</button><button v-if="selectedAnnouncement.status !== 'withdrawn'" class="am-btn am-btn-danger" type="button" @click="remove(selectedAnnouncement.id); selectedAnnouncement = null">撤回公告</button></div>
      </section>
    </div>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes itemFadeUp {
  from { opacity: 0; transform: translateY(10px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* 页面容器 */
.am-page {
  padding: 40px 48px;
  min-height: 100vh;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

/* 页面头部 */
.am-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 32px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.06s both;
}
.am-head-left {}
.am-eyebrow {
  font-size: 10px;
  letter-spacing: 4px;
  color: var(--text-faint, #999);
  text-transform: uppercase;
  margin-bottom: 8px;
}
.am-title {
  font-size: 26px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
  font-family: 'Noto Serif SC', serif;
  margin: 0;
}
.am-add-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 20px;
  background: var(--text, #1A1A1A);
  color: var(--bg, #FAFAF8);
  border: none;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  letter-spacing: 0.5px;
  transition: opacity 0.15s, transform 0.15s;
}
.am-add-btn:hover { opacity: 0.85; transform: translateY(-1px); }
.am-add-icon { font-size: 16px; line-height: 1; }

/* 表单 */
.am-form {
  background: var(--bg-sub, #F5F4F0);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 12px;
  padding: 24px;
  margin-bottom: 32px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.04);
}
.am-form-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin-bottom: 20px;
}
.am-form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}
.am-form-row.two-cols { grid-template-columns: 1fr 1fr; }
.am-field { display: flex; flex-direction: column; gap: 6px; }
.am-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted, #666);
  letter-spacing: 0.5px;
}
.am-req { color: #C8392B; }
.am-hint { font-size: 10px; color: var(--text-faint, #999); font-weight: 400; margin-left: 4px; }
.am-input, .am-textarea {
  padding: 10px 14px;
  border: 1px solid var(--border, #E0DED8);
  border-radius: 8px;
  background: var(--bg, #FAFAF8);
  color: var(--text, #1A1A1A);
  font-size: 13px;
  outline: none;
  width: 100%;
  box-sizing: border-box;
  transition: border-color 0.15s;
}
.am-input:focus, .am-textarea:focus { border-color: var(--text, #1A1A1A); }
.am-textarea { resize: vertical; min-height: 80px; font-family: inherit; line-height: 1.6; }

/* 标签选择 */
.am-tag-group { display: flex; flex-wrap: wrap; gap: 6px; }
.am-tag-wrap { max-height: 100px; overflow-y: auto; }
.am-tag {
  padding: 5px 14px;
  border: 1px solid var(--border, #E0DED8);
  border-radius: 20px;
  background: var(--bg, #FAFAF8);
  color: var(--text-muted, #666);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}
.am-tag:hover { border-color: #C8392B; color: #C8392B; }
.am-tag.active { background: #C8392B; border-color: #C8392B; color: #fff; }
.am-tag-urgent.active { background: #C8392B; border-color: #C8392B; }
.am-tag-sm { padding: 4px 10px; font-size: 11px; }
.am-empty-hint { font-size: 12px; color: var(--text-faint, #999); }

/* 表单按钮 */
.am-form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--border-light, rgba(0,0,0,0.06));
}
.am-btn {
  padding: 10px 24px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  border: none;
  transition: opacity 0.15s;
  letter-spacing: 0.3px;
}
.am-btn-primary { background: var(--text, #1A1A1A); color: var(--bg, #FAFAF8); }
.am-btn-primary:hover { opacity: 0.85; }
.am-btn-primary:disabled { opacity: 0.4; cursor: not-allowed; }
.am-btn-ghost { background: transparent; color: var(--text-muted, #666); border: 1px solid var(--border, #E0DED8); }
.am-btn-ghost:hover { border-color: var(--text, #1A1A1A); color: var(--text, #1A1A1A); }

/* 表单展开动效 */
.am-form-enter-active { transition: all 0.32s cubic-bezier(0.22,1,0.36,1); }
.am-form-leave-active { transition: all 0.22s ease; }
.am-form-enter-from, .am-form-leave-to { opacity: 0; transform: translateY(-12px); }

/* 公告列表 */
.am-list {
  display: flex;
  flex-direction: column;
  gap: 0;
  border: 1px solid var(--border, #E0DED8);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 2px 12px rgba(0,0,0,0.04);
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.12s both;
}
.am-toolbar { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:0 0 14px; }
.am-toolbar-label { font-size:12px; color:var(--text-muted,#666); font-weight:600; margin-right:4px; }
.am-filter { min-height:36px; padding:7px 13px; border:1px solid var(--border,#E0DED8); border-radius:18px; background:var(--bg,#FAFAF8); color:var(--text-muted,#666); cursor:pointer; font-size:12px; }
.am-filter:hover, .am-filter.active { border-color:#1A1A1A; color:#1A1A1A; background:var(--bg-sub,#F5F4F0); }
.am-audit-hint { margin-left:auto; font-size:11px; color:var(--text-faint,#999); }
.am-item {
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--border-light, rgba(0,0,0,0.06));
  transition: background 0.12s;
  animation: itemFadeUp 0.36s cubic-bezier(0.22,1,0.36,1) both;
}
.am-item:last-child { border-bottom: none; }
.am-item:hover { background: var(--bg-subtle, #F5F4F0); }
.am-item-urgent { background: rgba(200,57,43,0.02); }
.am-item-urgent:hover { background: rgba(200,57,43,0.05); }
.am-item-bar { width: 4px; flex-shrink: 0; }
.am-item-body { flex: 1; padding: 16px 20px; min-width: 0; }
.am-item-top { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; flex-wrap: wrap; }
.am-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 4px;
  letter-spacing: 0.3px;
  flex-shrink: 0;
}
.am-badge-urgent { background: rgba(200,57,43,0.12); color: #C8392B; }
.am-badge-normal { background: var(--bg-sub, #F5F4F0); color: var(--text-muted, #666); }
.am-item-title {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  color: var(--text, #1A1A1A);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.am-title-button { border:0; background:transparent; text-align:left; cursor:pointer; padding:0; }
.am-title-button:hover { color:#C8392B; }
.am-status { display:inline-flex; align-items:center; border-radius:4px; padding:3px 8px; font-size:10px; font-weight:700; color:#25634b; background:#e8f4ed; white-space:nowrap; }
.am-status.is-withdrawn { color:#8a3c34; background:#f8e9e7; }
.am-status.is-scheduled { color:#785b16; background:#fbf2d7; }
.am-status.is-expired { color:#666; background:#ececea; }
.am-item-date {
  font-size: 12px;
  color: var(--text-faint, #999);
  flex-shrink: 0;
}
.am-del-btn {
  padding: 4px 12px;
  background: transparent;
  border: 1px solid rgba(200,57,43,0.3);
  border-radius: 6px;
  color: #C8392B;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s;
  flex-shrink: 0;
}
.am-del-btn:hover { background: rgba(200,57,43,0.08); }
.am-del-btn:focus-visible, .am-filter:focus-visible, .am-title-button:focus-visible, .am-close:focus-visible { outline:3px solid rgba(37,99,235,.35); outline-offset:2px; }
.am-item-content {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--text-sub, #444);
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.am-item-meta {
  font-size: 11px;
  color: var(--text-faint, #999);
}

/* 空状态 */
.am-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 60px 20px;
  color: var(--text-faint, #999);
  font-size: 14px;
}
.am-empty-icon { font-size: 36px; opacity: 0.3; }
.am-modal-backdrop { position:fixed; inset:0; z-index:20; display:flex; align-items:center; justify-content:center; padding:20px; background:rgba(15,23,42,.38); backdrop-filter:blur(4px); }
.am-modal { width:min(640px,100%); max-height:min(80vh,720px); overflow:auto; background:var(--bg,#FAFAF8); border:1px solid var(--border,#E0DED8); border-radius:12px; padding:24px; box-shadow:0 20px 60px rgba(0,0,0,.2); }
.am-modal-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.am-modal h2 { margin:6px 0 0; font-size:22px; color:var(--text,#1A1A1A); }
.am-close { width:40px; height:40px; border:1px solid var(--border,#E0DED8); border-radius:8px; background:transparent; font-size:24px; line-height:1; cursor:pointer; color:var(--text-muted,#666); }
.am-modal-meta { display:flex; flex-wrap:wrap; gap:10px 16px; margin:18px 0; color:var(--text-faint,#999); font-size:12px; }
.am-modal-content { white-space:pre-wrap; color:var(--text-sub,#444); line-height:1.75; font-size:14px; margin:20px 0; }
.am-modal-actions { display:flex; justify-content:flex-end; gap:10px; padding-top:16px; border-top:1px solid var(--border-light,rgba(0,0,0,.06)); }
.am-btn-danger { background:#C8392B; color:#fff; }

/* 响应式 */
@media (max-width: 768px) {
  .am-page { padding: 24px; }
  .am-head { flex-direction: column; align-items: flex-start; gap: 16px; }
  .am-form-row { grid-template-columns: 1fr; }
  .am-item-top { flex-wrap: wrap; }
  .am-item-title { order: -1; width: 100%; flex: none; }
}

@media (max-width: 480px) {
  .am-page { padding: 16px; }
  .am-title { font-size: 22px; }
  .am-form { padding: 16px; }
  .am-form-actions { flex-direction: column; }
  .am-btn { width: 100%; text-align: center; }
  .am-toolbar { align-items:stretch; }
  .am-filter { flex:1 1 calc(33% - 8px); }
  .am-audit-hint { width:100%; margin-left:0; }
  .am-modal { padding:18px; }
}

@media (prefers-reduced-motion: reduce) {
  .am-page, .am-head, .am-list, .am-item { animation:none; }
  .am-form-enter-active, .am-form-leave-active { transition:opacity .15s ease; transform:none; }
}
</style>
