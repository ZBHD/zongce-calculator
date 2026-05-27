<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const router = useRouter()
const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const auth = () => ({ headers: { Authorization: `Bearer ${token()}` } })

const categories = ref([])
const metrics = ref([])

async function fetchData() {
  try {
    const { data } = await axios.get(`${API}/metrics`, auth())
    categories.value = data.data?.categories || []
    metrics.value = data.data?.metrics || []
  } catch (e) { console.error(e) }
}

onMounted(fetchData)

function getChildCats(parentId) {
  return categories.value.filter(c => c.parent_id === parentId)
}

function getMetrics(catId) {
  return metrics.value.filter(m => m.category_id === catId)
}

const scoreTypeMap = { fixed: '固定分', tiered: '阶梯分', formula: '公式' }

function goBack() { router.push('/home') }
</script>

<template>
  <div class="page-root">
    <header class="page-head">
      <button class="back-btn" @click="goBack">← 返回</button>
      <h1 class="page-title">指标管理</h1>
    </header>

    <div v-for="topCat in categories.filter(c => c.level === 1)" :key="topCat.id" class="category-block">
      <h2 class="cat-title">{{ topCat.name }}</h2>
      <div v-for="childCat in getChildCats(topCat.id)" :key="childCat.id" class="sub-cat">
        <h3 class="sub-cat-title">{{ childCat.name }}</h3>
        <table class="mini-table">
          <thead><tr><th>指标名</th><th>计分类型</th><th>满分</th><th>需附件</th></tr></thead>
          <tbody>
            <tr v-for="m in getMetrics(childCat.id)" :key="m.id">
              <td>{{ m.name }}</td>
              <td>{{ scoreTypeMap[m.score_type] || m.score_type }}</td>
              <td>{{ m.max_score ?? '-' }}</td>
              <td>{{ m.requires_proof ? '是' : '否' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page-root { max-width: 800px; margin: 0 auto; padding: 24px; }
.page-head { display: flex; align-items: center; gap: 16px; margin-bottom: 24px; animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.back-btn { background: none; border: none; font-size: 14px; color: var(--text-muted); cursor: pointer; }
.page-title { font-size: 20px; font-weight: 700; }
.category-block { margin-bottom: 32px; animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.cat-title { font-size: 18px; font-weight: 700; margin-bottom: 16px; padding-bottom: 8px; border-bottom: 2px solid #C8392B; }
.sub-cat { margin-bottom: 20px; }
.sub-cat-title { font-size: 14px; font-weight: 600; color: var(--text-muted); margin-bottom: 8px; }
.mini-table { width: 100%; border-collapse: collapse; background: var(--bg-card); border-radius: 6px; overflow: hidden; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
.mini-table th { padding: 10px 16px; text-align: left; font-size: 12px; color: var(--text-muted); background: var(--bg); border-bottom: 1px solid var(--border); }
.mini-table td { padding: 10px 16px; font-size: 14px; border-bottom: 1px solid var(--border); }
.mini-table tr:last-child td { border-bottom: none; }
@keyframes pageFadeUp { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
</style>
