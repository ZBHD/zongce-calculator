<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import axios from 'axios'
import { ElMessageBox } from 'element-plus'
import Submission from './Submission.vue'
import Audit from './Audit.vue'
import MyApps from '../components/MyApps.vue'
import SimulatePanel from '../components/SimulatePanel.vue'
import UserManage from './UserManage.vue'
import MetricsManage from './MetricsManage.vue'
import SemesterManage from './SemesterManage.vue'

const router = useRouter()
const user = computed(() => JSON.parse(localStorage.getItem('user') || '{}'))
const isAdmin = computed(() => ['admin', 'class_committee'].includes(user.value.role))
const activeMenu = ref('welcome')

const isDark = ref(localStorage.getItem('theme') === 'dark')
function toggleTheme() {
  isDark.value = !isDark.value
  const cls = document.documentElement.classList
  if (isDark.value) { cls.add('dark'); localStorage.setItem('theme', 'dark') }
  else { cls.remove('dark'); localStorage.setItem('theme', 'light') }
}
// 初始化主题
if (isDark.value) document.documentElement.classList.add('dark')

const currentScore = ref(null)
const scoreDetail = ref(null)

const MOTTOS = [
  '每一分努力都值得被看见。',
  '积跬步，至千里。',
  '今日的坚持，是明日综测的底气。',
  '你比想象中更接近目标。',
  '不积小流，无以成江海。',
  '每次填报都是一次向前的记录。',
  '持续进步，就是最好的答案。',
  '综测不是终点，是你成长的一面镜子。',
]
const motto = ref(MOTTOS[Math.floor(Math.random() * MOTTOS.length)])

const announcements = ref([])
const closedAnnouncements = ref(new Set())

onMounted(async () => {
  activeMenu.value = defaultMenu.value
  if (!isAdmin.value) {
    try {
      const token = localStorage.getItem('token')
      const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
      const semRes = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token}` } })
      const semId = semRes.data?.data?.id
      if (semId) {
        const { data } = await axios.get(
          `${API}/calculate/from-db/${user.value.id}/${semId}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        if (data.success) {
          currentScore.value = data.data.total
          scoreDetail.value = data.data
        }
      }
    } catch {}
  }
  try {
    const { data: annData } = await axios.get(`${import.meta.env.VITE_API_URL || 'http://localhost:3000/api'}/announcements`)
    if (annData.success) announcements.value = annData.data
  } catch {}
})

const navItems = computed(() => {
  if (isAdmin.value) {
    return [
      { key: 'audit',     label: '审核管理' },
      { key: 'standards', label: '评分标准' },
      { key: 'users',     label: '用户管理' },
      { key: 'metrics',   label: '指标管理' },
      { key: 'semesters', label: '学期管理' },
    ]
  }
  return [
    { key: 'welcome',     label: '首页' },
    { key: 'submission',  label: '综测填报' },
    { key: 'applications',label: '我的申请' },
    { key: 'simulate',    label: '冲刺模拟' },
    { key: 'standards',   label: '评分标准' },
  ]
})

const defaultMenu = computed(() => isAdmin.value ? 'audit' : 'welcome')
onMounted(() => { activeMenu.value = defaultMenu.value })

function logout() {
  ElMessageBox.confirm('确定要退出登录吗？', '提示', {
    confirmButtonText: '退出',
    cancelButtonText: '取消',
    type: 'warning',
  }).then(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    router.push('/login')
  })
}
</script>

