<script setup>
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const auth = () => ({ headers: { Authorization: `Bearer ${token()}` } })

const categories = ref([])
const metrics = ref([])
const semesters = ref([])
const activeSemester = ref(null)
const formState = reactive({}) // { metricId: { checked, score, remark, files } }
const submitting = ref(false)

onMounted(async () => {
  try {
    const [metricsRes, semRes] = await Promise.all([
      axios.get(`${API}/metrics`, auth()),
      axios.get(`${API}/semesters`, auth()),
    ])
    categories.value = metricsRes.data.data?.categories || []
    metrics.value = metricsRes.data.data?.metrics || []
    semesters.value = (semRes.data.data || []).filter(s => s.is_active)
    activeSemester.value = semesters.value[0]?.id || null

    // 初始化 formState
    for (const m of metrics.value) {
      formState[m.id] = { checked: false, score: '', remark: '', files: [] }
    }
  } catch (e) {
    console.error(e)
  }
})

// 获取一级分类下的二级分类
function getChildCats(parentId) {
  return categories.value.filter(c => c.parent_id === parentId)
}

// 获取二级分类下的指标
function getMetrics(catId) {
  return metrics.value.filter(m => m.category_id === catId)
}

// 上传附件
async function handleFileUpload(metricId, e) {
  const file = e.target.files[0]
  if (!file) return
  const fd = new FormData()
  fd.append('file', file)
  try {
    const { data } = await axios.post(`${API}/upload`, fd, {
      headers: { ...auth().headers, 'Content-Type': 'multipart/form-data' },
    })
    formState[metricId].files.push(data.data.url)
    ElMessage.success('上传成功')
  } catch (e) {
    ElMessage.error('上传失败')
  }
  e.target.value = ''
}

// 提交
async function handleSubmit() {
  if (!activeSemester.value) {
    ElMessage.warning('没有激活的学期')
    return
  }

  const toSubmit = Object.entries(formState)
    .filter(([_, v]) => v.checked && v.score !== '')
    .map(([metricId, v]) => ({
      semester_id: activeSemester.value,
      metric_id: Number(metricId),
      score_claimed: Number(v.score),
      remark: v.remark,
      attachment_urls: v.files.length ? v.files : null,
    }))

  if (!toSubmit.length) {
    ElMessage.warning('请至少勾选一项并填写分值')
    return
  }

  submitting.value = true
  try {
    for (const item of toSubmit) {
      await axios.post(`${API}/applications`, item, auth())
    }
    ElMessage.success(`成功提交 ${toSubmit.length} 条申报`)
    router.push('/my-apps')
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '提交失败')
  } finally {
    submitting.value = false
  }
}

function goBack() { router.push('/home') }
</script>

<template>
  <div class="page-root">
    <header class="page-head">
      <button class="back-btn" @click="goBack">← 返回</button>
      <h1 class="page-title">综测填报</h1>
    </header>

    <div v-if="!activeSemester" class="empty-state">
      <p>当前没有激活的学期，请联系班委创建并激活学期。</p>
    </div>

    <template v-else>
      <div v-for="topCat in categories.filter(c => c.level === 1)" :key="topCat.id" class="category-block">
        <h2 class="cat-title">{{ topCat.name }}</h2>

        <div v-for="childCat in getChildCats(topCat.id)" :key="childCat.id" class="sub-cat">
          <h3 class="sub-cat-title">{{ childCat.name }}</h3>

          <div v-for="m in getMetrics(childCat.id)" :key="m.id" class="metric-card">
            <div class="metric-header">
              <label class="metric-check">
                <input type="checkbox" v-model="formState[m.id].checked" />
                <span class="metric-name">{{ m.name }}</span>
              </label>
              <span class="metric-max" v-if="m.max_score">满分 {{ m.max_score }}</span>
            </div>

            <div v-if="formState[m.id].checked" class="metric-body">
              <div class="metric-row">
                <label class="field-label">自评分</label>
                <input v-model="formState[m.id].score" type="number" :max="m.max_score" :min="0" class="score-input" placeholder="请输入分值" />
              </div>
              <div class="metric-row">
                <label class="field-label">备注</label>
                <input v-model="formState[m.id].remark" class="remark-input" placeholder="可选" />
              </div>
              <div class="metric-row" v-if="m.requires_proof">
                <label class="field-label">附件</label>
                <label class="upload-btn">
                  📎 上传附件
                  <input type="file" accept=".jpg,.jpeg,.png,.pdf,.doc,.docx" style="display:none" @change="handleFileUpload(m.id, $event)" />
                </label>
                <div class="file-list" v-if="formState[m.id].files.length">
                  <span v-for="(f, i) in formState[m.id].files" :key="i" class="file-tag">已上传 {{ i + 1 }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="submit-bar">
        <button class="submit-btn" :disabled="submitting" @click="handleSubmit">
          {{ submitting ? '提交中...' : '提交申报' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page-root { max-width: 800px; margin: 0 auto; padding: 24px; padding-bottom: 80px; }
.page-head { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.back-btn { background: none; border: none; font-size: 14px; color: var(--text-muted); cursor: pointer; }
.back-btn:hover { color: #C8392B; }
.page-title { font-size: 20px; font-weight: 700; }
.empty-state { text-align: center; padding: 60px; color: var(--text-muted); }

.category-block { margin-bottom: 32px; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.cat-title { font-size: 18px; font-weight: 700; margin-bottom: 16px; padding-bottom: 8px; border-bottom: 2px solid #C8392B; }
.sub-cat { margin-bottom: 20px; }
.sub-cat-title { font-size: 14px; font-weight: 600; color: var(--text-muted); margin-bottom: 12px; }

.metric-card { background: var(--bg-card); border-radius: 6px; padding: 16px; margin-bottom: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); transition: box-shadow 0.15s; }
.metric-card:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
.metric-header { display: flex; justify-content: space-between; align-items: center; }
.metric-check { display: flex; align-items: center; gap: 10px; cursor: pointer; }
.metric-check input[type="checkbox"] { width: 18px; height: 18px; accent-color: #C8392B; }
.metric-name { font-size: 14px; font-weight: 500; }
.metric-max { font-size: 12px; color: var(--text-faint); }

.metric-body { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border); }
.metric-row { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.field-label { font-size: 12px; color: var(--text-muted); min-width: 40px; }
.score-input { width: 100px; padding: 6px 10px; border: 1px solid var(--border); border-radius: 4px; font-size: 14px; background: var(--bg); color: var(--text); }
.remark-input { flex: 1; padding: 6px 10px; border: 1px solid var(--border); border-radius: 4px; font-size: 14px; background: var(--bg); color: var(--text); }
.upload-btn { padding: 6px 14px; border: 1px dashed var(--border); border-radius: 4px; font-size: 13px; cursor: pointer; color: var(--text-muted); }
.upload-btn:hover { border-color: #C8392B; color: #C8392B; }
.file-list { display: flex; gap: 6px; }
.file-tag { font-size: 11px; color: #4CAF50; background: #E8F5E9; padding: 2px 8px; border-radius: 10px; }

.submit-bar { position: fixed; bottom: 0; left: 0; right: 0; padding: 16px 24px; background: var(--bg-card); border-top: 1px solid var(--border); display: flex; justify-content: center; z-index: 10; }
.submit-btn { padding: 14px 64px; background: #C8392B; color: #fff; border: none; font-size: 16px; letter-spacing: 4px; cursor: pointer; transition: background 0.2s; }
.submit-btn:hover:not(:disabled) { background: #a82e24; }
.submit-btn:disabled { opacity: 0.5; cursor: not-allowed; }

@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
</style>
