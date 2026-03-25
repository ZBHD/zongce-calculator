# 页面动效制作要点（How To Use）

> 基于综测计算器项目实践总结，适用于 Vue 3 + 纯 CSS 动效方案。

---

## 一、核心 Keyframe

所有入场动效基于同一个 keyframe，从下方淡入：

```css
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
```

**参数说明：**
- `translateY(14px)`：向上移动幅度，克制范围 10–16px，太大显得夸张
- `opacity: 0 → 1`：淡入，配合位移效果更自然

---

## 二、缓动函数

```css
cubic-bezier(0.22, 1, 0.36, 1)
```

这是「自然减速」曲线：启动快、结尾缓慢停下，比 `ease` 更有质感。

对比：
- `ease`：普通，略显机械
- `cubic-bezier(0.22, 1, 0.36, 1)`：启动有力、收尾柔和，推荐使用
- `cubic-bezier(0.22, 1, 0.36, 1)` 也可简写为近似的 `cubic-bezier(0.16, 1, 0.3, 1)`

---

## 三、animation-fill-mode: both

**必须加 `both`，这是最重要的细节。**

```css
.element { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
```

`both` = `forwards` + `backwards` 的组合：
- `backwards`：在 delay 等待期间，元素保持 `from` 状态（opacity:0），不会闪烁后再消失
- `forwards`：动画结束后保持 `to` 状态，不会弹回初始值

没有 `both` 时，有 delay 的元素会先短暂可见再消失，再出现——产生闪烁。

---

## 四、错落入场（Staggered Animation）

多个并列元素依次错开出现，用 `nth-child` + `animation-delay` 实现：

```css
.card { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.card:nth-child(1) { animation-delay: 0.05s; }
.card:nth-child(2) { animation-delay: 0.12s; }
.card:nth-child(3) { animation-delay: 0.19s; }
```

**延迟间隔建议：**
- 相邻元素间隔 60–80ms（0.06–0.08s）
- 第一个元素从 0.05s 开始（不要从 0 开始，给页面渲染留余地）
- 超过 5 个元素时，间隔可缩短至 40ms，避免最后一个出现太晚

---

## 五、层次化延迟

页面内不同层级的区块用不同延迟，制造「从上到下依次出现」的节奏：

```css
/* 标题/页头：最先出现 */
.page-head  { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }

/* 主内容：稍后 */
.main-block { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }

/* 底部操作区：最后 */
.action-bar { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.18s both; }
```

---

## 六、Hover 微交互

```css
.card {
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.card:hover {
  transform: scale(1.05);        /* 或 translateY(-2px) */
  box-shadow: 0 4px 16px rgba(0,0,0,0.12);
}
```

**要点：**
- `transition` 写在元素本身（非 `:hover`），保证 hover 进出都有过渡
- duration 0.15–0.2s，太长显迟钝
- scale 幅度：卡片用 1.02–1.05，小图标用 1.1–1.2
- 放大元素需加 `z-index` 防止被相邻元素遮挡

---

## 七、Vue Transition 页面切换

在 Vue 3 中用 `<Transition>` 实现路由/面板切换过渡：

```vue
<Transition name="page" mode="out-in">
  <div :key="activeMenu" class="page-slot">
    <!-- 子面板内容 -->
  </div>
</Transition>
```

```css
.page-enter-active {
  transition: opacity 0.32s cubic-bezier(0.22,1,0.36,1),
              transform 0.32s cubic-bezier(0.22,1,0.36,1);
}
.page-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}
.page-enter-from { opacity: 0; transform: translateY(12px); }
.page-leave-to   { opacity: 0; transform: translateY(-8px); }
```

**关键点：**
- `mode="out-in"`：旧页面完全退出后再显示新页面，避免内容重叠
- `:key="activeMenu"`：key 变化触发 Transition 重新执行
- 离开方向向上（`-8px`），进入方向向下（`+12px`），符合「旧内容退场、新内容登场」的自然感
- 进入时间 > 离开时间：退出要快（0.18s），进入可以慢一点（0.32s）

---

## 八、列表动效（TransitionGroup）

```vue
<TransitionGroup name="list" tag="div">
  <div v-for="item in items" :key="item.id">...</div>
</TransitionGroup>
```

```css
.list-enter-active { transition: opacity 0.25s ease, transform 0.25s ease; }
.list-leave-active { transition: opacity 0.2s ease, transform 0.2s ease; }
.list-enter-from   { opacity: 0; transform: translateY(-8px); }
.list-leave-to     { opacity: 0; transform: translateY(-8px); }
```

---

## 九、完整示例

```css
/* 1. 定义 keyframe */
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* 2. 页面各层次 */
.page-head  { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.table-wrap { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.action-bar { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) 0.18s both; }

/* 3. 多卡片错落 */
.stat-card  { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both; }
.stat-card:nth-child(1) { animation-delay: 0.05s; }
.stat-card:nth-child(2) { animation-delay: 0.12s; }
.stat-card:nth-child(3) { animation-delay: 0.19s; }

/* 4. Hover 微交互 */
.stat-card {
  transition: border-color 0.15s ease, transform 0.15s ease;
}
.stat-card:hover {
  transform: translateY(-2px);
  border-color: var(--text-muted);
}
```

---

## 十、注意事项

1. **不要对 `height: auto` 的元素直接做 transition**，会有跳动，改用 max-height 或包裹层
2. **`overflow: hidden` 会裁切 scale 动效**，放大的元素需要父容器 `overflow: visible`
3. **同一元素上 animation 和 transition 不冲突**，入场用 animation，交互用 transition
4. **scoped style 下 Transition 的 CSS 类名需要用 `:deep()`** 或放在非 scoped 的 style 块中（若子组件内部元素需要过渡）
5. **减少动画时的 reflow**：尽量只动 `opacity` 和 `transform`，避免动 `width/height/margin/padding`
