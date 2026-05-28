<script setup>
import { RouterView } from 'vue-router'
</script>

<template>
  <RouterView />
</template>

<style>
:root {
  --bg: #FAFAF8;
  --bg-sub: #F5F5F2;
  --bg-subtle: #F5F4F0;
  --bg-hover: #F0F0EC;
  --bg-card: #FFFFFF;
  --text: #1A1A1A;
  --text-1: #111111;
  --text-2: #555555;
  --text-3: #999999;
  --text-sub: #555;
  --text-muted: #999;
  --text-faint: #BEBEBB;
  --border: #E8E8E4;
  --border-light: #F0F0EC;
  --accent: #C8392B;
  --accent-hover: #a82e24;
  --green: #2E7D52;
  --sidebar-bg: #1A1A1A;
  --sidebar-text: rgba(250,250,248,0.45);
  --sidebar-text-active: #FAFAF8;
  --sidebar-border: rgba(255,255,255,0.07);
}

.dark {
  --bg: #141414;
  --bg-sub: #1E1E1E;
  --bg-subtle: #1A1A18;
  --bg-hover: #272727;
  --bg-card: #1E1E1E;
  --text: #EBEBEB;
  --text-1: #EBEBEB;
  --text-2: #AAAAAA;
  --text-3: #666666;
  --text-sub: #AAAAAA;
  --text-muted: #777;
  --text-faint: #555;
  --border: #2A2A2A;
  --border-light: #222;
  --accent: #E05A4A;
  --accent-hover: #c9483a;
  --green: #4CAF7D;
  --sidebar-bg: #0D0D0D;
  --sidebar-text: rgba(235,235,235,0.4);
  --sidebar-text-active: #EBEBEB;
  --sidebar-border: rgba(255,255,255,0.05);
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
  transition: background 0.2s, color 0.2s;
}

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
</style>
