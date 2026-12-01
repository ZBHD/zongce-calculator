# 院级与校级管理员后台实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 Vue 桌面端中交付可切换亮暗主题、带顶栏和可关闭标签页的院级/校级管理员后台，并用真实接口填充管理员工作台。

**Architecture:** 继续以 `Home.vue` 作为角色路由承载和权限边界，只对 `school_admin` / `college_admin` 加管理员专用结构。新建共享 `AdminDashboard.vue` 聚合现有接口并通过 props 区分全校/本学院；已有审核、用户、指标、学期、学院、公告、导入历史和模板组件不迁移、不复制后端权限。

**Tech Stack:** Vue 3 Composition API、Vue Router 4、Axios、Element Plus icons、Vite。

**Spec:** `docs/superpowers/specs/2026-09-08-admin-workbench-design.md`

## Global Constraints

- 只改变 `school_admin` / `college_admin` 桌面端；学生、班委、辅导员和移动端保持现有路由与视觉。
- 不新增后端接口、不改数据库、不绕过后端角色和学院范围限制。
- 用户列表请求遵守后端 `pageSize <= 100`，首页统计使用现有接口聚合。
- 功能图标使用 Element Plus 图标组件或 SVG，不使用 emoji/Unicode 图标。
- 控件提供 focus-visible、hover、disabled、loading、error、empty 状态；支持 `prefers-reduced-motion`。

---

### Task 1: 共享管理员工作台

**Files:**
- Create: `client/src/components/AdminDashboard.vue`
- Modify: `client/src/views/Home.vue:1-45,1060-1090`

**Interfaces:**
- `AdminDashboard` props: `{ scope: 'school' | 'college' }`
- `AdminDashboard` emits: `navigate(path: string)`
- Consumes: `/semesters/active`, `/applications?semester_id=`, `/workflow/overview?semester_id=`, `/users?page=1&pageSize=100`, `/colleges`, `/announcements/all`, `/auth/login-logs`
- Produces: `stats`, `workflowRows`, `announcements`, `recentLogs`, `retry()` used only by its own template and Home navigation callbacks.

- [ ] **Step 1: Add dashboard state and aggregation**
  - Load the active semester first, then request applications, workflow overview, users, colleges, announcements, and login logs in parallel.
  - Derive `total`, `pending`, `appealing`, `reviewed`, completion percentage, workflow stage counts, and role-aware quick-link counts without inventing data.
  - Render skeleton blocks while loading; retain last successful data on refresh failure and expose `retry()`.

- [ ] **Step 2: Build the dashboard template**
  - Add a title row with scope badge, semester, last-updated time, and refresh button.
  - Add four metric tiles with keyboard-accessible buttons that emit `/school/audit?tab=...` or `/college/audit?tab=...`.
  - Add workflow progress list, role-aware quick actions (school: colleges/users/logs; college: metrics/users/logs), announcement list, and personal login log list.
  - Add explicit empty and error states with action labels.

- [ ] **Step 3: Add scoped dashboard CSS**
  - Use admin theme tokens supplied by the parent (`--admin-*`), 8px radius maximum, dense table-friendly spacing, and semantic status colors.
  - Keep the main content scrollable and make the three-column region collapse to two columns at 1180px and one column at 860px.
  - Add reduced-motion overrides and visible keyboard focus.

- [ ] **Step 4: Wire dashboard routes**
  - Replace the `SchoolHome` / `CollegeHome` branches for `school-home` and `college-home` with `AdminDashboard` props while leaving the old components available for rollback.

### Task 2: 管理员壳层、顶栏与标签页

**Files:**
- Modify: `client/src/views/Home.vue:225-275,442-555,1238-1545`

**Interfaces:**
- `adminTabs`: reactive array persisted as `zongce-admin-tabs` in `sessionStorage`.
- `openAdminTab(path, label)`, `closeAdminTab(key)`, `restoreAdminTabs()`, `syncActiveTab()` are internal Home functions.

- [ ] **Step 1: Add role-aware admin shell class and icon metadata**
  - Apply `admin-shell` only when `isSchoolAdmin || isCollegeAdmin`.
  - Convert administrator nav icon metadata to globally registered Element Plus icon component names; leave non-admin navigation behavior intact.

- [ ] **Step 2: Add topbar and breadcrumb**
  - Render collapse, refresh, breadcrumb, scope badge, active semester label, search button, notification button, theme toggle, and user menu affordance.
  - Reuse existing `toggleTheme()` and logout behavior; do not force `document.documentElement.dark` for admin-only palette.

- [ ] **Step 3: Add tab strip behavior**
  - Keep the home tab fixed; open or activate a tab when an admin menu route is pushed; deduplicate by route path.
  - Closing the active tab navigates to the adjacent tab, with a deterministic previous-then-next fallback; clear storage on logout.
  - Restore only role-allowed paths from session storage and discard stale/unknown entries.

- [ ] **Step 4: Add collapse behavior**
  - Toggle a `sidebar-collapsed` class, preserve a tooltip/title for icon-only nav, and store the preference per role in `localStorage`.

### Task 3: 管理员视觉系统与响应式

**Files:**
- Modify: `client/src/views/Home.vue:1246-1545,2130-2700`
- Modify: `client/src/style.css:1-120` only if a global focus or reduced-motion token is needed

- [ ] **Step 1: Define local admin tokens**
  - Light: content `#f5f7fa`, panel `#ffffff`, sidebar `#202126`, text `#1f2937`, muted `#64748b`, border `#e5e7eb`, primary `#1677ff`, danger `#ef4b6c`, success `#18a058`.
  - Dark: content `#17181c`, panel `#202126`, text `#f5f7fa`, muted `#9aa1ad`, border `#2c2d33`, primary `#4f9bff`, danger `#ff6b86`, success `#42c995`.

- [ ] **Step 2: Style topbar, tabs, sidebar and content surfaces**
  - Match the reference hierarchy (248px sidebar, 56px topbar, 46px tabs) with restrained borders, no decorative gradients, and compact density.
  - Keep existing non-admin selectors unchanged or scoped under `.admin-shell`.

- [ ] **Step 3: Add responsive and accessibility details**
  - At widths below 1180px reduce content gutters; below 860px collapse sidebar by default and allow horizontal scrolling only for wide data tables.
  - Ensure icon-only controls have `aria-label` and `title`, tabs expose selected state, and focus is not obscured by fixed chrome.

### Task 4: 验证与回归

**Files:**
- Test/inspect: `client/src/views/Home.vue`, `client/src/components/AdminDashboard.vue`
- Artifacts: `.impeccable/review/desktop.png`, `.impeccable/review/narrow.png`

- [ ] **Step 1: Run static checks**
  - Run `npm run build` in `client`.
  - Run `node C:\Users\kings\.agents\skills\impeccable\scripts\detect.mjs --json client/src/views/Home.vue client/src/components/AdminDashboard.vue`.

- [ ] **Step 2: Run browser workflow checks**
  - Start the Vite dev server, log in with representative school and college admin fixtures, capture 1280x800 and 900x800 screenshots.
  - Verify dashboard cards, refresh/error state, theme toggle, menu-to-tab navigation, close-active-tab fallback, role scope label, and no cross-role route access.

- [ ] **Step 3: Run regression checks**
  - Confirm a student login still renders the existing student welcome page and mobile routes still redirect as before.
  - Run the existing frontend contract test command if available and record any pre-existing failure separately.

- [ ] **Step 4: Review and finalize**
  - Inspect both screenshots for overflow, contrast, focus visibility, and blank regions; fix mechanical issues in one batch and recapture once.

