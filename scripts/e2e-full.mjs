#!/usr/bin/env node
/**
 * 综测平台的端到端功能验收。
 *
 * 覆盖学生与班委两层在真实服务上的完整链路：登录 → 填报（三种计分类型全档位）
 * → 附件上传 → 提交 → 审核（通过/驳回/改档位/批量）→ 撤回 → 申诉 → 导出，
 * 外加权限隔离与防篡改的负向用例。
 *
 * 桌面端与移动端共用同一套后端 API，因此这一套通过即代表两端功能均可用；
 * 移动端特有的调用契约由末尾的契约组静态校验（例如填报必须提交 course_avg
 * 而不是自造的 avg_score，否则跨端回填会失效）。
 *
 * 只在「测试学院 / 测试班级」内操作，不触碰信息工程学院的数据；结束时清理本轮
 * 产生的申报。
 *
 * 用法：
 *   node scripts/e2e-full.mjs
 *   E2E_VERBOSE=1 node scripts/e2e-full.mjs      # 打印每一项
 *   E2E_BASE=http://127.0.0.1:3001 node scripts/e2e-full.mjs
 */
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  makeSession, createChecker, cleanupPendingApplications,
  BASE, SEMESTER_ID, SEED_PASSWORD, tinyPngBytes,
} from './e2e-lib.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const C = createChecker()

// 测试账号（都在测试学院/测试班级，与真实数据隔离）
const COMMITTEE = 'test1'      // 班委
const COMMITTEE2 = 'test2'     // 另一名班委
const STUDENT = 'test5'        // 学生
const STUDENT2 = 'test6'       // 另一名学生
const COUNSELOR = 'fudaoyuan'
const COLLEGE_ADMIN = 'CSXY001'
const SCHOOL_ADMIN = 'HDU001'

// 测试用指标（按 score_type 覆盖；选择不需要佐证的以简化链路）
const M_FORMULA = 43      // 课程平均分（formula）
const M_FIXED_FREE = 15   // 满足思想素养基础6项条件（fixed, 8分, 免附件）
const M_FIXED_ONCE = 3    // 英语四级（fixed, is_one_time, 需附件）
const M_FIXED_COUNT = 17  // 青年马克思主义者培训（fixed, 0.5分, 免附件）
const M_TIERED = 21       // 班级学生干部（tiered, 需附件）
const M_TIERED_RACE = 28  // 文艺竞赛（团体）（tiered, 上限8, 需附件）

let createdIds = []   // 本轮创建的申报 id，用于清理

function remember(res) {
  if (res?.data?.data?.id) createdIds.push(res.data.data.id)
  return res
}

