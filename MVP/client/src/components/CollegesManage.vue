<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const list = ref([])
const loading = ref(false)
const showDialog = ref(false)
const form = ref({ name: '', short_name: '' })
const editId = ref(null)
const saving = ref(false)
const deleting = ref(null)

async function fetchData() {
  loading.value = true
  try {
    const { data } = await axios.get(`${API}/colleges`, { headers: { Authorization: `Bearer ${token()}` } })
    list.value = data.data || []
  } catch {
    ElMessage.error('加载数据失败')
  } finally {
    loading.value = false
  }
}

function openAdd() {
  editId.value = null
  form.value = { name: '', short_name: '' }
  showDialog.value = true
}

function startEdit(col) {
  editId.value = col.id
  form.value = { name: col.name, short_name: col.short_name || '' }
  showDialog.value = true
}

async function save() {
  if (!form.value.name?.trim()) {
    ElMessage.warning('请填写学院全名')
    return
  }
  saving.value = true
  try {
    if (editId.value) {
      await axios.put(`${API}/colleges/${editId.value}`, form.value, { headers: { Authorization: `Bearer ${token()}` } })
      ElMessage.success('修改成功')
    } else {
      await axios.post(`${API}/colleges`, form.value, { headers: { Authorization: `Bearer ${token()}` } })
      ElMessage.success('添加成功')
    }
    showDialog.value = false
    await fetchData()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

async function remove(id) {
  const col = list.value.find(c => c.id === id)
  if (!confirm(`确定删除「${col?.name}」？删除后不可恢复！`)) return
  deleting.value = id
  try {
    await axios.delete(`${API}/colleges/${id}`, { headers: { Authorization: `Bearer ${token()}` } })
    ElMessage.success('已删除')
    await fetchData()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '删除失败')
  } finally {
    deleting.value = null
  }
}

onMounted(fetchData)
</script>

<template>
  <div class="cm-page">
    <!-- 头部 -->
    <div class="cm-head">
      <div class="cm-eyebrow">SCHOOL ADMIN · COLLEGES</div>
      <h1 class="cm-title">学院管理</h1>
      <div class="cm-semester">共 <strong>{{ list.length }}</strong> 个学院</div>
    </div>

    <!-- 操作栏 -->
    <div class="cm-toolbar">
      <button class="cm-add-btn" @click="openAdd">
        <svg class="cm-icon-plus" viewBox="0 0 16 16" fill="none">
          <path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>
        新增学院
      </button>
    </div>

    <!-- 加载状态 -->
    <div v-if="loading" class="cm-loading">
      <div class="cm-spinner"></div>
      <span>加载中…</span>
    </div>

    <!-- 空状态 -->
    <div v-else-if="!list.length" class="cm-empty">
      <div class="cm-empty-icon">◎</div>
      <div>暂无学院数据，请点击「新增学院」开始添加</div>
    </div>

    <!-- 学院卡片网格 -->
    <div v-else class="cm-grid">
      <div
        v-for="(col, i) in list"
        :key="col.id"
        class="cm-card"
        :style="{ animationDelay: (0.05 + i * 0.07) + 's' }"
      >
        <div class="cm-card-head">
          <div class="cm-college-name">{{ col.name }}</div>
          <div class="cm-badge" v-if="col.short_name">{{ col.short_name }}</div>
        </div>

        <div class="cm-card-meta">
          <span class="cm-meta-label">编号</span>
          <span class="cm-meta-val">#{{ col.id }}</span>
        </div>

        <div class="cm-divider"></div>

        <div class="cm-card-actions">
          <button class="cm-btn cm-btn-edit" @click="startEdit(col)">
            <svg viewBox="0 0 16 16" fill="none" class="cm-icon-sm">
              <path d="M11.5 2.5a1.5 1.5 0 012.12 2.12L5 13.25l-2.5.5.5-2.5 8.63-8.63z" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            编辑
          </button>
          <button
            class="cm-btn cm-btn-del"
            :disabled="deleting === col.id"
            @click="remove(col.id)"
          >
            <div v-if="deleting === col.id" class="cm-spinner-sm"></div>
            <svg v-else viewBox="0 0 16 16" fill="none" class="cm-icon-sm">
              <path d="M3 4h10M5.5 4V3a1 1 0 011-1h3a1 1 0 011 1v1M6 6v5M10 6v5M4 4l1 9a1 1 0 001 1h4a1 1 0 001-1l1-9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            {{ deleting === col.id ? '删除中…' : '删除' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 新增/编辑弹窗 -->
    <Teleport to="body">
      <div v-if="showDialog" class="cm-overlay" @click.self="showDialog = false">
        <div class="cm-modal">
          <div class="cm-modal-head">
            <div class="cm-modal-title">{{ editId ? '编辑学院' : '新增学院' }}</div>
            <button class="cm-modal-close" @click="showDialog = false">×</button>
          </div>
          <div class="cm-modal-body">
            <div class="cm-field">
              <label class="cm-label">学院全名 <span class="cm-required">*</span></label>
              <input v-model="form.name" class="cm-input" placeholder="如：信息工程学院" maxlength="50" />
            </div>
            <div class="cm-field">
              <label class="cm-label">学院简称</label>
              <input v-model="form.short_name" class="cm-input" placeholder="如：信工院" maxlength="20" />
            </div>
          </div>
          <div class="cm-modal-footer">
            <button class="cm-btn-cancel" @click="showDialog = false">取消</button>
            <button class="cm-btn-save" :disabled="saving || !form.name?.trim()" @click="save">
              {{ saving ? '保存中…' : '保存' }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
}

.cm-page { padding: 32px; max-width: 960px; }

/* 头部 — 与 SchoolAudit 对齐 */
.cm-head {
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
  margin-bottom: 36px;
}
.cm-eyebrow { font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase; color: var(--text-3); margin-bottom: 8px; }
.cm-title { font-size: 28px; font-weight: 700; color: var(--text-1); margin: 0 0 12px; }
.cm-semester { font-size: 13px; color: var(--text-3); }
.cm-semester strong { color: var(--text-1); }

/* 操作栏 */
.cm-toolbar {
  margin-bottom: 20px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.05s both;
}
.cm-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 18px;
  background: #C8392B;
  color: #fff;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
}
.cm-add-btn:hover { opacity: 0.85; }
.cm-icon-plus { width: 14px; height: 14px; flex-shrink: 0; }

