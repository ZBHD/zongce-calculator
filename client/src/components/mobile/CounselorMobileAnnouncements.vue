<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')

const list = ref([])
const showForm = ref(false)
const saving = ref(false)
const form = ref({ title: '', content: '', priority: 'normal', expires_at: '' })

async function fetchData() {
  const { data } = await axios.get(`${API}/announcements/all`, {
    headers: { Authorization: `Bearer ${token()}` },
  })
  list.value = data.data || []
}

async function save() {
  if (!form.value.title || !form.value.content) return
  saving.value = true
  try {
    await axios.post(`${API}/announcements`, form.value, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    showForm.value = false
    form.value = { title: '', content: '', priority: 'normal', expires_at: '' }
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

onMounted(fetchData)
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

    <!-- 发布表单 -->
    <div class="cma-form" v-if="showForm">
      <input class="cma-input" v-model="form.title" placeholder="标题（必填）" />
      <textarea class="cma-textarea" v-model="form.content" placeholder="内容（必填）" rows="4" />
      <div class="cma-form-row">
        <select class="cma-select" v-model="form.priority">
          <option value="normal">普通</option>
          <option value="urgent">紧急</option>
        </select>
        <input class="cma-input cma-date-input" v-model="form.expires_at" type="datetime-local" />
      </div>
      <div class="cma-form-btns">
        <button class="cma-btn cma-btn-save" :disabled="saving" @click="save">
          {{ saving ? '发布中…' : '发布公告' }}
        </button>
        <button class="cma-btn cma-btn-cancel" @click="showForm = false">取消</button>
      </div>
    </div>

    <!-- 公告列表 -->
    <div class="cma-list" v-if="list.length">
      <div v-for="ann in list" :key="ann.id" class="cma-item">
        <div class="cma-item-top">
          <span class="cma-badge" :class="ann.priority === 'urgent' ? 'badge-urgent' : 'badge-normal'">
            {{ ann.priority === 'urgent' ? '紧急' : '普通' }}
          </span>
          <span class="cma-ann-title">{{ ann.title }}</span>
        </div>
        <div class="cma-item-meta">
          <span class="cma-date">{{ ann.created_at ? new Date(ann.created_at).toLocaleDateString() : '' }}</span>
          <button class="cma-del-btn" @click="remove(ann.id)">删除</button>
        </div>
      </div>
    </div>
    <div class="cma-empty" v-else>暂无公告</div>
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
.cma-date-input {
  flex: 1;
}
.cma-select {
  flex: 0 0 80px;
  width: auto;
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
  color: var(--text-3, #999);
}
.cma-ann-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-1, #111);
  line-height: 1.4;
}
.cma-item-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.cma-date {
  font-size: 12px;
  color: var(--text-3, #999);
}
.cma-del-btn {
  padding: 4px 12px;
  background: rgba(200, 57, 43, 0.08);
  border: none;
  border-radius: 6px;
  cursor: pointer;
  color: #C8392B;
  font-size: 13px;
}
.cma-empty {
  text-align: center;
  padding: 40px 0;
  color: var(--text-faint, #bbb);
  font-size: 14px;
}
</style>
