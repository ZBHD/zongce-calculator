<script setup>
import { readStoredUser } from '../utils/safeUser'
const user = readStoredUser()
const now = new Date()

function greeting() {
  const h = now.getHours()
  if (h < 6)  return '夜深了，注意休息'
  if (h < 12) return '早上好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

function dateStr() {
  const y = now.getFullYear()
  const m = now.getMonth() + 1
  const d = now.getDate()
  const weeks = ['日','一','二','三','四','五','六']
  return `${y} 年 ${m} 月 ${d} 日　周${weeks[now.getDay()]}`
}
</script>

<template>
  <div class="cw-root">
    <div class="cw-inner">
      <div class="cw-eyebrow">COLLEGE ADMINISTRATION</div>
      <h1 class="cw-title">
        <span class="cw-greeting">{{ greeting() }}，</span>
        <span class="cw-name">{{ user.name || '管理员' }}</span>
      </h1>
      <p class="cw-date">{{ dateStr() }}</p>
      <p class="cw-hint">请从左侧导航开始工作</p>
    </div>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;1,400&display=swap');

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.cw-root {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg);
  animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both;
}
.cw-inner {
  text-align: center;
}
.cw-eyebrow {
  font-size: 9px;
  letter-spacing: 4px;
  color: var(--text-faint);
  text-transform: uppercase;
  margin-bottom: 20px;
}
.cw-title {
  font-family: 'Playfair Display', serif;
  font-size: 44px;
  font-weight: 400;
  line-height: 1.2;
  color: var(--text);
  margin-bottom: 16px;
}
.cw-greeting {
  font-style: italic;
  color: var(--text-muted);
}
.cw-name {
  color: var(--text);
}
.cw-date {
  font-size: 13px;
  color: var(--text-faint);
  letter-spacing: 1px;
  margin-bottom: 32px;
}
.cw-hint {
  font-size: 12px;
  color: var(--text-faint);
  letter-spacing: 0.5px;
  opacity: 0.6;
}
</style>
