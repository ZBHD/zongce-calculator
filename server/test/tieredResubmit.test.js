/**
 * 「已通过/已提交就整条跳过」的回归防线。
 *
 * 这是本项目复发次数最多的一类缺陷。计分办法规定的是**分值上限**（「上限达到 X 分
 * 不再累加」），不是「报过一条就锁死」；一次性证书与单选干部才是「报过即止」。
 * 但这条判断曾经散落在六七个地方（提交循环、显示条件、计数 computed、草稿恢复、
 * 展开开关），每修好一处就暴露出下一处，学生看到的现象也各不相同：
 *
 *   · 某学生  —— 两个学科竞赛（个人）奖项只落库了一条（内容比对幂等吞掉的，已移除）；
 *   · 张靖彤  —— 第一条审核通过后，第二条能展开、能加、能传附件，
 *                 点提交却提示「没有新填写的指标」（移动端整指标 continue 挡掉的）；
 *   · 张靖彤  —— 填好、传完附件，刷新一下内容全没了（草稿恢复整条跳过）。
 *
 * 唯一正确的口径是同一个谓词 canAddMore()，两端各留一份实现必然会漂移，
 * 所以这里的断言同时覆盖桌面端与移动端。
 */
const fs = require('fs');
const path = require('path');

const read = (p) => fs.readFileSync(path.resolve(__dirname, '../..', p), 'utf8');

const DESKTOP = 'client/src/views/Submission.vue';
const MOBILE = 'client/src/components/mobile/MobileSubmit.vue';

describe('分级指标：一条通过之后仍能继续申报', () => {
  test('移动端提交循环不再按「已通过」跳过整个指标', () => {
    const src = read(MOBILE);
    // 这一句就是「张靖彤点了提交却说没有新填写的指标」的直接原因
    expect(src).not.toMatch(/if \(alreadyApproved\) continue/);
    expect(src).not.toMatch(/if \(submittedMetricIds\.value\.has\(m\.id\)\) continue/);
  });

  test('两个端的提交循环都按每条奖项的 appId 排除已提交项', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      expect(src).toMatch(/if \(award\.appId\) continue/);
    }
  });

  test('移动端分级分支保留「已达上限才整指标跳过」的兜底', () => {
    expect(read(MOBILE)).toMatch(/score_type === 'tiered'\)[\s\S]{0,400}?if \(!canAddMore\(m\)\) continue/);
  });

  test('canAddMore 在两端存在且口径一致（只有一次性/单选举报过即止）', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      expect(src).toMatch(/function canAddMore\(m\)/);
      expect(src).toMatch(/if \(!isReportOnce\(m\)\) return true/);
      // 上限不允许出现在「能不能报」的判断里 —— 它只决定计不计分。
      const body = src.slice(src.indexOf('function canAddMore'));
      expect(body.slice(0, body.indexOf('\n}'))).not.toMatch(/max_score/);
    }
  });
});

describe('分值上限只提示，不拦截填报与提交', () => {
  // 用户口径：哪怕到上限了也能交，就是不计分。上限是「不再累加」，不是「不让报」。
  // 曾经的实现把 atCap / isAtCap 挂在 :disabled 上、让 bumpCount 直接 return，
  // 学生的体感是「按钮按不动了」，会以为报不进去而漏报。
  test('次数「+」按钮不再因上限被禁用', () => {
    expect(read(DESKTOP)).not.toMatch(/:disabled="isAtCap\(m\)"/);
    expect(read(DESKTOP)).not.toMatch(/:disabled="isGroupAtCap\(/);
    expect(read(MOBILE)).not.toMatch(/:disabled="[^"]*atCap\(/);
  });

  test('点「+」到上限时只是提示，不会 return 掉', () => {
    const desktop = read(DESKTOP);
    for (const name of ['handlePlusClick', 'handleGroupPlusClick']) {
      const body = desktop.slice(desktop.indexOf(`function ${name}`));
      const fn = body.slice(0, body.indexOf('\n}'));
      expect(fn).not.toMatch(/已达到「\$\{m\.name\}」的分数上限/);
      expect(fn).not.toMatch(/return\s*\}/);
    }
    const mobile = read(MOBILE);
    const bump = mobile.slice(mobile.indexOf('function bumpCount'));
    expect(bump.slice(0, bump.indexOf('\n}'))).not.toMatch(/已达到「\$\{m\.name\}」的分数上限/);
  });

  test('分级指标加奖项时不再因上限被拦下', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      const add = src.slice(src.indexOf('function addTierAward'));
      const fn = add.slice(0, add.indexOf('\n}'));
      expect(fn).not.toMatch(/if \(!canAddMore\(m\)\)\s*\{/);
    }
  });

  test('提示文案明说「仍可继续填报 / 仍可正常提交」', () => {
    const limits = fs.readFileSync(
      path.resolve(__dirname, '../../client/src/utils/scoreLimits.js'), 'utf8'
    );
    expect(limits).toMatch(/仍可继续填报，超出部分不计分/);
    expect(limits).toMatch(/仍可正常提交/);
    expect(limits).toMatch(/export function isReportOnce/);
  });
});

