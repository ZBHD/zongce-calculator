<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'
import { readStoredUser } from '../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const user = readStoredUser()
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
  return parseFloat((a + m + p).toFixed(2))
})

const gap = computed(() => simTotal.value !== null ? parseFloat((THRESHOLD - simTotal.value).toFixed(2)) : null)

const barWidth = computed(() => {
  const v = simTotal.value ?? (realScore.value?.total ?? 0)
  return Math.min(100, (v / 100) * 100).toFixed(1)
})
</script>

<template>
  <div class="sim-root">
    <!-- 固定区：标题 + 左侧得分 -->
    <div class="sim-fixed">
      <div class="sim-header">
        <div class="panel-head">
          <span class="panel-title">综测冲刺模拟</span>
          <span class="panel-sub">勾选假设项，实时预览模拟总分</span>
        </div>
        <div class="divider"></div>
      </div>

      <div class="sim-body">
        <!-- 左：得分面板（固定） -->
        <div class="score-panel">
          <div v-if="loading" class="state-center">加载中…</div>
          <template v-else>
            <div class="score-section">
              <div class="score-label">当前已审核得分</div>
              <div class="score-big">{{ realScore?.total ?? '—' }}</div>
              <div class="score-unit">/ 100 分</div>
              <div class="score-detail" v-if="realScore">
                <div class="score-row"><span>学习成绩</span><span>{{ realScore.academic }}</span></div>
                <div class="score-row"><span>思想道德</span><span>{{ realScore.moral }}</span></div>
                <div class="score-row"><span>体美劳</span><span>{{ realScore.physical }}</span></div>
                <div class="score-row muted"><span>已通过项目</span><span>{{ realScore.approvedCount }} 项</span></div>
              </div>
            </div>

            <div class="score-divider"></div>

            <div class="score-section" v-if="simTotal !== null">
              <div class="score-label accent">模拟总分</div>
              <div class="score-big accent">{{ simTotal }}</div>
              <div class="progress-bar">
                <div class="progress-fill" :style="{ '--progress': barWidth + '%' }"></div>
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
          </template>
        </div>

        <!-- 右：可滚动项目列表 -->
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
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.sim-root {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}

.sim-fixed {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 48px 56px;
  box-sizing: border-box;
  overflow: hidden;
}

.sim-header { flex-shrink: 0; }

.panel-head { display: flex; align-items: baseline; gap: 16px; margin-bottom: 6px; }
.panel-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 24px; font-weight: 700; color: var(--text);
}
.panel-sub { font-size: 12px; color: var(--text-faint); letter-spacing: 0.5px; }
.divider { height: 1px; background: var(--border); margin: 20px 0 36px; }

.sim-body {
  display: grid;
  grid-template-columns: 260px 1fr;
  gap: 48px;
  flex: 1;
  min-height: 0;
}

/* 左侧得分面板 */
.score-panel {
  flex-shrink: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.state-center { padding: 60px 0; text-align: center; font-size: 14px; color: var(--text-faint); }

.score-section { padding-bottom: 24px; }
.score-label {
  font-size: 9px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 10px;
}
.score-label.accent { color: var(--accent); }
.score-big {
  font-family: 'Noto Serif SC', serif;
  font-size: 56px;
  font-weight: 700;
  color: var(--text);
  line-height: 1;
  margin-bottom: 4px;
}
.score-big.accent { color: var(--accent); }
.score-unit { font-size: 12px; color: var(--text-faint); margin-bottom: 20px; letter-spacing: 1px; }

.score-detail { display: flex; flex-direction: column; gap: 6px; }
.score-row {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-sub);
  padding: 5px 0;
  border-bottom: 1px solid var(--border-light);
}
.score-row:last-child { border-bottom: none; }
.score-row.muted { color: var(--text-faint); font-size: 11px; }
.score-row span:last-child { font-weight: 600; color: var(--text); }
.score-row.muted span:last-child { font-weight: 400; color: var(--text-faint); }

.score-divider { height: 1px; background: var(--border); margin: 4px 0 24px; }

/* 进度条 */
.progress-bar {
  position: relative;
  height: 3px;
  background: var(--border);
  margin: 16px 0 8px;
  border-radius: 2px;
}
.progress-fill {
  height: 100%;
  background: var(--accent);
  border-radius: 2px;
   width: 100%;
   transform: scaleX(var(--progress, 0%));
   transform-origin: left center;
   transition: transform 0.4s ease;
   will-change: transform;
}
.threshold-mark {
  position: absolute;
  top: -5px;
  width: 1px;
  height: 13px;
  background: var(--text-muted);
}
.threshold-row { font-size: 11px; color: var(--text-faint); margin-bottom: 10px; }
.gap-row { font-size: 13px; margin-top: 4px; }
.gap-ok { color: var(--green); font-weight: 500; }
.gap-warn { color: var(--accent); }
.gap-warn b { font-family: 'Noto Serif SC', serif; font-size: 18px; }

/* 右侧选项列表 */
.options-panel {
  overflow-y: auto;
  padding-right: 4px;
}
.options-panel::-webkit-scrollbar { width: 3px; }
.options-panel::-webkit-scrollbar-track { background: transparent; }
.options-panel::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }

.options-title {
  font-size: 10px;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}

.opt-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 12px;
  cursor: pointer;
  transition: background 0.1s;
  user-select: none;
  border-radius: 2px;
  margin-bottom: 2px;
}
.opt-row:hover { background: var(--bg-hover); }
.opt-row.active { background: var(--bg-sub); }
.opt-row.active .opt-label { color: var(--text); font-weight: 500; }
.opt-check { flex-shrink: 0; }
.check-box {
  width: 16px; height: 16px;
  border: 1.5px solid var(--border);
  background: var(--bg);
  display: flex; align-items: center; justify-content: center;
  transition: background 0.15s, border-color 0.15s;
  border-radius: 2px;
}
.opt-row:hover .check-box { border-color: var(--text-muted); }
.check-box.checked { background: var(--accent); border-color: var(--accent); }
.opt-label { flex: 1; font-size: 13px; color: var(--text-sub); line-height: 1.4; }
.opt-score {
  font-size: 12px;
  font-weight: 700;
  min-width: 36px;
  text-align: right;
  font-family: 'Noto Serif SC', serif;
}
.opt-cat {
  font-size: 10px;
  color: var(--text-faint);
  min-width: 28px;
  text-align: right;
  letter-spacing: 0.5px;
}
.sim-note {
  margin-top: 16px;
  font-size: 11px;
  color: var(--text-faint);
  line-height: 1.8;
  border-left: 2px solid var(--border);
  padding-left: 12px;
}

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.sim-fixed  { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.sim-scroll { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
</style>