<template>
  <div class="app-shell">
    <!-- 侧边栏 -->
    <aside class="sidebar">
      <div class="sidebar-brand">
        <span class="brand-zh">综测</span>
        <span class="brand-full">综合测评系统</span>
        <button class="theme-btn" @click="toggleTheme" :title="isDark ? '切换亮色模式' : '切换暗色模式'">
          {{ isDark ? '☀' : '☾' }}
        </button>
      </div>

      <nav class="sidebar-nav">
        <button
          v-for="item in navItems"
          :key="item.key"
          class="nav-item"
          :class="{ active: activeMenu === item.key }"
          @click="activeMenu = item.key"
        >
          <span class="nav-dot" v-if="activeMenu === item.key"></span>
          {{ item.label }}
        </button>
      </nav>

      <div class="sidebar-footer">
        <div class="user-info">
          <span class="user-name">{{ user.name }}</span>
          <span class="user-id">{{ user.student_id }}</span>
        </div>
        <button class="logout-btn" @click="logout">退出</button>
      </div>
    </aside>

    <!-- 主内容 -->
    <main class="main-content">
      <!-- 公告横幅 -->
      <template v-for="ann in announcements" :key="ann.id">
        <div v-if="!closedAnnouncements.has(ann.id)" class="ann-banner" :class="ann.priority === 'urgent' ? 'ann-urgent' : 'ann-normal'">
          <span class="ann-icon">{{ ann.priority === 'urgent' ? '⚠' : '📢' }}</span>
          <span class="ann-title">{{ ann.title }}</span>
          <span class="ann-content">{{ ann.content }}</span>
          <button class="ann-close" @click="closedAnnouncements.add(ann.id)">×</button>
        </div>
      </template>
      <div v-if="activeMenu === 'welcome'" class="welcome-view">
        <div class="welcome-inner">
          <div class="welcome-eyebrow">欢迎回来</div>
          <h1 class="welcome-name">{{ user.name }}</h1>
          <div class="welcome-divider"></div>
          <p class="welcome-desc">
            综合测评系统帮助你记录学业成绩、思想素质与体美劳育成果，<br/>
            在线申报、实时模拟，轻松掌握综测进度。
          </p>
          <div class="welcome-actions">
            <button class="w-btn primary" @click="activeMenu = 'submission'">开始填报</button>
            <button class="w-btn ghost" @click="activeMenu = 'simulate'">冲刺模拟</button>
          </div>
        </div>
        <div class="welcome-score-card">
          <div class="score-card-label">当前综测得分</div>
          <div class="score-card-num" v-if="currentScore !== null">{{ currentScore }}</div>
          <div class="score-card-num placeholder" v-else>—</div>
          <div class="score-card-sub" v-if="scoreDetail && currentScore !== null">
            学习 {{ scoreDetail.academic }}/60 · 思想 {{ scoreDetail.moral }}/25 · 体美劳 {{ scoreDetail.physical }}/15
          </div>
          <div class="score-card-sub" v-else>暂无已审核得分</div>
          <div class="score-card-motto">{{ motto }}</div>
        </div>
      </div>

      <!-- 综测填报 -->
      <Submission v-else-if="activeMenu === 'submission'" @back="activeMenu = 'welcome'" />

      <!-- 我的申请 -->
      <MyApps v-else-if="activeMenu === 'applications'" />

      <!-- 冲刺模拟 -->
      <SimulatePanel v-else-if="activeMenu === 'simulate'" />

      <!-- 审核管理 -->
      <Audit v-else-if="activeMenu === 'audit' && isAdmin" />

      <!-- 用户管理 -->
      <UserManage v-else-if="activeMenu === 'users' && isAdmin" />

      <!-- 指标管理 -->
      <MetricsManage v-else-if="activeMenu === 'metrics' && isAdmin" />

      <!-- 学期管理 -->
      <SemesterManage v-else-if="activeMenu === 'semesters' && isAdmin" />

      <!-- 评分标准 -->
      <div v-else-if="activeMenu === 'standards'" class="standards-view">
        <div class="std-head">
          <div class="std-title">评分标准</div>
          <div class="std-hint">综合测评计分办法（2024版试行）· 邯郸学院信息工程学院</div>
        </div>
        <div class="std-divider"></div>
        <div class="std-body">
          <section class="std-section">
            <div class="std-l1">总分构成（100分）</div>
            <table class="std-table">
              <thead><tr><th>类别</th><th>分值</th><th>说明</th></tr></thead>
              <tbody>
                <tr><td>学习成绩</td><td>60分</td><td>课程成绩 + 专业技能</td></tr>
                <tr><td>思想道德素质</td><td>25分</td><td>基础分8分 + 实践17分</td></tr>
                <tr><td>体美劳素质</td><td>15分</td><td>基础分5分 + 实践10分</td></tr>
              </tbody>
            </table>
          </section>

          <section class="std-section">
            <div class="std-l1">学习成绩（60分）</div>
            <div class="std-l2">专业成绩（50分）</div>
            <p class="std-p">所有必修课平均分 × 50%（不含公共选修课）</p>
            <div class="std-l2">专业技能（10分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>不及格课程</td><td>每门 −2分</td><td>—</td></tr>
                <tr><td>未参加教学实践</td><td>每次 −2分</td><td>—</td></tr>
                <tr><td>英语四级</td><td>+4分（仅一次）</td><td>—</td></tr>
                <tr><td>英语六级</td><td>+6分（仅一次）</td><td>—</td></tr>
                <tr><td>普通话</td><td>一甲3.5/一乙3/二甲2.5/二乙2（仅一次）</td><td>—</td></tr>
                <tr><td>计算机等级</td><td>一级1/二级3/三级4/四级6（仅一次）</td><td>—</td></tr>
                <tr><td>职业资格证书</td><td>每本+3分</td><td>6分</td></tr>
                <tr><td>团体学科竞赛</td><td>排名前7加分，国家8/7/6/5/参与4，省6/5/4/3/参与2，市5/4.5/3.5/2.5/参与1.5，校4/3.5/3/2/参与1，院3/2.5/2/1/参与0.5</td><td>8分</td></tr>
                <tr><td>个人学科竞赛</td><td>国家10/9/8/7/参与5，省8/7/6/5/参与3，市6/5/4/3/参与2，校5/4/3/2/参与1，院4/3/2/1.5/参与1</td><td>10分</td></tr>
                <tr><td>创新创业项目（团队前7）</td><td>国家8/省6/校5</td><td>8分</td></tr>
                <tr><td>社会实践（团队前7）</td><td>国家8/省6/市校5/院3</td><td>8分</td></tr>
                <tr><td>社会实践（个人）</td><td>国家10/省8/市校6/院4</td><td>10分</td></tr>
                <tr><td>发表论文</td><td>按期刊类别A–E和作者排名计分</td><td>10分</td></tr>
                <tr><td>教师科研/教研项目</td><td>每项+2分</td><td>6分</td></tr>
                <tr><td>创新创业孵化项目</td><td>每项+2分</td><td>4分</td></tr>
                <tr><td>发明专利</td><td>+10分</td><td>10分</td></tr>
                <tr><td>实用新型/软件著作/外观设计专利</td><td>每项+2分</td><td>10分</td></tr>
              </tbody>
            </table>
          </section>

          <section class="std-section">
            <div class="std-l1">思想道德素质（25分）</div>
            <div class="std-l2">基础分（8分）</div>
            <p class="std-p">满足6项基本行为规范得满分8分</p>
            <div class="std-l2">实践分（17分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>政治活动（讲座/会议/党团日）</td><td>每次+0.5分</td><td>10分</td></tr>
                <tr><td>马克思主义培训</td><td>每次+0.5分</td><td>5分</td></tr>
                <tr><td>文明宿舍</td><td>校级3/院级2/流动红旗每人1分</td><td>6分</td></tr>
                <tr><td>班级职务</td><td>班长/团支书3/学委2/其他班委1（取最高职务）</td><td>10分</td></tr>
                <tr><td>学生会职务</td><td>主席5/副主席4/部长3等</td><td>10分</td></tr>
                <tr><td>政治竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>政治竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>志愿服务</td><td>每次+0.5分</td><td>5分</td></tr>
                <tr><td>荣誉称号</td><td>国家6/省5/市4/校3/院1–2分</td><td>10分</td></tr>
              </tbody>
            </table>
          </section>

          <section class="std-section">
            <div class="std-l1">体美劳素质（15分）</div>
            <div class="std-l2">基础分（5分）</div>
            <p class="std-p">满足体育健康基本要求得满分5分；体测优秀+2分，良好+1分</p>
            <div class="std-l2">实践分（10分）各项上限</div>
            <table class="std-table">
              <thead><tr><th>项目</th><th>规则</th><th>上限</th></tr></thead>
              <tbody>
                <tr><td>体育竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>体育竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>文艺竞赛（团队前7）</td><td>同学科竞赛团体规则</td><td>8分</td></tr>
                <tr><td>文艺竞赛（个人）</td><td>同学科竞赛个人规则</td><td>10分</td></tr>
                <tr><td>志愿劳动</td><td>每次+0.5分</td><td>5分</td></tr>
                <tr><td>文艺社团职务</td><td>社长3/副社长2/干事1分</td><td>3分</td></tr>
              </tbody>
            </table>
          </section>

          <section class="std-section">
            <div class="std-l1">重要说明</div>
            <ul class="std-list">
              <li>团体竞赛仅排名前7名成员计分，其余成员不计分</li>
              <li>一次性证书（英语/普通话/计算机等级）仅在首次获得时计分</li>
              <li>班级/学生会职务同时担任多个时，仅取最高分职务计分</li>
              <li>填报时间：每学期开学后两周内</li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;700&display=swap');
