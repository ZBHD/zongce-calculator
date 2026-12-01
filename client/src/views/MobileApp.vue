<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MobileHome from '../components/mobile/MobileHome.vue'
import MobileSubmit from '../components/mobile/MobileSubmit.vue'
import MobileApps from '../components/mobile/MobileApps.vue'
import MobileSimulate from '../components/mobile/MobileSimulate.vue'
import CommitteeMobileHome from '../components/mobile/CommitteeMobileHome.vue'
import CommitteeMobileAudit from '../components/mobile/CommitteeMobileAudit.vue'
import CommitteeMobileMe from '../components/mobile/CommitteeMobileMe.vue'
import CounselorMobileHome from '../components/mobile/CounselorMobileHome.vue'
import CounselorMobileConfirm from '../components/mobile/CounselorMobileConfirm.vue'
import CounselorMobileAnnouncements from '../components/mobile/CounselorMobileAnnouncements.vue'
import { readStoredUser } from '../utils/safeUser'

const route = useRoute()
const router = useRouter()
const user = computed(() => readStoredUser())
const role = computed(() => user.value.role || 'student')

function parseTab(metaTab) {
  if (!metaTab) return 'home'
  const stripped = metaTab.replace(/^committee-/, '').replace(/^counselor-/, '')
  // 班委的 progress 路由承载「申报记录」tab
  if (stripped === 'progress' && role.value === 'class_committee') return 'record'
  return stripped
}

const activeTab = ref(parseTab(route.meta?.mobileTab))
watch(() => route.meta?.mobileTab, v => { if (v) activeTab.value = parseTab(v) })

const isDark = ref(localStorage.getItem('theme') === 'dark')
function toggleTheme() {
  isDark.value = !isDark.value
  const cls = document.documentElement.classList
  if (isDark.value) { cls.add('dark'); localStorage.setItem('theme', 'dark') }
  else { cls.remove('dark'); localStorage.setItem('theme', 'light') }
}
if (isDark.value) document.documentElement.classList.add('dark')

function goTab(key) {
  activeTab.value = key
  if (role.value === 'class_committee') {
    // record tab 复用 /m/committee/progress 路由
    const routeKey = key === 'record' ? 'progress' : key
    router.push(`/m/committee/${routeKey}`)
  } else if (role.value === 'counselor') {
    router.push(`/m/counselor/${key}`)
  } else {
    router.push(`/m/${key}`)
  }
}

const studentTabs = [
  { key: 'home',     label: '首页',   icon: 'home' },
  { key: 'submit',   label: '填报',   icon: 'edit' },
  { key: 'apps',     label: '记录',   icon: 'list' },
  { key: 'simulate', label: '模拟',   icon: 'chart' },
]
const committeeTabs = [
  { key: 'home',     label: '工作台', icon: 'home' },
  { key: 'audit',    label: '审核',   icon: 'check' },
  { key: 'submit',   label: '填报',   icon: 'edit' },
  { key: 'record',   label: '申报记录', icon: 'list' },
]
const counselorTabs = [
  { key: 'home',          label: '总览', icon: 'home' },
  { key: 'confirm',       label: '确认', icon: 'check' },
  { key: 'announcements', label: '公告', icon: 'bell' },
]
const tabs = computed(() => {
  if (role.value === 'class_committee') return committeeTabs
  if (role.value === 'counselor') return counselorTabs
  return studentTabs
})
</script>

