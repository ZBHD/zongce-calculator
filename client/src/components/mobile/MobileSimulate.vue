<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'
import { readStoredUser } from '../../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()

const realScore = ref(null)
const loading = ref(false)
const THRESHOLD = 82.5

const simOptions = [
  { key: 'national1', label: '国家级一等奖（个人竞赛）', score: 10, cat: 'academic' },
  { key: 'national2', label: '国家级二等奖（个人竞赛）', score: 9, cat: 'academic' },
  { key: 'national3', label: '国家级三等奖（个人竞赛）', score: 8, cat: 'academic' },
  { key: 'national_join', label: '国家级参加（个人竞赛）', score: 4, cat: 'academic' },
  { key: 'provincial1', label: '省级一等奖（个人竞赛）', score: 8, cat: 'academic' },
  { key: 'provincial2', label: '省级二等奖（个人竞赛）', score: 7, cat: 'academic' },
  { key: 'provincial_join', label: '省级参加（个人竞赛）', score: 3, cat: 'academic' },
  { key: 'cet6', label: '英语六级', score: 6, cat: 'academic' },
  { key: 'cet4', label: '英语四级', score: 4, cat: 'academic' },
  { key: 'putonghua1a', label: '普通话一级甲等', score: 3.5, cat: 'academic' },
  { key: 'putonghua1b', label: '普通话一级乙等', score: 3, cat: 'academic' },
  { key: 'putonghua2a', label: '普通话二级甲等', score: 2.5, cat: 'academic' },
  { key: 'computer4', label: '计算机四级', score: 6, cat: 'academic' },
  { key: 'computer3', label: '计算机三级', score: 4, cat: 'academic' },
  { key: 'computer2', label: '计算机二级', score: 3, cat: 'academic' },
  { key: 'computer1', label: '计算机一级', score: 1, cat: 'academic' },
  { key: 'vocCert', label: '职业资格证书', score: 3, cat: 'academic' },
  { key: 'paper_A1', label: '论文 A 类（第一作者）', score: 10, cat: 'academic' },
  { key: 'paper_B1', label: '论文 B 类（第一作者）', score: 8, cat: 'academic' },
  { key: 'paper_C1', label: '论文 C 类（第一作者）', score: 6, cat: 'academic' },
  { key: 'volunteer3', label: '志愿服务 3 次', score: 1.5, cat: 'moral' },
  { key: 'honor_school', label: '校级荣誉称号', score: 3, cat: 'moral' },
  { key: 'honor_provincial', label: '省级荣誉称号', score: 5, cat: 'moral' },
  { key: 'cadre_monitor', label: '班长/团支书', score: 3, cat: 'moral' },
  { key: 'cadre_other', label: '其他班委', score: 1, cat: 'moral' },
  { key: 'club_join', label: '加入社团', score: 2, cat: 'physical' },
  { key: 'sports1', label: '体育竞赛校级一等奖', score: 5, cat: 'physical' },
  { key: 'arts1', label: '文艺竞赛校级一等奖', score: 5, cat: 'physical' },
  { key: 'labor', label: '集体劳动', score: 0.5, cat: 'physical' },
]

const simChecked = ref(new Set())

