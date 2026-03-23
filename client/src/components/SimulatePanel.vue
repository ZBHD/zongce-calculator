<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage } from 'element-plus'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const user = JSON.parse(localStorage.getItem('user') || '{}')
const token = localStorage.getItem('token')

const realScore = ref(null)
const loading = ref(false)

const simOptions = [
  // 学习成绩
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
  { key: 'paper_D1', label: '论文 D 类（第一作者）', score: 5, cat: 'academic' },
  { key: 'paper_E1', label: '论文 E 类（第一作者）', score: 4, cat: 'academic' },
  // 思想道德素质
  { key: 'volunteer3', label: '志愿服务 3 次', score: 1.5, cat: 'moral' },
  { key: 'honor_school', label: '校级荣誉称号', score: 3, cat: 'moral' },
  { key: 'honor_provincial', label: '省级荣誉称号', score: 5, cat: 'moral' },
  { key: 'cadre_monitor', label: '班长/团支书', score: 3, cat: 'moral' },
  { key: 'political_nat1', label: '国家级政治竞赛一等奖（个人）', score: 10, cat: 'moral' },
  { key: 'political_prov1', label: '省级政治竞赛一等奖（个人）', score: 8, cat: 'moral' },
  // 体美劳素质
  { key: 'sports_nat1', label: '国家级体育竞赛一等奖（个人）', score: 10, cat: 'physical' },
  { key: 'sports_nat_join', label: '国家级体育竞赛参加（个人）', score: 4, cat: 'physical' },
  { key: 'sports_prov1', label: '省级体育竞赛一等奖（个人）', score: 8, cat: 'physical' },
  { key: 'sports_prov_join', label: '省级体育竞赛参加（个人）', score: 3, cat: 'physical' },
  { key: 'club2', label: '参加社团 2 个', score: 4, cat: 'physical' },
  { key: 'volunteer_phy3', label: '青年志愿服务 3 次', score: 3, cat: 'physical' },
]

const catLabel = { academic: '学习', moral: '思想', physical: '体美劳' }
const catColor = { academic: 'var(--text)', moral: 'var(--green)', physical: 'var(--accent)' }

const simChecked = ref([])
const THRESHOLD = 82.5

onMounted(fetchReal)