describe('已占用分值：每次加载都必须重新累计', () => {
  test('两个端在累加前都清零 usedScoreByMetric', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      const resets = src.match(/usedScoreByMetric\.value = \{\}/g) || [];
      // 桌面端两处（load + 提交后原地刷新）、移动端一处（load）
      expect(resets.length).toBeGreaterThanOrEqual(file === DESKTOP ? 2 : 1);
      // 清零必须出现在累加之前
      expect(src.indexOf('usedScoreByMetric.value = {}'))
        .toBeLessThan(src.indexOf('usedScoreByMetric.value[app.metric_id]'));
    }
  });
});

describe('草稿恢复：不因「已通过」丢掉尚未提交的内容', () => {
  test('移动端草稿恢复用 canAddMore 判定，而不是 submitted/approved 集合', () => {
    const src = read(MOBILE);
    expect(src).toMatch(/function restoreDraft/);
    const body = src.slice(src.indexOf('function restoreDraft'));
    expect(body).toMatch(/if \(!metric \|\| !canAddMore\(metric\)\) continue/);
    expect(body).not.toMatch(/if \(submittedMetricIds\.value\.has\(id\) \|\| approvedMetricIds\.value\.has\(id\)\) continue/);
  });

  test('桌面端草稿恢复不再按 approvedMetricIds 整条跳过', () => {
    const src = read(DESKTOP);
    expect(src).not.toMatch(/!approvedMetricIds\.value\.has\(Number\(k\)\)\) Object\.assign/);
    expect(src).toMatch(/const metric = findMetric\(k\)/);
    expect(src).toMatch(/if \(!canAddMore\(metric\)\) continue/);
  });

  test('草稿里的奖项是逐条并入，不能整体覆盖已提交的条目', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      expect(src).not.toMatch(/cur\.awards = saved\.awards\.filter/);
      expect(src).not.toMatch(/Object\.assign\(formState\.value\[k\], v\)/);
    }
  });
});

describe('课程平均分留空：只跳过该项，不阻断整份申报', () => {
  // 桌面端原先是 `ElMessage.warning(...); return` —— 学生只想补报一个竞赛，
  // 因为没填课程平均分，点提交只弹一句「请输入 0–100 之间的有效分数」，
  // 其余勾选的项一个都交不上去。空值和非法值是两回事，必须区别对待。
  test('两端都在空值时 continue 而不是 return', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      expect(src).toMatch(/if \(!rawAvg\) \{ emptyFormula\.push\(m\.name\); continue \}/);
      expect(src).not.toMatch(/isNaN\(avg\) \|\| avg < 0 \|\| avg > 100\)[\s\S]{0,120}?return/);
    }
  });

  test('两端都把留空项收集起来给出提示', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      expect(src).toMatch(/const emptyFormula = \[\]/);
      expect(src).toMatch(/未填写「\$\{emptyFormula\.join\('、'\)\}」/);
    }
  });

  test('非法值（非空但越界/非数字）仍然拦下，避免算出错误分值', () => {
    for (const file of [DESKTOP, MOBILE]) {
      const src = read(file);
      const at = src.indexOf('Number.isFinite(avg)');
      expect(at).toBeGreaterThan(-1);
      const branch = src.slice(at, at + 300);
      expect(branch).toMatch(/请输入 0–100 之间的有效分数/);
      expect(branch).toMatch(/return/);
    }
  });
});