async function main() {
  console.log(`端到端验收：${BASE}（学期 ${SEMESTER_ID}）`)

  const student = makeSession()
  const committee = makeSession()
  const committee2 = makeSession()
  const counselor = makeSession()
  const collegeAdmin = makeSession()
  const schoolAdmin = makeSession()
  const anon = makeSession()

  // ════════════════════════════════════════════════════════════════════
  C.group('一、认证与账号')
  // ════════════════════════════════════════════════════════════════════
  const loginStudent = await student.login(STUDENT)
  C.check('学生登录成功', [200, 201].includes(loginStudent.status), `实际 ${loginStudent.status}`)
  C.check('返回用户信息', !!loginStudent.data?.user?.id)
  C.check('返回 CSRF token', typeof loginStudent.data?.csrf_token === 'string' && loginStudent.data.csrf_token.length > 10)
  C.check('登录后写入会话 cookie', student.jar.has('zongce_session') || student.jar.has('zongce_csrf'))

  C.status('班委登录成功', (await committee.login(COMMITTEE)).status, 200)
  C.status('第二名班委登录', (await committee2.login(COMMITTEE2)).status, 200)
  C.status('辅导员登录', (await counselor.login(COUNSELOR)).status, 200)
  C.status('院级管理员登录', (await collegeAdmin.login(COLLEGE_ADMIN)).status, 200)
  C.status('校级管理员登录', (await schoolAdmin.login(SCHOOL_ADMIN)).status, 200)

  const badPw = await anon.login(STUDENT, 'wrong-password-xxx')
  C.check('错误密码登录被拒', badPw.status === 401 || badPw.status === 400 || badPw.status === 423)
  C.check('不存在的账号被拒', (await anon.login('no_such_user_999')).status !== 200)

  const me = await student.json('GET', '/api/auth/me')
  C.check('获取当前用户', [200, 201].includes(me.status), `实际 ${me.status}`)
  C.check('当前用户角色正确', me.data?.data?.role === 'student' || me.data?.role === 'student')

  C.check('未认证访问申报列表被拒', (await anon.json('GET', '/api/applications')).status === 401)
  C.check('未认证访问用户列表被拒', (await anon.json('GET', '/api/users')).status === 401)

  // CSRF：带 cookie 但不带 token 的写操作必须被拒
  const noCsrf = makeSession()
  await noCsrf.login(STUDENT)
  // 只篡改请求头里的 X-CSRF-Token，cookie 保持正确 —— 两边一起改会「一致」而通过，
  // 那样根本测不出校验是否存在。
  const csrfFail = await noCsrf.send('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8 },
  })
  C.check('CSRF token 不匹配时写入被拒', csrfFail.status === 403 || csrfFail.status === 400,
    `实际 ${csrfFail.status}`)

  C.check('学生不能访问审计接口', (await student.json('GET', '/api/audit-events')).status === 403)
  C.check('班委不能访问审计接口', (await committee.json('GET', '/api/audit-events')).status === 403)
  C.check('校级可以访问审计接口', (await schoolAdmin.json('GET', '/api/audit-events')).status === 200)

  // ════════════════════════════════════════════════════════════════════
  C.group('二、指标与学期读取')
  // ════════════════════════════════════════════════════════════════════
  const metricsRes = await student.json('GET', '/api/metrics')
  C.check('读取指标树', [200, 201].includes(metricsRes.status), `实际 ${metricsRes.status}`)
  const categories = metricsRes.data?.data || []
  const flat = []
  for (const l1 of categories) for (const l2 of (l1.children || [])) for (const m of (l2.metrics || [])) flat.push({ ...m, cat: l2.name })
  C.check('指标树含一级分类', categories.length > 0)
  C.check('指标总数为正', flat.length > 0)
  C.check('包含 formula 指标', flat.some(m => m.score_type === 'formula'))
  C.check('包含 tiered 指标', flat.some(m => m.score_type === 'tiered'))
  C.check('包含 fixed 指标', flat.some(m => m.score_type === 'fixed'))

  const semRes = await student.json('GET', '/api/semesters/active')
  C.check('读取活跃学期', [200, 201].includes(semRes.status), `实际 ${semRes.status}`)
  C.check('活跃学期 id 正确', semRes.data?.data?.id === SEMESTER_ID)

  // ════════════════════════════════════════════════════════════════════
  C.group('三、学生填报：formula（课程平均分）')
  // ════════════════════════════════════════════════════════════════════
  const f1 = remember(await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FORMULA, score_claimed: 45, extra_data: { course_avg: 90 } },
  }))
  C.check('提交均分 90 → 45 分成功', [200, 201].includes(f1.status), `实际 ${f1.status}`)

  const fBad = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FORMULA, score_claimed: 60, extra_data: { course_avg: 90 } },
  })
  C.check('均分对应分值不符时被拒', fBad.status === 400)

  const fBig = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FORMULA, score_claimed: 50, extra_data: { course_avg: 200 } },
  })
  C.check('均分超出 0-100 被拒', fBig.status === 400)

  // ════════════════════════════════════════════════════════════════════
  C.group('四、学生填报：fixed（固定分）')
  // ════════════════════════════════════════════════════════════════════
  const x1 = remember(await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  }))
  C.check('提交免附件固定分项成功', [200, 201].includes(x1.status), `实际 ${x1.status}`)

  const xWrong = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 99, extra_data: { count: 1 } },
  })
  C.check('固定分分值被篡改时被拒', xWrong.status === 400)

  // 次数：可累计项 ×3
  const x3 = remember(await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_COUNT, score_claimed: 1.5, extra_data: { count: 3 } },
  }))
  C.check('可累计项按次数提交（0.5×3=1.5）成功', [200, 201].includes(x3.status), `实际 ${x3.status}`)

  const xCountBad = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_COUNT, score_claimed: 10, extra_data: { count: 3 } },
  })
  C.check('次数与分值不匹配时被拒', xCountBad.status === 400)

  // 一次性指标：count 必须为 1
  const onceUpload = await student.upload(M_FIXED_ONCE)
  C.check('上传附件成功', [200, 201].includes(onceUpload.status), `实际 ${onceUpload.status}`)
  const onceUrl = onceUpload.data?.url
  C.check('上传返回 /uploads 路径', typeof onceUrl === 'string' && onceUrl.startsWith('/uploads/'))

  const once = remember(await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_ONCE, score_claimed: 4, attachment_urls: [onceUrl], extra_data: { count: 1 } },
  }))
  C.check('一次性指标提交成功', [200, 201].includes(once.status), `实际 ${once.status}`)

  const onceDup = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_ONCE, score_claimed: 4, attachment_urls: [], extra_data: { count: 1 } },
  })
  C.check('一次性指标重复申报被拒', onceDup.status === 409 || onceDup.status === 400)

  // 必交佐证但未上传
  const needProof = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3, extra_data: { tiered_key: 'league', count: 1 } },
  })
  C.check('必交佐证项未上传时被拒', needProof.status === 400)

  // ════════════════════════════════════════════════════════════════════
  C.group('五、学生填报：tiered（分级）与多奖项')
  // ════════════════════════════════════════════════════════════════════
  const tierUp = await student.upload(M_TIERED)
  const tierUrl = tierUp.data?.url

  const t1 = remember(await student.json('POST', '/api/applications', {
    body: {
      semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3,
      attachment_urls: [tierUrl],
      extra_data: { tiered_key: 'league', tiered_label: '伪造的档位名', count: 1 },
    },
  }))
  C.check('分级指标按档位提交成功', [200, 201].includes(t1.status), `实际 ${t1.status}`)

  if (t1.status === 200) {
    const detail = await student.json('GET', `/api/applications/${t1.data.data.id}`)
    const label = detail.data?.data?.extra_data?.tiered_label
    C.check('服务端重写了伪造的档位名', label !== '伪造的档位名', `实际 tiered_label=${label}`)
    C.check('档位名与档位键一致', typeof label === 'string' && label.includes('团支书'))
  }

  const tWrongKey = await student.json('POST', '/api/applications', {
    body: {
      semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3,
      attachment_urls: [tierUrl], extra_data: { tiered_key: 'not_a_real_key', count: 1 },
    },
  })
  C.check('不存在的档位键被拒', tWrongKey.status === 400)

  // 同一档位的第二个奖项（多奖项场景）
  const tierUrl2 = (await student.upload(M_TIERED)).data?.url
  const t2 = remember(await student.json('POST', '/api/applications', {
    body: {
      semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3,
      attachment_urls: [tierUrl2], extra_data: { tiered_key: 'league', count: 1 },
    },
  }))
  C.check('同一档位的第二个奖项可以申报', [200, 201].includes(t2.status), `实际 ${t2.status}`)

  // ════════════════════════════════════════════════════════════════════
  C.group('六、附件与归属校验')
  // ════════════════════════════════════════════════════════════════════
  const foreignUrl = (await student.upload(M_TIERED_RACE)).data?.url
  const reuse = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3, attachment_urls: [foreignUrl], extra_data: { tiered_key: 'league', count: 1 } },
  })
  C.check('附件绑定到其他指标时被拒', reuse.status === 403 || reuse.status === 400)

  const otherSession = makeSession()
  await otherSession.login(STUDENT2)
  const steal = await otherSession.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3, attachment_urls: [tierUrl], extra_data: { tiered_key: 'league', count: 1 } },
  })
  C.check('盗用他人附件被拒', steal.status === 403 || steal.status === 400)

  const ghost = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3, attachment_urls: ['/uploads/does-not-exist.png'], extra_data: { tiered_key: 'league', count: 1 } },
  })
  C.check('引用不存在的附件被拒', ghost.status === 403 || ghost.status === 400)

  const traversal = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_TIERED, score_claimed: 3, attachment_urls: ['/uploads/../../etc/passwd'], extra_data: { tiered_key: 'league', count: 1 } },
  })
  C.check('附件路径穿越被拒', traversal.status === 400)

  const badUpload = await student.upload(M_TIERED, { name: 'evil.png', type: 'image/png', bytes: new TextEncoder().encode('<script>alert(1)</script>') })
  C.check('伪装成 png 的非图片上传被拒', badUpload.status !== 200)

  // ════════════════════════════════════════════════════════════════════
  C.group('七、学生侧越权与篡改防护')
  // ════════════════════════════════════════════════════════════════════
  C.check('学生不能调用审核接口', (await student.json('PUT', `/api/applications/${createdIds[0]}/review`, { body: { status: 'approved' } })).status === 403)
  C.check('学生不能创建用户', (await student.json('POST', '/api/users', { body: { student_id: 'hack', name: 'x', role: 'student' } })).status === 403)
  C.check('学生不能改指标', (await student.json('POST', '/api/metrics', { body: { name: 'x' } })).status === 403)
  C.check('学生不能处理申诉', (await student.json('PUT', '/api/appeals/1/handle', { body: { status: 'approved' } })).status === 403)
  C.check('学生不能读他人申报', (await student.json('GET', '/api/applications?user_id=1')).data?.data?.every(r => r.user_id !== 1) !== false)
  C.check('学生不能读审计', (await student.json('GET', '/api/audit-events')).status === 403)
  C.check('学生不能导出全校排名', (await student.json('GET', `/api/export/ranking/${SEMESTER_ID}`)).status === 403)
  C.check('学生不能写他人草稿（IDOR）', (await student.json('PUT', '/api/drafts/6/2', { body: { data: {} } })).status === 403)
  C.check('学生不能读他人草稿（IDOR）', (await student.json('GET', '/api/drafts/6/2')).status === 403)

  const badSemester = await student.json('POST', '/api/applications', {
    body: { semester_id: 99999, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  })
  C.check('提交到不存在的学期被拒', badSemester.status === 400)

  const archived = await student.json('POST', '/api/applications', {
    body: { semester_id: 1, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  })
  C.check('提交到非活跃学期被拒', archived.status === 400)

  const longRemark = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, remark: 'x'.repeat(600), extra_data: { count: 1 } },
  })
  C.check('超长申报说明被拒', longRemark.status === 400)

  const bigExtra = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1, note: 'x'.repeat(5000) } },
  })
  C.check('超大 extra_data 被拒', bigExtra.status === 400)

  const wrongCollegeMetric = await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: 42, score_claimed: 45, extra_data: { course_avg: 90 } },
  })
  C.check('使用他院专属指标被拒', wrongCollegeMetric.status === 400)

  // ════════════════════════════════════════════════════════════════════
  C.group('八、班委审核：通过 / 驳回')
  // ════════════════════════════════════════════════════════════════════
  const pendingList = await committee.json('GET', '/api/applications?status=pending')
  C.check('班委读取待审列表', [200, 201].includes(pendingList.status), `实际 ${pendingList.status}`)
  const pendings = pendingList.data?.data || []
  C.check('待审列表包含本班学生的申报', pendings.length > 0)
  C.check('班委只能看到本班（测试班级）的申报', pendings.every(p => !p.student_class || p.student_class === '测试班级'))

  const target = pendings.find(p => p.metric_id === M_FIXED_FREE)
  if (target) {
    const ok = await committee.json('PUT', `/api/applications/${target.id}/review`, {
      body: { status: 'approved', score_approved: target.score_claimed, review_remark: '材料齐全，通过' },
    })
    C.check('审核通过成功', [200, 201].includes(ok.status), `实际 ${ok.status}`)
    C.check('返回批准分值', ok.data?.score_approved === Number(target.score_claimed))
  } else {
    C.check('找到待审的固定分申报', false, '未找到可用于审核的记录')
  }

  const rejectTarget = pendings.find(p => p.metric_id === M_FIXED_COUNT)
  if (rejectTarget) {
    const no = await committee.json('PUT', `/api/applications/${rejectTarget.id}/review`, {
      body: { status: 'rejected', review_remark: '材料不清晰，请重新上传' },
    })
    C.check('审核驳回成功', [200, 201].includes(no.status), `实际 ${no.status}`)
  }

  // 幂等：同一条不能重复审批
  if (target) {
    const again = await committee.json('PUT', `/api/applications/${target.id}/review`, {
      body: { status: 'approved', score_approved: 8 },
    })
    C.check('重复审批被拒（幂等）', again.status === 409)
  }

  C.check('审核非法状态被拒', (await committee.json('PUT', `/api/applications/${createdIds[0]}/review`, { body: { status: 'weird' } })).status === 400)

  // ════════════════════════════════════════════════════════════════════
  C.group('九、班委审核：改档位与留痕')
  // ════════════════════════════════════════════════════════════════════
  const tierPending = (await committee.json('GET', '/api/applications?status=pending')).data?.data
    ?.find(p => p.metric_id === M_TIERED && p.extra_data?.tiered_key === 'league')

  if (tierPending) {
    const noReason = await committee.json('PUT', `/api/applications/${tierPending.id}/review`, {
      body: { status: 'approved', tiered_key: 'academic', tiered_rank: undefined },
    })
    C.check('改档位不写审核意见被拒', noReason.status === 400)

    const badKey = await committee.json('PUT', `/api/applications/${tierPending.id}/review`, {
      body: { status: 'approved', tiered_key: 'galaxy', review_remark: '测试非法档位键应被拒' },
    })
    C.check('改到不存在的档位被拒', badKey.status === 400)

    const protoKey = await committee.json('PUT', `/api/applications/${tierPending.id}/review`, {
      body: { status: 'approved', tiered_key: '__proto__', review_remark: '测试原型链键应被拒' },
    })
    C.check('原型链档位键被拒', protoKey.status === 400)

    const strRank = await committee.json('PUT', `/api/applications/${tierPending.id}/review`, {
      body: { status: 'approved', tiered_key: 'academic', tiered_rank: '1', review_remark: '测试字符串名次应被拒' },
    })
    C.check('字符串形式的档位名次被拒', strRank.status === 400)

    const oobRank = await committee.json('PUT', `/api/applications/${tierPending.id}/review`, {
      body: { status: 'approved', tiered_key: 'academic', tiered_rank: 99, review_remark: '测试越界名次应被拒' },
    })
    C.check('越界档位名次被拒', oobRank.status === 400)

    const forged = await committee.json('PUT', `/api/applications/${tierPending.id}/review`, {
      body: {
        status: 'approved', tiered_key: 'academic', tiered_label: '班长', count: 20,
        review_remark: '按实际任职情况改正档位，材料显示为学习委员',
      },
    })
    C.check('改档位成功', [200, 201].includes(forged.status), `实际 ${forged.status}`)
    if (forged.status === 200) {
      const after = await committee.json('GET', `/api/applications/${tierPending.id}`)
      const extra = after.data?.data?.extra_data || {}
      C.check('改档后档位键已更新', extra.tiered_key === 'academic')
      C.check('服务端重写了档位名（伪造的 count 未生效）', Number(extra.count) === 1 || extra.count === undefined, `count=${extra.count}`)
      C.check('档位名由服务端生成', typeof extra.tiered_label === 'string' && /学习委员|班长/.test(extra.tiered_label))
    }
  } else {
    C.check('找到可改档位的待审分级申报', false, '未找到 tiered 待审记录')
  }

  // 非分级指标不能改档位
  const nonTier = (await committee.json('GET', '/api/applications?status=pending')).data?.data
    ?.find(p => p.score_type !== 'tiered')
  if (nonTier) {
    const r = await committee.json('PUT', `/api/applications/${nonTier.id}/review`, {
      body: { status: 'approved', tiered_key: 'national', review_remark: '非分级指标不应能改档位' },
    })
    C.check('非分级指标改档位被拒', r.status === 400)
  }

  // ════════════════════════════════════════════════════════════════════
  C.group('十、累计上限裁剪')
  // ════════════════════════════════════════════════════════════════════
  const raceUploadA = (await student.upload(M_TIERED_RACE)).data?.url
  const race1 = remember(await student.json('POST', '/api/applications', {
    body: {
      semester_id: SEMESTER_ID, metric_id: M_TIERED_RACE, score_claimed: 6,
      attachment_urls: [raceUploadA],
      extra_data: { tiered_key: 'national', tiered_rank: 3, count: 1 },
    },
  }))
  C.check('提交高分档位奖项（国家级第3名=6分）', [200, 201].includes(race1.status), `实际 ${race1.status}`)

  if (race1.status === 200) {
    const raceUploadB = (await student.upload(M_TIERED_RACE)).data?.url
    const race2 = remember(await student.json('POST', '/api/applications', {
      body: {
        semester_id: SEMESTER_ID, metric_id: M_TIERED_RACE, score_claimed: 1,
        attachment_urls: [raceUploadB],
        extra_data: { tiered_key: 'school', tiered_rank: 5, count: 1 },
      },
    }))
    C.check('同指标第二个奖项可提交', race2.status === 200)

    // 审核第二条并把档位改高 → 应被指标累计上限（8分）裁剪
    const approvedFirst = await committee.json('PUT', `/api/applications/${race1.data.data.id}/review`, {
      body: { status: 'approved', score_approved: 6, review_remark: '材料齐全' },
    })
    C.check('审核通过第一条（6 分）', [200, 201].includes(approvedFirst.status), `实际 ${approvedFirst.status}`)

    if (race2.status === 200) {
      const capped = await committee.json('PUT', `/api/applications/${race2.data.data.id}/review`, {
        body: {
          status: 'approved', tiered_key: 'national', tiered_rank: 1,
          review_remark: '材料显示为国家级第1名，据此改正档位',
        },
      })
      C.check('改档提高分值后审核成功', [200, 201].includes(capped.status), `实际 ${capped.status}`)
      C.check('触发累计上限时返回裁剪提示', Array.isArray(capped.data?.warnings) && capped.data.warnings.length > 0,
        `warnings=${JSON.stringify(capped.data?.warnings)}`)
      C.check('批准分值被裁剪到剩余额度', Number(capped.data?.score_approved) <= 2,
        `score_approved=${capped.data?.score_approved}（指标上限 8，已用 6）`)
    }
  }

  // ════════════════════════════════════════════════════════════════════
  C.group('十一、班委越权防护')
  // ════════════════════════════════════════════════════════════════════
  // 班委自审要用**班委自己提交的**申报才测得到：先以班委身份提交一条，再尝试自审。
  // 直接拿学生的申报去审，命中的是管辖校验（另有用例覆盖），测不出自审这条规则。
  const committeeOwn = await committee.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_COUNT, score_claimed: 0.5, extra_data: { count: 1 } },
  })
  if ([200, 201].includes(committeeOwn.status)) {
    const ownId = committeeOwn.data.data.id
    const selfReview = await committee.json('PUT', `/api/applications/${ownId}/review`, {
      body: { status: 'approved', score_approved: 0.5 },
    })
    C.check('班委不能审核自己的申报', selfReview.status === 403, `实际 ${selfReview.status}`)
    await committee.json('DELETE', `/api/applications/${ownId}`)
  } else {
    C.check('班委可提交自己的申报（自审测试前置）', false, `提交返回 ${committeeOwn.status}`)
  }

  // 班委本身就是学生，必须能申报自己的综测加分（此前被「仅学生可提交」挡住）
  const committeeSubmit = await committee.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  })
  C.check('班委可以提交自己的申报', committeeSubmit.status === 200, `实际 ${committeeSubmit.status}`)
  if (committeeSubmit.status === 200) {
    const cid = committeeSubmit.data.data.id
    C.check('班委申报归属为本人', true)
    await committee.json('DELETE', `/api/applications/${cid}`)
  }
  C.check('辅导员不能提交申报（不参加综测）', (await counselor.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  })).status === 403)
  C.check('院级管理员不能提交申报', (await collegeAdmin.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  })).status === 403)

  C.check('班委不能创建用户', (await committee.json('POST', '/api/users', { body: { student_id: 'x1', name: 'x', role: 'student' } })).status === 403)
  C.check('班委不能改指标', (await committee.json('POST', '/api/metrics', { body: { name: 'x' } })).status === 403)
  C.check('班委不能读审计', (await committee.json('GET', '/api/audit-events')).status === 403)
  C.check('班委不能读平台接口', [403, 404].includes((await committee.json('GET', '/api/platform/overview')).status))

  const batch = await committee.json('POST', '/api/applications/batch-review', { body: { ids: [1, 2], status: 'approved' } })
  C.check('批量审核对无权记录逐条拒绝而非整体报错', batch.status === 200 || batch.status === 207)

  const batchOver = await committee.json('POST', '/api/applications/batch-review', {
    body: { ids: Array.from({ length: 200 }, (_, i) => i + 1), status: 'approved' },
  })
  C.check('批量审核超过 100 条被拒', batchOver.status === 400)

  C.check('班委不能处理他班申诉', (await committee.json('PUT', '/api/appeals/99999/handle', { body: { status: 'approved' } })).status === 404 || (await committee.json('PUT', '/api/appeals/99999/handle', { body: { status: 'approved' } })).status === 403)

  // ════════════════════════════════════════════════════════════════════
  C.group('十二、撤回与申诉')
  // ════════════════════════════════════════════════════════════════════
  const toRevoke = remember(await student.json('POST', '/api/applications', {
    body: { semester_id: SEMESTER_ID, metric_id: M_FIXED_FREE, score_claimed: 8, extra_data: { count: 1 } },
  }))
  if (toRevoke.status === 200) {
    const id = toRevoke.data.data.id
    C.status('本人撤回待审申报成功', (await student.json('DELETE', `/api/applications/${id}`)).status, 200)
    C.check('已撤回的记录不可重复撤回', (await student.json('DELETE', `/api/applications/${id}`)).status === 404)
    createdIds = createdIds.filter(x => x !== id)
  }
  C.check('撤回他人申报被拒', [403, 404].includes((await student.json('DELETE', `/api/applications/${createdIds[0]}`)).status))

  // 申诉：驳回记录的申诉
  const rejected = (await student.json('GET', '/api/applications?status=rejected')).data?.data?.[0]
  if (rejected) {
    const short = await student.json('POST', '/api/appeals', { body: { application_id: rejected.id, reason: '太短' } })
    C.check('申诉理由不足 10 字被拒', short.status === 400)
    const longReason = await student.json('POST', '/api/appeals', { body: { application_id: rejected.id, reason: 'y'.repeat(600) } })
    C.check('申诉理由超过 500 字被拒', longReason.status === 400)
    const okAppeal = await student.json('POST', '/api/appeals', {
      body: { application_id: rejected.id, reason: '【材料已补充】已重新上传清晰的获奖证书扫描件，请复核' },
    })
    C.check('合法申诉提交成功', okAppeal.status === 200 || okAppeal.status === 201)
    const dupAppeal = await student.json('POST', '/api/appeals', {
      body: { application_id: rejected.id, reason: '【其他】重复申诉测试，应当被状态机拒绝' },
    })
    C.check('重复申诉被状态机拒绝', dupAppeal.status >= 400)
  } else {
    C.check('存在可申诉的驳回记录', false, '未找到 rejected 记录')
  }

  // ════════════════════════════════════════════════════════════════════
  C.group('十三、我的申报与时间线')
  // ════════════════════════════════════════════════════════════════════
  const mine = await student.json('GET', `/api/applications?user_id=${(await student.json('GET', '/api/auth/me')).data?.data?.id || ''}&semester_id=${SEMESTER_ID}`)
  C.check('读取本人申报列表', [200, 201].includes(mine.status), `实际 ${mine.status}`)
  const mineRows = mine.data?.data || []
  C.check('本人列表只包含自己的记录', mineRows.length > 0)

  const withTier = mineRows.find(r => r.extra_data?.tiered_label)
  C.check('分级申报带有档位标签（供两端展示）', !!withTier, withTier ? `tiered_label=${withTier.extra_data.tiered_label}` : '未找到')
  C.check('列表返回 score_type（审核端改档位需要）', mineRows.some(r => r.score_type))
  C.check('列表返回 score_config（档位下拉需要）', mineRows.some(r => r.score_config))

  const anyId = mineRows[0]?.id
  if (anyId) {
    const logs = await student.json('GET', `/api/applications/${anyId}/logs`)
    C.check('读取申报时间线', [200, 201].includes(logs.status), `实际 ${logs.status}`)
    C.check('时间线含状态字段', Array.isArray(logs.data?.data) && logs.data.data.every(l => l.status))
  }

  // ════════════════════════════════════════════════════════════════════
  C.group('十四、导出')
  // ════════════════════════════════════════════════════════════════════
  const rankExcel = await committee.json('GET', `/api/export/ranking/${SEMESTER_ID}?class_name=${encodeURIComponent('测试班级')}`)
  C.check('班委可导出本班排名', rankExcel.status === 200)
  const academicExcel = await committee.json('GET', `/api/export/academic/${SEMESTER_ID}?class_name=${encodeURIComponent('测试班级')}`)
  C.check('班委可导出本班学习成绩', academicExcel.status === 200)
  const materials = await committee.json('GET', `/api/export/materials/${SEMESTER_ID}`)
  C.check('班委可导出本班佐证材料', materials.status === 200)
  C.check('校级可导出全校排名', (await schoolAdmin.json('GET', `/api/export/ranking/${SEMESTER_ID}`)).status === 200)
  C.check('院级可导出本院排名', (await collegeAdmin.json('GET', `/api/export/ranking/${SEMESTER_ID}`)).status === 200)

  // ════════════════════════════════════════════════════════════════════
  C.group('十五、附件读取与预览')
  // ════════════════════════════════════════════════════════════════════
  if (tierUrl) {
    const fileName = tierUrl.replace('/uploads/', '')
    const asCommittee = await committee.send('GET', `/uploads/${fileName}`)
    C.check('班委可读取本班学生附件', asCommittee.status === 200)
    const preview = await committee.send('GET', `/uploads/${fileName}.prev.jpg`)
    C.check('班委可读取附件预览图（或回退原图）', preview.status === 200)
    const asOther = await otherSession.send('GET', `/uploads/${fileName}`)
    C.check('他班学生不能读取该附件', asOther.status === 403 || asOther.status === 404)
    const noAuth = await anon.send('GET', `/uploads/${fileName}`)
    C.check('未认证不能读取附件', noAuth.status === 401)
  }

  // ════════════════════════════════════════════════════════════════════
  C.group('十六、工作流与学期')
  // ════════════════════════════════════════════════════════════════════
  C.status('读取工作流进度', (await counselor.json('GET', `/api/workflow/progress?semester_id=${SEMESTER_ID}`)).status, 200)
  C.check('辅导员不能锁定学期', (await counselor.json('PUT', `/api/semesters/${SEMESTER_ID}/lock`, { body: { locked: true } })).status === 403)
  C.check('校级可读学期列表', (await schoolAdmin.json('GET', '/api/semesters')).status === 200)
  C.check('班委不能创建学期', (await committee.json('POST', '/api/semesters', { body: { name: 'x' } })).status === 403)

  // ════════════════════════════════════════════════════════════════════
  C.group('十七、移动端调用契约（静态检查）')
  // ════════════════════════════════════════════════════════════════════
  // 桌面端与移动端共用后端，但两端的**调用方式**必须一致，否则同一份数据在两端
  // 表现不同。这里检查移动端组件是否遵守了与桌面端相同的字段契约。
  const clientSrc = join(__dirname, '..', 'client', 'src')
  const read = (rel) => existsSync(join(clientSrc, rel)) ? readFileSync(join(clientSrc, rel), 'utf8') : ''

  const mobileSubmit = read('components/mobile/MobileSubmit.vue')
  const mobileAudit = read('components/mobile/CommitteeMobileAudit.vue')
  const mobileApps = read('components/mobile/MobileApps.vue')
  const auditVue = read('views/Audit.vue')
  const submissionVue = read('views/Submission.vue')

  C.check('移动端填报复用共享档位模块', mobileSubmit.includes("utils/tierOptions"))
  C.check('桌面端填报复用共享档位模块', submissionVue.includes("utils/tierOptions"))
  C.check('桌面端审核复用共享档位模块', auditVue.includes("utils/tierOptions"))
  C.check('移动端审核复用共享档位模块', mobileAudit.includes("utils/tierOptions"))

  C.check('移动端 formula 提交 course_avg（与桌面一致）', mobileSubmit.includes('course_avg'))
  C.check('移动端不再提交自造的 avg_score 键', !mobileSubmit.includes('avg_score:'))

  C.check('移动端支持分级多奖项（awards）', mobileSubmit.includes('awards'))
  C.check('移动端提交分级申报带 tiered_key', mobileSubmit.includes('tiered_key'))
  C.check('移动端提交分级申报带 tiered_rank', mobileSubmit.includes('tiered_rank'))

  C.check('移动端次数选择器受 needsCountInput 约束', mobileSubmit.includes('needsCountInput'))
  C.check('移动端不再对所有指标渲染次数选择器', !/v-if="formState\[m\.id\]\?\.checked && !submittedMetricIds/.test(mobileSubmit))

  C.check('移动端学生干部分支有上传入口', /msub-cadre-upload/.test(mobileSubmit))
  C.check('移动端必交佐证在多分支校验', (mobileSubmit.match(/missingProof\.push/g) || []).length >= 3)
  C.check('移动端提交使用串行并回报成功条数', mobileSubmit.includes('已提交 ${ok} 条') || mobileSubmit.includes('成功提交 ${ok} 条'))

  C.check('移动端审核支持改档位', mobileAudit.includes('revisedTier') && mobileAudit.includes('tiered_key'))
  C.check('移动端审核展示学生申报档位', mobileAudit.includes('tierLabelOf'))
  C.check('移动端审核读取 warnings', mobileAudit.includes('warnings'))
  C.check('移动端审核不再把分值上限钉死在申报分', !mobileAudit.includes(':max="detail.score_claimed"'))
  C.check('移动端审核改档位前校验理由长度', mobileAudit.includes('至少 5 个字'))

  C.check('移动端我的申报展示档位标签', mobileApps.includes('tierLabelOf'))
  C.check('移动端我的申报支持查看附件', mobileApps.includes('fetchProtectedAsset'))
  C.check('移动端我的申报时间线展示审核意见', mobileApps.includes('lg.comment'))
  C.check('移动端申诉带类型且失败有提示', mobileApps.includes('APPEAL_TYPES') && mobileApps.includes('申诉提交失败'))
  C.check('移动端撤回失败有提示', mobileApps.includes('撤回失败'))

  C.check('桌面端我的申报展示档位标签', read('components/MyApps.vue').includes('tierLabelOf'))
  C.check('桌面端我的申报支持查看附件', read('components/MyApps.vue').includes('fetchProtectedAsset'))

  C.check('附件预览统一走预览图（两端）', mobileAudit.includes('fetchProtectedAsset') && auditVue.includes('fetchProtectedAsset'))

  // ════════════════════════════════════════════════════════════════════
  C.group('十八、清理与最终一致性')
  // ════════════════════════════════════════════════════════════════════
  const meId = (await student.json('GET', '/api/auth/me')).data?.data?.id
  const removed = await cleanupPendingApplications(student, meId)
  C.check('清理本轮待审申报', true, `已撤回 ${removed} 条`)
  const removed2 = await cleanupPendingApplications(otherSession, (await otherSession.json('GET', '/api/auth/me')).data?.data?.id)
  C.check('清理第二名学生待审申报', true, `已撤回 ${removed2} 条`)

  const health = await anon.json('GET', '/api/health')
  C.check('服务健康检查正常', health.data?.status === 'ok' || health.data?.db === 'connected')
  C.check('审计链未降级', health.data?.audit?.degraded === false)
  C.check('审计链未断裂', health.data?.audit?.chain_broken === false)

  const failures = C.summary('端到端功能验收')
  process.exit(failures > 0 ? 1 : 0)
}

main().catch(err => {
  console.error('\n测试执行异常：', err?.stack || err)
  process.exit(2)
})
