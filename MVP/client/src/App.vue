<script setup>
import { RouterView } from 'vue-router'
</script>

<template>
  <RouterView />
</template>

<style>
:root {
  --bg: #FAFAF8;
  --bg-card: #fff;
  --text: #1a1a1a;
  --text-muted: #666;
  --text-faint: #999;
  --border: #E0E0DC;
  --accent: #C8392B;
  --accent-hover: #a82e24;
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  background: var(--bg);
  color: var(--text);
  min-height: 100vh;
}

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
</style>