* { box-sizing: border-box; margin: 0; padding: 0; }

.app-shell {
  display: flex;
  min-height: 100vh;
  background: var(--bg);
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
}

/* 侧边栏 */
.sidebar {
  width: 200px;
  flex-shrink: 0;
  background: var(--sidebar-bg);
  display: flex;
  flex-direction: column;
  padding: 0;
  position: sticky;
  top: 0;
  height: 100vh;
}

.sidebar-brand {
  padding: 36px 28px 28px;
  border-bottom: 1px solid var(--sidebar-border);
  position: relative;
}
.theme-btn {
  position: absolute;
  top: 20px;
  right: 20px;
  background: rgba(255,255,255,0.08);
  border: 1px solid rgba(255,255,255,0.18);
  color: rgba(250,250,248,0.9);
  font-size: 18px;
  width: 36px;
  height: 36px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
  padding: 0;
  border-radius: 50%;
}
.theme-btn:hover {
  background: rgba(255,255,255,0.15);
  border-color: rgba(255,255,255,0.4);
  color: #fff;
  transform: scale(1.1);
}

.brand-zh {
  display: block;
  font-family: 'Noto Serif SC', serif;
  font-size: 11px;
  letter-spacing: 6px;
  color: #C8392B;
  margin-bottom: 6px;
}
.brand-full {
  display: block;
  font-size: 13px;
  color: rgba(250,250,248,0.55);
  letter-spacing: 1px;
}

