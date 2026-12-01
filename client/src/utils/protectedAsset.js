const DEFAULT_API_URL = '/api'
const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function runtimeOrigin() {
  return typeof window === 'undefined' ? 'http://localhost' : window.location.origin
}

function apiConfig() {
  const configured = String(import.meta.env.VITE_API_URL || DEFAULT_API_URL).trim()
  const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(configured)
  let parsed
  try {
    parsed = new URL(configured, runtimeOrigin())
  } catch {
    return null
  }

  const apiPath = parsed.pathname.replace(/\/+$/, '')
  const deploymentPrefix = apiPath.replace(/\/api$/i, '')
  const uploadPath = `${deploymentPrefix}/uploads`.replace(/^\/?/, '/')
  return {
    origin: parsed.origin,
    uploadPath,
    uploadRoot: absolute ? `${parsed.origin}${uploadPath}/` : `${uploadPath}/`,
  }
}

function decodedPathname(url) {
  try {
    return decodeURIComponent(url.pathname)
  } catch {
    return ''
  }
}

/**
 * Convert a stored /uploads/<filename> value to the current deployment path.
 * Query strings are intentionally discarded so credentials can never leak into
 * an asset URL.
 *
 * preview=true 时返回预览图地址 <filename>.prev.jpg：服务端存的预览图是长边
 * 1600 的 JPEG（手机原图 6MB → 约 300KB），审核端因此能秒开；预览图不存在时
 * 服务端自动回退到原图，所以调用方不必先判断有没有。下载与导出仍用原图。
 */
export function resolveProtectedAssetUrl(value, { preview = false } = {}) {
  if (typeof value !== 'string' || !value.trim()) return ''
  const config = apiConfig()
  if (!config) return ''

  const input = value.trim()
  const isAbsolute = /^[a-z][a-z\d+.-]*:\/\//i.test(input)
  if (!isAbsolute && !input.startsWith('/')) return ''
  let parsed
  try {
    // Stored relative paths are resolved against the API origin. This matters
    // in development, where the Vite page and API normally use different
    // ports.
    parsed = new URL(input, config.origin)
  } catch {
    return ''
  }
  if (parsed.origin !== config.origin) return ''

  const path = decodedPathname(parsed)
  const segments = path.split('/').filter(Boolean)
  const uploadsIndex = segments.lastIndexOf('uploads')
  if (uploadsIndex < 0 || uploadsIndex !== segments.length - 2) return ''
  const filename = segments[segments.length - 1]
  if (!SAFE_FILENAME.test(filename)) return ''
  const allowedPaths = new Set([`/uploads/${filename}`, `${config.uploadPath}/${filename}`])
  if (!allowedPaths.has(path)) return ''
  const servedName = preview ? `${filename}.prev.jpg` : filename
  return `${config.uploadRoot}${encodeURIComponent(servedName)}`
}

export function parseAttachmentUrls(value) {
  let parsed = value
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value) } catch { return [] }
  }
  if (!Array.isArray(parsed)) return []
  return [...new Set(parsed.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim()))]
}

export async function fetchProtectedAsset(value, { preview = true } = {}) {
  const url = resolveProtectedAssetUrl(value, { preview })
  if (!url) throw new Error('附件路径无效')

  const headers = {}
  const authToken = typeof localStorage === 'undefined' ? '' : localStorage.getItem('token')
  if (authToken) headers.Authorization = `Bearer ${authToken}`
  const response = await fetch(url, { headers, credentials: 'same-origin' })
  if (!response.ok) throw new Error(`附件加载失败（${response.status}）`)
  if (typeof URL.createObjectURL !== 'function') throw new Error('当前浏览器不支持附件预览')
  return URL.createObjectURL(await response.blob())
}

export function revokeProtectedAsset(url) {
  if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
}