/* 加载/空状态 */
.cm-loading { color: var(--text-3); padding: 40px 0; text-align: center; font-size: 14px; }
.cm-empty { text-align: center; padding: 60px 0; color: var(--text-3); }
.cm-empty-icon { font-size: 32px; margin-bottom: 12px; }
.cm-spinner {
  width: 24px; height: 24px;
  border: 2.5px solid var(--border);
  border-top-color: #C8392B;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  margin: 0 auto 8px;
}
.cm-spinner-sm {
  width: 12px; height: 12px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
  display: inline-block;
  vertical-align: middle;
}

/* 卡片网格 — 与 SchoolAudit 一致 */
.cm-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 20px;
  animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both;
}
.cm-card {
  background: var(--card-bg);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 22px 24px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
  transition: box-shadow 0.15s ease, border-color 0.15s ease;
}
.cm-card:hover {
  box-shadow: 0 4px 16px rgba(0,0,0,0.08);
  border-color: var(--accent, #C8392B);
}

/* 卡片内部 */
.cm-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}
.cm-college-name {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-1);
}
.cm-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
  background: #FEF3C7;
  color: #92400E;
  font-weight: 500;
}
.cm-card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-3);
  margin-bottom: 14px;
}
.cm-meta-val { font-weight: 600; color: var(--text-2); }
.cm-divider { height: 1px; background: var(--border); margin-bottom: 14px; }

/* 卡片按钮 */
.cm-card-actions { display: flex; gap: 8px; }
.cm-btn {
  font-size: 12px;
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: transparent;
  cursor: pointer;
  transition: all 0.15s;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-2);
}
.cm-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.cm-icon-sm { width: 13px; height: 13px; flex-shrink: 0; }
.cm-btn-edit:hover:not(:disabled) { background: var(--accent, #C8392B); border-color: var(--accent, #C8392B); color: #fff; }
.cm-btn-del { border-color: #ef444466; color: #ef4444; }
.cm-btn-del:hover:not(:disabled) { background: #ef4444; border-color: #ef4444; color: #fff; }

/* 弹窗 */
.cm-overlay {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.45);
  backdrop-filter: blur(4px);
  display: flex; align-items: center; justify-content: center;
  z-index: 9999; padding: 20px;
}
.cm-modal {
  background: var(--bg, #FAFAF8);
  border: 1px solid var(--border, #E0DED8);
  border-radius: 12px;
  width: 100%; max-width: 440px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.25);
  animation: pageFadeUp 0.25s cubic-bezier(0.22,1,0.36,1);
}
.cm-modal-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 18px 22px; border-bottom: 1px solid var(--border, #E0DED8);
}
.cm-modal-title { font-size: 16px; font-weight: 700; color: var(--text, #1A1A1A); }
.cm-modal-close {
  width: 28px; height: 28px; border-radius: 6px;
  border: none; background: var(--border, #E0DED8); color: var(--text-2, #6B7280);
  font-size: 18px; line-height: 1; cursor: pointer; transition: background 0.15s;
}
.cm-modal-close:hover { background: #C8392B; color: #fff; }
.cm-modal-body { padding: 22px; display: flex; flex-direction: column; gap: 18px; }
.cm-field { display: flex; flex-direction: column; gap: 8px; }
.cm-label { font-size: 13px; font-weight: 600; color: var(--text-2, #6B7280); }
.cm-required { color: #C8392B; }
.cm-input {
  padding: 10px 14px; border: 1px solid var(--border, #E0DED8); border-radius: 8px;
  background: var(--bg, #FAFAF8); color: var(--text, #1A1A1A); font-size: 14px;
  outline: none; transition: border-color 0.15s;
}
.cm-input:focus { border-color: #C8392B; }
.cm-input::placeholder { color: var(--text-3, #9CA3AF); }
.cm-modal-footer {
  display: flex; align-items: center; justify-content: flex-end; gap: 10px;
  padding: 14px 22px; border-top: 1px solid var(--border, #E0DED8);
}
.cm-btn-cancel {
  padding: 8px 18px; border: 1px solid var(--border, #E0DED8); border-radius: 8px;
  background: transparent; color: var(--text-2, #6B7280); font-size: 14px; cursor: pointer;
  transition: background 0.15s;
}
.cm-btn-cancel:hover { background: var(--border, #E0DED8); }
.cm-btn-save {
  padding: 8px 22px; background: #C8392B; color: #fff; border: none;
  border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer;
  transition: opacity 0.15s;
}
.cm-btn-save:hover:not(:disabled) { opacity: 0.85; }
.cm-btn-save:disabled { opacity: 0.4; cursor: not-allowed; }
</style>
