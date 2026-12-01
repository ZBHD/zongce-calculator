/**
 * 端到端测试的基础设施：会话、断言、数据清理。
 *
 * 设计要点：
 *  · 会话自己管 cookie jar 与 CSRF —— 部署是 cookie-only 鉴权（AUTH_COOKIE_ONLY=true），
 *    没有可读的 Bearer token，必须走真实浏览器同款的 cookie + X-CSRF-Token 流程。
 *  · 断言逐项记录、不中断：一次跑完拿到完整的失败清单，而不是第一个错就停。
 *  · 桌面端与移动端共用同一套后端 API，因此 API 层的端到端通过即代表两端功能可用；
 *    另有一组契约测试静态检查移动端组件调用 API 的方式（见 e2e-suite-contract）。
 */
import { createRequire } from 'node:module'

export const BASE = process.env.E2E_BASE || 'http://localhost:3000'
export const SEED_PASSWORD = '123456'
export const SEMESTER_ID = Number(process.env.E2E_SEMESTER_ID || 2)
export const TEST_CLASS = '测试班级'

/** 建立一个独立会话（自己的 cookie jar）。 */
export function makeSession() {
  const jar = new Map()
  const ck = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')

  async function send(method, path, { body, form, raw } = {}) {
    const headers = { Accept: 'application/json' }
    const c = ck()
    if (c) headers.Cookie = c
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      headers['X-CSRF-Token'] = decodeURIComponent(jar.get('zongce_csrf') || '')
    }
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: raw !== undefined ? raw : (form !== undefined ? form : (body === undefined ? undefined : JSON.stringify(body))),
      redirect: 'manual',
    })
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : []
    for (const line of setCookies) {
      const pair = line.split(';')[0]
      const i = pair.indexOf('=')
      if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
    }
    return res
  }

  return {
    jar,
    send,
    async json(method, path, opts) {
      const r = await send(method, path, opts)
      let data = null
      try { data = await r.json() } catch { /* 非 JSON 响应 */ }
      return { status: r.status, data, headers: r.headers }
    },
    /** 上传一个内存里生成的小文件（走 multipart）。 */
    async upload(metricId, { name = 'e2e.png', type = 'image/png', bytes } = {}) {
      const payload = bytes || tinyPngBytes()
      const fd = new FormData()
      fd.append('file', new Blob([payload], { type }), name)
      if (metricId != null) fd.append('metric_id', String(metricId))
      const r = await send('POST', '/api/upload', { raw: fd })
      let data = null
      try { data = await r.json() } catch { /* ignore */ }
      return { status: r.status, data }
    },
    async login(studentId, password = SEED_PASSWORD) {
      const r = await send('POST', '/api/auth/login', { body: { student_id: studentId, password } })
      let data = null
      try { data = await r.json() } catch { /* ignore */ }
      return { status: r.status, data }
    },
  }
}

/** 一个合法的 1x1 PNG，用于附件上传测试（服务端会校验 magic bytes）。 */
export function tinyPngBytes() {
  return Uint8Array.from([
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
    0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82,
  ])
}

/** 断言收集器：逐项记录，不中断执行。 */
export function createChecker() {
  const state = { pass: 0, fail: 0, failures: [], currentGroup: '' }
  return {
    state,
    group(name) {
      state.currentGroup = name
      console.log(`\n── ${name} ──`)
    },
    check(name, ok, detail = '') {
      if (ok) {
        state.pass += 1
        if (process.env.E2E_VERBOSE) console.log(`  ✓ ${name}`)
      } else {
        state.fail += 1
        const line = `${state.currentGroup} / ${name}${detail ? ' — ' + detail : ''}`
        state.failures.push(line)
        console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`)
      }
      return ok
    },
    /** 断言 HTTP 状态码 */
    status(name, got, want) {
      return this.check(name, got === want, `期望 ${want}，实际 ${got}`)
    },
    summary(label = '端到端测试') {
      const total = state.pass + state.fail
      console.log(`\n${'='.repeat(56)}`)
      console.log(`${label}：共 ${total} 项，通过 ${state.pass}，失败 ${state.fail}`)
      if (state.failures.length) {
        console.log('\n失败清单：')
        state.failures.forEach((f, i) => console.log(`  ${i + 1}. ${f}`))
      } else {
        console.log('全部通过 ✓')
      }
      return state.fail
    },
  }
}

/**
 * 清理本轮产生的申报：把指定学生在本学期的 pending 申报全部撤回。
 * 测试会真实写入数据，结束时必须清干净，否则会污染下一次运行与人工验收。
 */
export async function cleanupPendingApplications(session, userId, semesterId = SEMESTER_ID) {
  const { data } = await session.json('GET', `/api/applications?user_id=${userId}&semester_id=${semesterId}`)
  const rows = Array.isArray(data?.data) ? data.data : []
  let removed = 0
  for (const row of rows) {
    if (row.status !== 'pending') continue
    const r = await session.json('DELETE', `/api/applications/${row.id}`)
    if (r.status === 200) removed += 1
  }
  return removed
}