<template>
  <div class="ma-shell">
    <!-- 内容区 -->
    <div class="ma-content">
      <!-- 学生端 -->
      <template v-if="role === 'student'">
        <MobileHome     v-if="activeTab === 'home'"     :isDark="isDark" @toggle-theme="toggleTheme" />
        <MobileSubmit   v-else-if="activeTab === 'submit'" />
        <MobileApps     v-else-if="activeTab === 'apps'" />
        <MobileSimulate v-else-if="activeTab === 'simulate'" />
      </template>
      <!-- 班委端 -->
      <template v-else-if="role === 'class_committee'">
        <CommitteeMobileHome  v-if="activeTab === 'home'"     :isDark="isDark" @toggle-theme="toggleTheme" />
        <CommitteeMobileAudit v-else-if="activeTab === 'audit'" />
        <MobileSubmit         v-else-if="activeTab === 'submit'" />
        <CommitteeMobileMe    v-else-if="activeTab === 'record'" />
        <MobileSimulate       v-else-if="activeTab === 'simulate'" />
      </template>
      <!-- 辅导员端 -->
      <template v-else-if="role === 'counselor'">
        <CounselorMobileHome v-if="activeTab === 'home'" :isDark="isDark" @toggle-theme="toggleTheme" />
        <CounselorMobileConfirm v-else-if="activeTab === 'confirm'" />
        <CounselorMobileAnnouncements v-else-if="activeTab === 'announcements'" />
      </template>
    </div>

    <!-- 底部导航栏 -->
    <nav class="ma-tabbar">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="ma-tab"
        :class="{ active: activeTab === tab.key }"
        @click="goTab(tab.key)"
      >
        <span class="ma-tab-icon">
          <!-- home -->
          <svg v-if="tab.icon === 'home'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1V9.5z"/>
            <path d="M9 21V12h6v9"/>
          </svg>
          <!-- edit -->
          <svg v-else-if="tab.icon === 'edit'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>
            <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
          </svg>
          <!-- list -->
          <svg v-else-if="tab.icon === 'list'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="8" y1="6" x2="21" y2="6"/>
            <line x1="8" y1="12" x2="21" y2="12"/>
            <line x1="8" y1="18" x2="21" y2="18"/>
            <line x1="3" y1="6" x2="3.01" y2="6"/>
            <line x1="3" y1="12" x2="3.01" y2="12"/>
            <line x1="3" y1="18" x2="3.01" y2="18"/>
          </svg>
          <!-- chart -->
          <svg v-else-if="tab.icon === 'chart'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="20" x2="18" y2="10"/>
            <line x1="12" y1="20" x2="12" y2="4"/>
            <line x1="6" y1="20" x2="6" y2="14"/>
          </svg>
          <!-- check -->
          <svg v-else-if="tab.icon === 'check'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
          <!-- bell -->
          <svg v-else-if="tab.icon === 'bell'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5"/>
            <path d="M9 17a3 3 0 006 0"/>
          </svg>
        </span>
        <span class="ma-tab-label">{{ tab.label }}</span>
        <span v-if="activeTab === tab.key" class="ma-tab-dot"></span>
      </button>
    </nav>
  </div>
</template>

<style scoped>
@keyframes fadeUp {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}

.ma-shell {
  position: fixed;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  overflow: hidden;
}

.ma-content {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
}
.ma-content::-webkit-scrollbar { display: none; }

/* ── 底部导航 ── */
.ma-tabbar {
  flex-shrink: 0;
  display: flex;
  align-items: flex-start;
  padding-top: 8px;
  padding-bottom: calc(8px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--border);
  background: var(--bg);
}

.ma-tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
  color: var(--text-faint);
  position: relative;
  transition: color 0.18s;
}
.ma-tab.active { color: var(--text); }
.ma-tab:active { opacity: 0.6; }

.ma-tab-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
}
.ma-tab-label {
  font-size: 10px;
  letter-spacing: 0.3px;
}
.ma-tab-dot {
  position: absolute;
  bottom: -4px;
  left: 50%;
  transform: translateX(-50%);
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--text);
}
</style>

<style>
/* --m-* 变量映射到桌面主题变量，供 MobileSubmit/MobileSimulate 等老组件使用 */
:root {
  --m-bg: var(--bg);
  --m-card: var(--bg-sub);
  --m-card-solid: var(--bg-sub);
  --m-text: var(--text);
  --m-text-muted: var(--text-muted);
  --m-text-faint: var(--text-faint);
  --m-text-1: var(--text);
  --m-text-2: var(--text-muted);
  --m-text-3: var(--text-faint);
  --m-border: var(--border);
  --m-accent: var(--accent, #C8392B);
  --m-radius: 12px;
  --m-green: var(--green, #2E7D52);
}
</style>