.sidebar-nav {
  flex: 1;
  padding: 24px 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 28px;
  background: none;
  border: none;
  color: var(--sidebar-text);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: color 0.15s;
  letter-spacing: 0.5px;
  font-family: inherit;
}
.nav-item:hover { color: var(--sidebar-text-active); opacity: 0.8; }
.nav-item.active { color: var(--sidebar-text-active); }
.nav-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: #C8392B;
  flex-shrink: 0;
}

.sidebar-footer {
  padding: 20px 28px;
  border-top: 1px solid var(--sidebar-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.user-info { display: flex; flex-direction: column; gap: 2px; }
.user-name { font-size: 13px; color: var(--sidebar-text-active); opacity: 0.8; }
.user-id { font-size: 11px; color: var(--sidebar-text); }
.logout-btn {
  background: none;
  border: 1px solid rgba(255,255,255,0.15);
  color: rgba(250,250,248,0.4);
  font-size: 11px;
  padding: 4px 10px;
  cursor: pointer;
  letter-spacing: 1px;
  transition: all 0.15s;
  font-family: inherit;
}
.logout-btn:hover { border-color: #C8392B; color: #C8392B; }

/* 主内容区 */
.main-content {
  flex: 1;
  overflow-y: auto;
  min-height: 100vh;
}

/* 公告横幅 */
.ann-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 24px;
  font-size: 13px;
  letter-spacing: 0.3px;
  position: relative;
}
.ann-normal { background: #EFF6FF; color: #1D4ED8; border-bottom: 1px solid #BFDBFE; }
.ann-urgent { background: #FEF2F2; color: #B91C1C; border-bottom: 1px solid #FECACA; }
.ann-icon { font-size: 15px; flex-shrink: 0; }
.ann-title { font-weight: 600; flex-shrink: 0; }
.ann-content { flex: 1; opacity: 0.9; }
.ann-close {
  background: none; border: none; cursor: pointer;
  font-size: 18px; line-height: 1; opacity: 0.5;
  padding: 0 4px; color: inherit; flex-shrink: 0;
}
.ann-close:hover { opacity: 1; }

/* 欢迎页 */
.welcome-view {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 80px 72px;
  min-height: 100vh;
}
.welcome-eyebrow {
  font-size: 11px;
  letter-spacing: 4px;
  color: #C8392B;
  text-transform: uppercase;
  margin-bottom: 16px;
}
.welcome-name {
  font-family: 'Noto Serif SC', serif;
  font-size: 48px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.1;
  margin-bottom: 28px;
}
.welcome-divider {
  width: 40px;
  height: 2px;
  background: #C8392B;
  margin-bottom: 24px;
}
.welcome-desc {
  font-size: 14px;
  color: var(--text-muted);
  line-height: 2;
  margin-bottom: 40px;
  max-width: 400px;
}
.welcome-actions { display: flex; gap: 16px; }
.w-btn {
  padding: 13px 32px;
  font-size: 13px;
  letter-spacing: 2px;
  cursor: pointer;
  border: none;
  transition: all 0.15s;
  font-family: inherit;
}
.w-btn.primary { background: var(--text); color: var(--bg); }
.w-btn.primary:hover { background: var(--accent); }
.w-btn.ghost { background: transparent; color: var(--text); border: 1px solid var(--border); }
.w-btn.ghost:hover { border-color: var(--text); }

.welcome-deco { text-align: right; opacity: 0.06; user-select: none; }
.deco-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 160px;
  font-weight: 700;
  color: #1A1A1A;
  line-height: 1;
}
.deco-sub {
  font-size: 20px;
  letter-spacing: 8px;
  color: #1A1A1A;
}

/* 分数卡片 */
.welcome-score-card {
  display: flex; flex-direction: column; align-items: flex-end; justify-content: center;
  gap: 10px; min-width: 200px;
}
.score-card-label { font-size: 11px; letter-spacing: 3px; color: #BEBEBB; }
.score-card-num {
  font-family: 'Noto Serif SC', serif;
  font-size: 72px; font-weight: 700; color: var(--text); line-height: 1;
}
.score-card-num.placeholder { color: var(--border); }
.score-card-sub { font-size: 12px; color: #999; letter-spacing: 0.5px; }
.score-card-motto {
  font-size: 12px; color: var(--accent); letter-spacing: 1px;
  max-width: 200px; text-align: right; line-height: 1.8;
  border-top: 1px solid var(--border); padding-top: 10px; margin-top: 4px;
}

/* 评分标准 */
.standards-view { padding: 40px 48px; overflow-y: auto; height: 100%; }
.std-head { margin-bottom: 20px; }
.std-title { font-family: 'Noto Serif SC', serif; font-size: 22px; font-weight: 700; color: var(--text); }
.std-hint { font-size: 12px; color: var(--text-faint); margin-top: 6px; letter-spacing: 0.5px; }
.std-divider { height: 1px; background: var(--border); margin-bottom: 32px; }
.std-body { display: flex; flex-direction: column; gap: 36px; }
.std-section {}
.std-l1 { font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text); margin-bottom: 16px; padding-left: 10px; border-left: 3px solid var(--accent); }
.std-l2 { font-size: 13px; font-weight: 600; color: var(--text-sub); margin: 14px 0 8px; }
.std-p { font-size: 13px; color: var(--text-sub); line-height: 1.8; margin-bottom: 8px; }
.std-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.std-table th { background: var(--bg-sub); color: var(--text-muted); font-weight: 500; text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--border); letter-spacing: 1px; font-size: 11px; }
.std-table td { padding: 9px 12px; border-bottom: 1px solid var(--border-light); color: var(--text-sub); line-height: 1.6; }
.std-table tr:last-child td { border-bottom: none; }
.std-table tr:hover td { background: var(--bg-hover); }
.std-list { padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.std-list li { font-size: 13px; color: var(--text-sub); line-height: 1.8; }
</style>
