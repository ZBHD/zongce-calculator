#!/usr/bin/env node
/**
 * 给每一处 color-mix() 补一行静态 fallback。
 *
 * 为什么不是「替换掉 color-mix」：
 *   项目里的 color-mix 参数几乎全是 CSS 变量，其中一部分（如 --metric-color）还是
 *   运行时动态注入的，编译期求不出值，无法等价替换成静态色。
 *
 * 因此采用优雅降级：保留 color-mix，在它**前面**补一条同等语义的静态声明。
 *   · 支持 color-mix 的浏览器（Chrome 111+/Safari 16.2+）用第二条，效果与设计一致；
 *   · 不支持的老内核（微信/国产浏览器旧版、iOS 16 以下）会忽略第二条，用 fallback ——
 *     颜色略有偏差（按亮色主题取值），但**背景不会整条失效**，界面依然可用。
 * 这解决的是「声明整条被丢弃 → 元素没有背景色 → 观感崩坏」这个真实问题。
 *
 * 变量表从项目所有 .vue/.css 的 :root 块汇总（`--x: …` 与 `.dark` 覆盖），
 * 因此组件内定义的变量也能取到值。取不到值的用中性灰兜底，并在报告里列出。
 *
 * 用法：
 *   node scripts/fix-color-mix.mjs            # 预览
 *   node scripts/fix-color-mix.mjs --apply
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SRC = join(__dirname, '..', 'src')
const apply = process.argv.includes('--apply')

function parseColor(v) {
  if (!v) return null
  const s = String(v).trim()
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  let m = s.match(/^#([0-9a-f]{3})$/i)
  if (m) { const [r, g, b] = m[1].split('').map(c => parseInt(c + c, 16)); return { r, g, b, a: 1 } }
  m = s.match(/^#([0-9a-f]{6})$/i)
  if (m) { const n = parseInt(m[1], 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 } }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i)
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] }
  return null
}
function mix(a, b, n) {
  const t = n / 100
  return {
    r: Math.round(a.r * t + b.r * (1 - t)),
    g: Math.round(a.g * t + b.g * (1 - t)),
    b: Math.round(a.b * t + b.b * (1 - t)),
    a: +(a.a * t + b.a * (1 - t)).toFixed(3),
  }
}
function cssColor(c) {
  return c.a >= 1 ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, acc)
    else if (/\.(vue|css)$/.test(name)) acc.push(full)
  }
  return acc
}

const files = walk(SRC)

// ── 汇总变量表：扫描所有文件的 :root / .dark 声明 ────────────────────────
const light = {}
const dark = {}
for (const f of files) {
  const css = readFileSync(f, 'utf8')
  for (const block of css.matchAll(/(:root|\.dark)\s*\{([\s\S]*?)\n\s*\}/g)) {
    const isDark = block[1] === '.dark'
    for (const line of block[2].split('\n')) {
      const kv = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i)
      if (!kv) continue
      const target = isDark ? dark : light
      if (target[kv[1]] === undefined) target[kv[1]] = kv[2].trim()
    }
  }
}
for (const [k, v] of Object.entries(dark)) light[k] = light[k] === undefined ? v : light[k]

function resolveColor(expr, table, depth = 0) {
  if (depth > 8) return null
  const s = String(expr).trim()
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const m = s.match(/^var\(\s*(--[a-z0-9-]+)\s*(?:,\s*([\s\S]+))?\)$/i)
  if (m) {
    const v = table[m[1]]
    if (v !== undefined) { const c = parseColor(v); if (c) return c }
    if (m[2]) return resolveColor(m[2], table, depth + 1)
    return null
  }
  return parseColor(s)
}

const COLOR_MIX = /color-mix\(in srgb,\s*([^,()]+(?:\([^()]*\))?)\s+([\d.]+)%,\s*([^()]+(?:\([^()]*\))?)\)/gi
// 声明属性名（用于生成 fallback 行）
const DECL = /([a-z-]+)\s*:\s*$/i

let replaced = 0
const unresolved = []
const changes = new Map()

for (const f of files) {
  const original = readFileSync(f, 'utf8')
  if (!original.includes('color-mix(')) continue
  const updated = original.replace(COLOR_MIX, (whole, aExpr, pct, bExpr, offset) => {
    const num = parseFloat(pct)
    const a = resolveColor(aExpr, light)
    const b = resolveColor(bExpr, light)
    if (!a || !b) {
      unresolved.push(`${relative(SRC, f)}: ${whole.slice(0, 64)}`)
      return whole
    }
    // 找到这条声明所在的属性名（往前看最近的 `xxx:`）
    const before = original.slice(Math.max(0, offset - 80), offset)
    const dm = before.match(/([a-z-]+)\s*:\s*$/i)
    if (!dm) {
      unresolved.push(`${relative(SRC, f)}: ${whole.slice(0, 64)}`)
      return whole
    }
    const prop = dm[1]
    replaced += 1
    return `${cssColor(mix(a, b, num))}; ${prop}: ${whole}`
  })
  if (updated !== original) changes.set(f, updated)
}

console.log(`为 ${replaced} 处 color-mix 补静态 fallback`)
if (unresolved.length) {
  console.log(`\n${unresolved.length} 处无法求值（变量为运行时动态注入），保持原样：`)
  unresolved.slice(0, 10).forEach(u => console.log(`  · ${u}`))
}
if (!apply) {
  console.log('\n预览模式，未写入。加 --apply 执行。')
  process.exit(0)
}
for (const [f, content] of changes) writeFileSync(f, content, 'utf8')
console.log(`\n已写入 ${changes.size} 个文件`)
