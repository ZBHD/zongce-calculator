/**
 * 移动端「分级指标已通过后还能不能再报一条」的端到端回归。
 *
 * 复现的是张靖彤反馈的现象：学科竞赛（个人）第一条审核**通过**之后，第二条在手机上
 * 能展开、能加、能传附件，点提交却提示「没有新填写的指标」。
 * 根因不在接口，而在 MobileSubmit.vue 的提交循环里一句 `if (alreadyApproved) continue`
 * 把整个指标跳过了 —— 纯接口测试永远测不到它，必须真的点一遍界面。
 *
 * 同时守住第二个坑：已占用分值每次加载必须重新累计。旧版只在首次加载时累加，
 * 后续 load() 会把它再加一遍，5+4=9 分被算成 18 分，明明还有额度却判「已达上限」。
 *
 * 只动测试学院（college_id=2）的账号，不碰生产学院数据。
 * 前置：test5 在 2 学期下有一条已通过的 学科竞赛（个人）5 分记录。
 * 用法：node scripts/e2e-mobile-tier-resubmit.mjs
 */
import { chromium } from 'playwright'

const BASE = process.env.E2E_BASE || 'http://localhost:3000'
const STUDENT = { student_id: 'test5', password: process.env.E2E_PASSWORD || '123456' }
const METRIC_NAME = '学科竞赛（个人）'
const TIER_LABEL = '校级·第2名'   // 4 分；指标上限 10，已通过 5 分
const CAP_METRIC = '青年志愿服务活动'   // 1 分/次，上限 5 —— 用来验证「到上限也能交」
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` —— ${detail}` : ''}`)
}

async function login(page) {
  // 同一个浏览器上下文里第二次调用时，会话 cookie 还在，/login 会立刻跳走，
  // 登录框根本不出现 —— 先清掉会话再登，脚本才能分阶段复用同一个 page。
  await page.context().clearCookies()
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.clear()).catch(() => {})
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.fill('input[placeholder="请输入学号"]', STUDENT.student_id)
  await page.fill('input[placeholder="请输入密码"]', STUDENT.password)
  await page.click('button.login-btn')
  await page.waitForURL(/\/m\/|student/, { timeout: 20000 })
}

/** 展开某个分级指标并返回它的卡片元素。移动端是 L1 → L2 → 指标 三级手风琴。 */
async function expandMetric(page, name, { l1 = '学习成绩', l2 = '专业技能', tiered = false } = {}) {
  const head = page.locator('.msub-l1-head').filter({ hasText: l1 }).first()
  await head.waitFor({ timeout: 15000 })
  if (!(await head.locator('xpath=..').locator('.msub-l1-body').isVisible().catch(() => false))) await head.click()
  const head2 = page.locator('.msub-l2-head').filter({ hasText: l2 }).first()
  await head2.waitFor({ timeout: 10000 })
  if (!(await head2.locator('xpath=..').locator('.msub-metrics').isVisible().catch(() => false))) await head2.click()

  const row = page.locator('.msub-check-row')
    .filter({ has: page.locator('.msub-metric-name', { hasText: name }) }).first()
  await row.waitFor({ timeout: 15000 })
  const card = row.locator('xpath=..')
  // 只有分级指标需要展开，而且 .msub-tier-list 是 v-if 渲染的 —— 展开前它根本不在
  // DOM 里，不能拿它判断「这是不是分级指标」。对固定分指标点这一行会把它勾上，
  // 后面再点一次又取消（踩过这个坑），所以由调用方显式声明。
  if (tiered) {
    const list = card.locator('.msub-tier-list')
    if (!(await list.isVisible().catch(() => false))) await row.click()
    await list.waitFor({ state: 'visible', timeout: 5000 })
  }
  return card
}

const tierItem = (card, page, label) => card.locator('.msub-tier-item')
  .filter({ has: page.locator('.msub-tier-label', { hasText: label }) }).first()

/**
 * 到上限之后仍然能填、能交 —— 只是不计分。
 *
 * 用户口径：上限是「不再累加」，不是「不让报」。旧实现把 atCap 挂在 :disabled 上、
 * 让点「+」直接 return，学生按不动按钮，会以为报不进去而漏报手里真实的成果。
 * 这一阶段先用 5 次把「青年志愿服务活动」（1 分/次，上限 5）顶到上限，再验证：
 * 勾选框能点、能上传、能提交，并且行内明确写着「超出部分不计分」。
 */
async function capPhase(page) {
  console.log(`\n== 移动端：到上限仍可填报与提交（${CAP_METRIC}）==`)
  await login(page)
  await page.goto(`${BASE}/m/submit`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.msub-l1-head', { timeout: 20000 })

  const card = await expandMetric(page, CAP_METRIC, { l1: '体美劳素质', l2: '体美劳实践' })
  await card.locator('.msub-metric-check').click()
  const plus = card.locator('.msub-count-btn').last()
  for (let i = 1; i < 5; i++) await plus.click()
  check('复选框可勾选、数量能加到上限', (await card.locator('.msub-count-num').innerText()).trim() === '5')

  // 顶到上限这一刻，接着再加一次：必须仍然可点（旧版此处按钮是 disabled）
  check('到上限后「+」仍然是可点状态', await plus.isEnabled())
  await plus.click()
  await page.waitForTimeout(400)
  check('越界只提示、不拦截', (await card.locator('.msub-count-num').innerText()).trim() === '6')
  const hint = await card.locator('.msub-cap-hint').innerText().catch(() => '')
  check('越界提示写明超出部分不计分', /不计分/.test(hint), hint)
  await card.locator('.msub-count-btn').first().click()   // 回到 5
  await page.waitForTimeout(300)

  // 上传佐证后提交 —— 旧版在这里会被「已达上限」整条拦下
  await card.locator('.msub-upload-row input[type=file]').first()
    .setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: PNG })
  await page.waitForTimeout(2500)
  check('到上限仍可上传佐证', (await card.locator('.msub-upload-file').count()) >= 1)

  await page.locator('button').filter({ hasText: '提交申报' }).last().click()
  const toast = await waitSubmitToast(page)
  check('到上限仍能提交（成功落库）', /成功提交\s*\d+\s*条申报/.test(toast), toast)

  // 刷新后：已达上限，但依然允许继续填、继续交
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.msub-l1-head', { timeout: 20000 })
  const card2 = await expandMetric(page, CAP_METRIC, { l1: '体美劳素质', l2: '体美劳实践' })
  const blocked = await card2.locator('.msub-metric-check').evaluate(
    el => getComputedStyle(el).pointerEvents === 'none'
  ).catch(() => false)
  check('已达上限后复选框仍可交互', !blocked)
  await card2.locator('.msub-metric-check').click()
  await page.waitForTimeout(400)
  const hint2 = await card2.locator('.msub-cap-hint').innerText().catch(() => '')
  check('刷新后提示仍为「仍可继续填报」而不是「不能报」',
    /仍可继续填报|不计分/.test(hint2), hint2)
}

/**
 * 桌面端同场景。桌面端没有那句整指标 continue，但**已占用分值的重复累加**是
 * 两端共用的缺陷（5+4=9 被算成 18，明明有额度却判「已达上限」），一并守住。
 */
async function desktopPhase(page) {
  console.log(`\n== 桌面端分级指标复报（${METRIC_NAME}）==`)
  await login(page)
  await page.goto(`${BASE}/student/submission`, { waitUntil: 'domcontentloaded' })

  const header = page.locator('.metric-row.tiered-header')
    .filter({ has: page.locator('.metric-name', { hasText: METRIC_NAME }) }).first()
  await header.waitFor({ timeout: 20000 })
  // 展开面板是表头的下一个兄弟节点（同一 l2 下有多个指标，不能用父节点再 .locator 定位）
  const panel = header.locator('xpath=following-sibling::div[contains(@class,"tiered-panel")][1]')
  if (!(await panel.isVisible().catch(() => false))) await header.click()
  await panel.waitFor({ state: 'visible', timeout: 5000 })
  check('桌面端已通过的项目仍能展开', true)

  await panel.locator('.tiered-option').filter({ hasText: TIER_LABEL }).first().click()
  const awards = panel.locator('.tiered-upload')
  await page.waitForTimeout(600)
  const newAward = awards.last()
  check('桌面端已通过之后仍能新增第二个奖项', (await awards.count()) >= 1)

  const fileInput = newAward.locator('input[type=file]').first()
  if (await fileInput.count()) {
    await fileInput.setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: PNG })
    await page.waitForTimeout(2500)
  }
  await page.locator('button.submit-btn').click()
  const toast = await waitSubmitToast(page)
  check('桌面端提交成功（不再出现「请至少选择一项」）', /成功提交\s*\d+/.test(toast), toast)

  // 刷新后额度不能被重复累加
  await page.reload({ waitUntil: 'domcontentloaded' })
  await header.waitFor({ timeout: 20000 })
  await page.waitForTimeout(1500)
  const txt = await page.locator('body').innerText()
  const blocked = txt.match(/「[^」]+」已占用\s*[\d.]+\s*分，达到[\s\S]{0,30}上限/)
  check('桌面端刷新后额度没有翻倍', !blocked, blocked?.[0] || '')

  // 收尾：撤回本轮新增，脚本可重复运行。
  // 必须每轮重新取一次 locator —— 删掉一条就重渲染，之前拿到的元素句柄会失效，
  // 对失效句柄 click 会一直等到超时（本轮就是这么假失败的）。
  if (!(await panel.isVisible().catch(() => false))) await header.click()
  for (let i = 0; i < 10 && (await panel.locator('.remove-award-btn').count()) > 0; i++) {
    await panel.locator('.remove-award-btn').first().click({ timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(300)
  }
  for (let i = 0; i < 10 && (await panel.locator('.revoke-btn').count()) > 0; i++) {
    await panel.locator('.revoke-btn').first().click({ timeout: 5000 }).catch(() => {})
    await page.locator('.el-message-box__btns button').filter({ hasText: /确认|撤/ }).last().click({ timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(2000)
  }
}

/**
 * 等提交结果的那条 toast。
 * 不能用 querySelector('.el-message') 取第一条 —— 提示是堆叠的，前一条（例如
 * 「超出上限不计分」的提醒、上传成功的提示）还挂在 DOM 上，会取错。
 */
const waitSubmitToast = (page) => page.waitForFunction(
  () => {
    const texts = [...document.querySelectorAll('.el-message')].map(e => e.textContent.trim())
    return texts.find(t => /成功提交|提交失败|没有新填写|请至少选择|缺少证明材料|已提交 \d+ 条/.test(t)) || false
  },
  null, { timeout: 25000 }
).then(h => h.jsonValue()).catch(() => '')

const main = async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: 420, height: 900 },
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 10; Redmi K20 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
  })

  try {
    console.log(`\n== 移动端分级指标复报（${METRIC_NAME}）==`)
    await login(page)
    await page.goto(`${BASE}/m/submit`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector(".msub-l1-head", { timeout: 20000 })

    // ── 1. 已通过的项目仍然可以展开 ─────────────────────────────────
    const card = await expandMetric(page, METRIC_NAME, { tiered: true })
    const approvedRows = await card.locator('.msub-tier-award', { hasText: '已提交' }).count()
    check('已通过的分级指标仍能展开，已通过条目可见', approvedRows >= 1, `已提交行 ${approvedRows}`)

    // ── 2. 再加一条 ────────────────────────────────────────────────
    await tierItem(card, page, TIER_LABEL).locator('.msub-tier-add').click()
    const newAward = card.locator('.msub-tier-award', { hasText: '本次填报' }).last()
    await newAward.waitFor({ timeout: 5000 })
    check('已通过之后仍能新增第二个奖项', true)

    // ── 3. 上传佐证（真实调用 /api/upload） ─────────────────────────
    await newAward.locator('input[type=file]').first()
      .setInputFiles({ name: 'proof.png', mimeType: 'image/png', buffer: PNG })
    const uploadLabel = newAward.locator('.msub-tier-upload').first()
    await page.waitForFunction(
      (el) => /已传 \d+ 份/.test(el.textContent || ''), await uploadLabel.elementHandle(), { timeout: 20000 }
    ).catch(() => {})
    check('第二个奖项可以上传佐证', /已传 \d+ 份/.test(await uploadLabel.innerText()))

    // ── 4. 提交 —— 旧版正是在这一步弹「没有新填写的指标」 ────────────
    await page.locator('button').filter({ hasText: '提交申报' }).last().click()
    const toast = await waitSubmitToast(page)
    check('提交时不再提示「没有新填写的指标」', !/没有新填写的指标/.test(toast))
    check('提交给出了成功反馈', /成功提交\s*\d+\s*条申报/.test(toast), toast)

    // ── 5. 刷新后：新条目已落库，且额度没被算重 ─────────────────────
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector(".msub-l1-head", { timeout: 20000 })
    const card2 = await expandMetric(page, METRIC_NAME, { tiered: true })
    const approvedAfter = await card2.locator('.msub-tier-award', { hasText: '已提交' }).count()
    check('刷新后新提交的奖项已落库（累计 2 条）', approvedAfter >= approvedRows + 1,
      `已提交行 ${approvedRows} → ${approvedAfter}`)

    await tierItem(card2, page, TIER_LABEL).locator('.msub-tier-add').click()
    await page.waitForTimeout(600)
    const afterReload = await page.locator('body').innerText()
    const blocked = afterReload.match(/「[^」]+」已占用\s*[\d.]+\s*分，达到[\s\S]{0,30}上限/)
    check('刷新后仍能继续填报（已占用分值没有翻倍）', !blocked, blocked?.[0] || '')

    // ── 收尾：撤掉本轮新增，脚本可重复运行（同样要每轮重新取 locator）────
    for (let i = 0; i < 10 && (await card2.locator('.msub-tier-award', { hasText: '本次填报' }).count()) > 0; i++) {
      await card2.locator('.msub-tier-award', { hasText: '本次填报' }).first()
        .locator('.msub-tier-del').click({ timeout: 5000 }).catch(() => {})
      await page.waitForTimeout(300)
    }
    await card2.locator('.msub-tier-award', { hasText: '已提交' }).last()
      .locator('.msub-tier-del').click({ timeout: 5000 })
    await page.locator('.el-message-box__btns button').filter({ hasText: '确认撤回' }).click({ timeout: 5000 })
    await page.waitForTimeout(2500)

    // ── 到上限仍可填报与提交 ───────────────────────────────────────
    await capPhase(page)

    // ── 桌面端同场景 ───────────────────────────────────────────────
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await desktopPhase(desktop)
    await desktop.close()
  } catch (e) {
    check('脚本执行', false, e.message.split('\n')[0])
    await page.screenshot({ path: 'scripts/_e2e-failure.png', fullPage: true }).catch(() => {})
  } finally {
    await browser.close()
  }

  const failed = results.filter(r => !r.ok)
  console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`)
  if (failed.length) {
    console.log('失败项：')
    failed.forEach(f => console.log(`  ✗ ${f.name} ${f.detail}`))
    process.exit(1)
  }
}

main()
