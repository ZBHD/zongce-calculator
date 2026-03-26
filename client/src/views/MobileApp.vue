<script setup>
import { ref, computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MobileHome from '../components/mobile/MobileHome.vue'
import MobileSubmit from '../components/mobile/MobileSubmit.vue'
import MobileApps from '../components/mobile/MobileApps.vue'
import MobileSimulate from '../components/mobile/MobileSimulate.vue'

const route = useRoute()
const router = useRouter()
const user = computed(() => JSON.parse(localStorage.getItem('user') || '{}'))

const activeTab = ref(route.meta?.mobileTab || 'home')

watch(() => route.meta?.mobileTab, (v) => { if (v) activeTab.value = v })

function goTab(key) {
  activeTab.value = key
  router.push(`/m/${key}`)
}

const isDark = ref(localStorage.getItem('theme') === 'dark')
function toggleTheme() {
  isDark.value = !isDark.value
  const cls = document.documentElement.classList
  if (isDark.value) { cls.add('dark'); localStorage.setItem('theme', 'dark') }
  else { cls.remove('dark'); localStorage.setItem('theme', 'light') }
}
if (isDark.value) document.documentElement.classList.add('dark')

const tabs = [
  { key: 'home',     label: '首页',   icon: 'home' },
  { key: 'submit',   label: '填报',   icon: 'edit' },
  { key: 'apps',     label: '记录',   icon: 'list' },
  { key: 'simulate', label: '模拟',   icon: 'chart' },
]

const tabComponents = {
  home:     MobileHome,
  submit:   MobileSubmit,
  apps:     MobileApps,
  simulate: MobileSimulate,
}
const currentComponent = computed(() => tabComponents[activeTab.value] || MobileHome)
</script>

<template>
  <div class="m-app" :class="{ dark: isDark }">
    <!-- 页面内容区 -->
    <div class="m-content">
      <component :is="currentComponent" :key="activeTab" v-bind="activeTab === 'home' ? { isDark, onToggleTheme: toggleTheme } : {}" />
    </div>

    <!-- 底部 Tab Bar -->
    <nav class="m-tabbar">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="m-tab"
        :class="{ active: activeTab === tab.key }"
        @click="goTab(tab.key)"
      >
        <span class="m-tab-icon">
          <!-- home -->
          <svg v-if="tab.icon === 'home'" width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H5a1 1 0 01-1-1V9.5z" :stroke="activeTab === 'home' ? 'var(--m-accent)' : 'var(--m-tab-inactive)'" stroke-width="1.8" stroke-linejoin="round"/>
            <path d="M9 21V12h6v9" :stroke="activeTab === 'home' ? 'var(--m-accent)' : 'var(--m-tab-inactive)'" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <!-- edit -->
          <svg v-else-if="tab.icon === 'edit'" width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" :stroke="activeTab === 'submit' ? 'var(--m-accent)' : 'var(--m-tab-inactive)'" stroke-width="1.8" stroke-linecap="round"/>
            <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" :stroke="activeTab === 'submit' ? 'var(--m-accent)' : 'var(--m-tab-inactive)'" stroke-width="1.8" stroke-linejoin="round"/>
          </svg>
          <!-- list -->
          <svg v-else-if="tab.icon === 'list'" width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" :stroke="activeTab === 'apps' ? 'var(--m-accent)' : 'var(--m-tab-inactive)'" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <!-- chart -->
          <svg v-else-if="tab.icon === 'chart'" width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M18 20V10M12 20V4M6 20v-6" :stroke="activeTab === 'simulate' ? 'var(--m-accent)' : 'var(--m-tab-inactive)'" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
        </span>
        <span class="m-tab-label">{{ tab.label }}</span>
      </button>
    </nav>
  </div>
</template>

<style scoped>
.m-app {
  --m-bg: #F5F5F7;
  --m-card: rgba(255,255,255,0.9);
  --m-card-solid: #FFFFFF;
  --m-text: #1C1C1E;
  --m-text-muted: #6E6E73;
  --m-text-faint: #AEAEB2;
  --m-accent: #C8392B;
  --m-border: rgba(0,0,0,0.07);
  --m-radius: 16px;
  --m-tab-h: 56px;
  --m-tab-inactive: #AEAEB2;
  --m-tabbar-bg: rgba(249,249,249,0.85);

  background: var(--m-bg);
  min-height: 100dvh;
  min-height: -webkit-fill-available;
  font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'PingFang SC', 'Helvetica Neue', sans-serif;
  color: var(--m-text);
  position: relative;
  overflow: hidden;
}

.m-app.dark {
  --m-bg: #1C1C1E;
  --m-card: rgba(44,44,46,0.9);
  --m-card-solid: #2C2C2E;
  --m-text: #F5F5F7;
  --m-text-muted: #8E8E93;
  --m-text-faint: #636366;
  --m-border: rgba(255,255,255,0.08);
  --m-tab-inactive: #636366;
  --m-tabbar-bg: rgba(28,28,30,0.88);
}

.m-content {
  padding-bottom: calc(var(--m-tab-h) + env(safe-area-inset-bottom) + 8px);
  min-height: 100dvh;
}

.m-tabbar {
  position: fixed;
  bottom: 0;
  left: 0; right: 0;
  height: calc(var(--m-tab-h) + env(safe-area-inset-bottom));
  padding-bottom: env(safe-area-inset-bottom);
  background: var(--m-tabbar-bg);
  backdrop-filter: blur(24px) saturate(180%);
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  border-top: 0.5px solid var(--m-border);
  display: flex;
  align-items: flex-start;
  padding-top: 6px;
  z-index: 100;
}

.m-tab {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  background: none;
  border: none;
  cursor: pointer;
  padding: 0;
  color: var(--m-tab-inactive);
  transition: transform 0.1s ease;
}

.m-tab:active { transform: scale(0.88); }

.m-tab-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
}

.m-tab-label {
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.2px;
  color: var(--m-tab-inactive);
  transition: color 0.2s;
}

.m-tab.active .m-tab-label {
  color: var(--m-accent);
}
</style>