async function fetchReal() {
  if (!user.id) return
  loading.value = true
  try {
    const semRes = await axios.get(`${API}/semesters/active`, {
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => ({ data: { data: { id: 1 } } }))
    const semId = semRes.data?.data?.id || 1
    const { data } = await axios.get(`${API}/calculate/from-db/${user.id}/${semId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    realScore.value = data.data
  } catch {
    realScore.value = { academic: 0, moral: 0, physical: 0, total: 0, approvedCount: 0 }
  } finally {
    loading.value = false
  }
}

const simTotal = computed(() => {
  if (!realScore.value) return null
  let ea = 0, em = 0, ep = 0
  for (const key of simChecked.value) {
    const o = simOptions.find(x => x.key === key)
    if (!o) continue
    if (o.cat === 'academic') ea += o.score
    else if (o.cat === 'moral') em += o.score
    else ep += o.score
  }
  const a = Math.min((realScore.value.academic || 0) + ea, 60)
  const m = Math.min((realScore.value.moral    || 0) + em, 25)
  const p = Math.min((realScore.value.physical || 0) + ep, 15)
  return parseFloat((a * 0.6 + m * 0.25 + p * 0.15).toFixed(2))
})

const gap = computed(() => simTotal.value !== null ? parseFloat((THRESHOLD - simTotal.value).toFixed(2)) : null)

const barWidth = computed(() => {
  const v = simTotal.value ?? (realScore.value?.total ?? 0)
  return Math.min(100, (v / 100) * 100).toFixed(1)
})
</script>

<template>
  <div class="panel">
    <div class="panel-head">
      <span class="panel-title">综测冲刺模拟</span>
      <span class="panel-sub">勾选假设项，实时预览模拟总分</span>
    </div>
    <div class="divider"></div>

    <div v-if="loading" class="state-center">加载中…</div>

    <div v-else class="sim-layout">
      <!-- 左：得分面板 -->
      <div class="score-panel">
        <div class="score-section">
          <div class="score-label">当前已审核得分</div>
          <div class="score-big">{{ realScore?.total ?? '—' }}</div>
          <div class="score-unit">/ 100 分</div>
          <div class="score-detail" v-if="realScore">
            <div class="score-row">
              <span>学习成绩</span><span>{{ realScore.academic }}</span>
            </div>
            <div class="score-row">
              <span>思想道德</span><span>{{ realScore.moral }}</span>
            </div>
            <div class="score-row">
              <span>体美劳</span><span>{{ realScore.physical }}</span>
            </div>
            <div class="score-row muted">
              <span>已通过项目</span><span>{{ realScore.approvedCount }} 项</span>
            </div>
          </div>
        </div>

        <div class="score-divider"></div>

        <div class="score-section" v-if="simTotal !== null">
          <div class="score-label accent">模拟总分</div>
          <div class="score-big accent">{{ simTotal }}</div>
          <div class="progress-bar">
            <div class="progress-fill" :style="{ width: barWidth + '%' }"></div>
            <div class="threshold-mark" :style="{ left: '82.5%' }" title="前40%分数线"></div>
          </div>
          <div class="threshold-row">
            <span class="muted">前 40% 预估线：{{ THRESHOLD }} 分</span>
          </div>
          <div class="gap-row" v-if="gap !== null">
            <span v-if="gap <= 0" class="gap-ok">已达标，超出 {{ Math.abs(gap) }} 分</span>
            <span v-else class="gap-warn">还差 <b>{{ gap }}</b> 分</span>
          </div>
        </div>
      </div>

      <!-- 右：选项列表 -->
      <div class="options-panel">
        <div class="options-title">如果我还能拿到……</div>
        <div
          v-for="opt in simOptions"
          :key="opt.key"
          class="opt-row"
          :class="{ active: simChecked.includes(opt.key) }"
          @click="simChecked.includes(opt.key) ? simChecked.splice(simChecked.indexOf(opt.key),1) : simChecked.push(opt.key)"
        >
          <div class="opt-check">
            <div class="check-box" :class="{ checked: simChecked.includes(opt.key) }">
              <svg v-if="simChecked.includes(opt.key)" viewBox="0 0 12 12" width="10" height="10">
                <polyline points="1.5,6 4.5,9 10.5,3" stroke="#FAFAF8" stroke-width="1.8" fill="none" stroke-linecap="round"/>
              </svg>
            </div>
          </div>
          <span class="opt-label">{{ opt.label }}</span>
          <span class="opt-score" :style="{ color: catColor[opt.cat] }">+{{ opt.score }}</span>
          <span class="opt-cat">{{ catLabel[opt.cat] }}</span>
        </div>
        <p class="sim-note" v-if="simChecked.length > 0">
          模拟分数仅供参考，各类得分受上限约束，不计入正式结果。
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');

.panel { padding: 40px 48px; }
.panel-head { display: flex; align-items: baseline; gap: 16px; margin-bottom: 20px; }
.panel-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 22px; font-weight: 700; color: var(--text);
}
.panel-sub { font-size: 13px; color: var(--text-faint); }
.divider { height: 1px; background: var(--border); margin-bottom: 36px; }
.state-center { padding: 60px 0; text-align: center; font-size: 14px; color: var(--text-faint); }

.sim-layout { display: flex; gap: 48px; align-items: flex-start; }

/* 得分面板 */
.score-panel { width: 220px; flex-shrink: 0; }
.score-section { padding: 0 0 24px; }
.score-label { font-size: 11px; letter-spacing: 2px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 8px; }
.score-label.accent { color: var(--accent); }
.score-big { font-family: 'Noto Serif SC', serif; font-size: 52px; font-weight: 700; color: var(--text); line-height: 1; }
.score-big.accent { color: var(--accent); }
.score-unit { font-size: 13px; color: var(--text-muted); margin-top: 4px; margin-bottom: 20px; }
.score-detail { display: flex; flex-direction: column; gap: 8px; }
.score-row { display: flex; justify-content: space-between; font-size: 13px; color: var(--text-sub); }
.score-row.muted { color: var(--text-faint); font-size: 12px; }
.score-divider { height: 1px; background: var(--border); margin: 4px 0 24px; }

/* 进度条 */
.progress-bar {
  position: relative;
  height: 4px;
  background: var(--border);
  margin: 16px 0 8px;
  border-radius: 2px;
  overflow: visible;
}
.progress-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 2px;
  transition: width 0.4s ease;
}
.threshold-mark {
  position: absolute;
  top: -4px;
  width: 1px;
  height: 12px;
  background: var(--text);
}
.threshold-row { font-size: 11px; color: var(--text-muted); }
.gap-row { margin-top: 10px; font-size: 13px; }
.gap-ok { color: var(--green); font-weight: 600; }
.gap-warn { color: var(--accent); }
.gap-warn b { font-size: 18px; font-family: 'Noto Serif SC', serif; }

/* 选项 */
.options-panel { flex: 1; }
.options-title { font-size: 12px; letter-spacing: 2px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 16px; }
.opt-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border-light);
  cursor: pointer;
  transition: opacity 0.15s;
  user-select: none;
}
.opt-row:last-of-type { border-bottom: none; }
.opt-row:hover { opacity: 0.75; }
.opt-row.active .opt-label { color: var(--text); font-weight: 500; }
.opt-check { flex-shrink: 0; }
.check-box {
  width: 16px; height: 16px;
  border: 1px solid var(--border);
  display: flex; align-items: center; justify-content: center;
  transition: background 0.15s, border-color 0.15s;
}
.check-box.checked { background: var(--text); border-color: var(--text); }
.opt-label { flex: 1; font-size: 14px; color: var(--text-sub); }
.opt-score { font-size: 13px; font-weight: 700; min-width: 32px; text-align: right; }
.opt-cat { font-size: 11px; color: var(--text-faint); min-width: 36px; text-align: right; }
.sim-note { margin-top: 20px; font-size: 11px; color: var(--text-faint); line-height: 1.8; border-left: 2px solid var(--border); padding-left: 12px; }
</style>