function toggle(key) {
  const s = new Set(simChecked.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  simChecked.value = s
}

onMounted(fetchReal)

async function fetchReal() {
  if (!user.id) return
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token()}` },
    }).catch(() => ({ data: { data: { id: 1 } } }))
    const semId = semRes.data?.data?.id || 1
    const { data } = await axios.get(`${API}/calculate/from-db/${user.id}/${semId}`, {
      headers: { Authorization: `Bearer ${token()}` },
    })
    realScore.value = data.data
  } catch {
    realScore.value = { academic: 0, moral: 0, physical: 0, total: 0 }
  } finally {
    loading.value = false
  }
}

const simDelta = computed(() => {
  let ea = 0, em = 0, ep = 0
  for (const key of simChecked.value) {
    const o = simOptions.find(x => x.key === key)
    if (!o) continue
    if (o.cat === 'academic') ea += o.score
    else if (o.cat === 'moral') em += o.score
    else ep += o.score
  }
  return { academic: ea, moral: em, physical: ep }
})

const simTotal = computed(() => {
  if (!realScore.value) return null
  const a = Math.min((realScore.value.academic || 0) + simDelta.value.academic, 60)
  const m = Math.min((realScore.value.moral    || 0) + simDelta.value.moral,    25)
  const p = Math.min((realScore.value.physical || 0) + simDelta.value.physical, 15)
  return parseFloat((a + m + p).toFixed(2))
})

const gap = computed(() =>
  simTotal.value !== null ? parseFloat((THRESHOLD - simTotal.value).toFixed(2)) : null
)

const displayTotal = computed(() =>
  simTotal.value !== null ? simTotal.value : (realScore.value?.total ?? null)
)

const catFilter = ref('全部')
const cats = ['全部', '学习', '道德', '体美劳']
const catKeyMap = { '学习': 'academic', '道德': 'moral', '体美劳': 'physical' }
const filtered = computed(() =>
  catFilter.value === '全部'
    ? simOptions
    : simOptions.filter(o => o.cat === catKeyMap[catFilter.value])
)
</script>

<template>
  <div class="ms-wrap">
    <!-- 顶部固定区 -->
    <div class="ms-fixed">
      <div class="ms-header">
        <div class="ms-title">成绩模拟</div>
        <div class="ms-score-pill" :class="{ loading: loading }">
          <span class="ms-score-num">{{ loading ? '…' : (displayTotal !== null ? displayTotal.toFixed(1) : '--') }}</span>
          <span class="ms-score-unit">分</span>
        </div>
      </div>

      <!-- 达标提示 -->
      <div v-if="!loading && gap !== null" class="ms-gap-row">
        <span v-if="gap <= 0" class="ms-gap-ok">已达前40%预估线，超出 {{ Math.abs(gap) }} 分</span>
        <span v-else class="ms-gap-warn">距前40%预估线 ({{ THRESHOLD }}) 还差 <b>{{ gap }}</b> 分</span>
      </div>

      <!-- 分类筛选 -->
      <div class="ms-filter">
        <button
          v-for="c in cats" :key="c"
          class="ms-filter-btn"
          :class="{ active: catFilter === c }"
          @click="catFilter = c"
        >{{ c }}</button>
      </div>
    </div>

    <!-- 当前分数说明 -->
    <div v-if="!loading && realScore" class="ms-real-row">
      <span>已审核：</span>
      <span>学习 {{ realScore.academic }}</span>
      <span>· 道德 {{ realScore.moral }}</span>
      <span>· 体美劳 {{ realScore.physical }}</span>
    </div>

    <!-- 选项列表 -->
    <div class="ms-list">
      <div
        v-for="opt in filtered" :key="opt.key"
        class="ms-item"
        :class="{ checked: simChecked.has(opt.key) }"
        @click="toggle(opt.key)"
      >
        <div class="ms-check">
          <svg v-if="simChecked.has(opt.key)" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M2.5 7l3.5 3.5 5.5-6" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <div class="ms-item-body">
          <div class="ms-item-label">{{ opt.label }}</div>
          <div class="ms-item-cat">{{ { academic: '学习', moral: '道德', physical: '体美劳' }[opt.cat] }}</div>
        </div>
        <div class="ms-item-score">+{{ opt.score }}</div>
      </div>
    </div>

    <div class="ms-note">模拟分数仅供参考，实际综测分数以审核结果为准</div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.ms-wrap {
  padding-bottom: 24px;
  background: var(--m-bg);
  min-height: 100%;
  box-sizing: border-box;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

.ms-fixed {
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--m-bg);
  padding: 20px 20px 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--m-border);
}

.ms-header {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 10px;
}
.ms-title { font-family: 'Lora', serif; font-size: 26px; font-weight: 400; color: var(--text); margin: 0; }
.ms-score-pill {
  background: var(--m-accent);
  border-radius: 20px; padding: 6px 16px;
  display: flex; align-items: baseline; gap: 2px;
  transition: opacity 0.2s;
}
.ms-score-pill.loading { opacity: 0.5; }
.ms-score-num { font-size: 20px; font-weight: 700; color: #fff; letter-spacing: -0.5px; }
.ms-score-unit { font-size: 12px; color: rgba(255,255,255,0.75); }

.ms-gap-row {
  margin-bottom: 10px;
  font-size: 12px;
}
.ms-gap-ok  { color: #2E7D52; }
.ms-gap-warn { color: var(--m-text-muted); }
.ms-gap-warn b { color: var(--m-accent); }

.ms-filter {
  display: flex; gap: 8px; overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: none;
}
.ms-filter::-webkit-scrollbar { display: none; }
.ms-filter-btn {
  font-size: 13px; font-weight: 500;
  padding: 6px 14px; border-radius: 20px;
  border: 1px solid var(--m-border);
  background: var(--m-card); color: var(--m-text-muted);
  cursor: pointer; white-space: nowrap;
  transition: all 0.15s ease;
}
.ms-filter-btn.active {
  background: var(--m-accent); color: #fff; border-color: var(--m-accent);
}

.ms-real-row {
  display: flex; gap: 6px; flex-wrap: wrap;
  padding: 8px 20px;
  font-size: 12px; color: var(--m-text-faint);
}

.ms-list {
  padding: 4px 20px 0;
  display: flex; flex-direction: column; gap: 8px;
}

.ms-item {
  display: flex; align-items: center; gap: 12px;
  background: var(--m-card);
  border-radius: 12px; padding: 14px;
  cursor: pointer;
  transition: transform 0.1s ease, background 0.15s ease;
  border: 1.5px solid transparent;
}
.ms-item:active { transform: scale(0.98); }
.ms-item.checked { border-color: var(--m-accent); background: rgba(200,57,43,0.06); }

.ms-check {
  width: 20px; height: 20px; border-radius: 6px; flex-shrink: 0;
  border: 1.5px solid var(--m-border);
  display: flex; align-items: center; justify-content: center;
  transition: all 0.15s ease;
}
.ms-item.checked .ms-check { background: var(--m-accent); border-color: var(--m-accent); }

.ms-item-body { flex: 1; }
.ms-item-label { font-size: 14px; color: var(--m-text); line-height: 1.3; margin-bottom: 2px; }
.ms-item-cat { font-size: 11px; color: var(--m-text-faint); }

.ms-item-score { font-size: 14px; font-weight: 700; color: var(--m-accent); white-space: nowrap; }

.ms-note {
  margin: 20px 20px 0;
  font-size: 11px; color: var(--m-text-faint);
  line-height: 1.7; text-align: center;
}
</style>
