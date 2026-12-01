import { ref, onUnmounted } from 'vue'
import { parseTieredOptions, tierOptionKeyOfExtra } from '../utils/tierOptions'
import { fetchProtectedAsset, parseAttachmentUrls, revokeProtectedAsset } from '../utils/protectedAsset'

/** 展开指标 score_config 为可选项（与填报端口径一致） */
export function tierOptionsOf(row) {
  return parseTieredOptions(row)
}

/** 从申报行提取档位标识 key */
export function tierIdOfRow(row) {
  return tierOptionKeyOfExtra(row?.extra_data)
}

/** 从申报行提取档位展示名称 */
export function tierLabelOfRow(row) {
  const e = row?.extra_data || {}
  if (e.tiered_label) return e.tiered_label
  const opt = tierOptionsOf(row).find(o => o.key === tierIdOfRow(row))
  return opt ? opt.label : (e.tiered_key || '未标注')
}

export function parseExtraData(val) {
  if (!val) return null
  try { return typeof val === 'string' ? JSON.parse(val) : val } catch { return null }
}

export function formatDateTime(val) {
  if (!val) return '—'
  return new Date(val).toLocaleString('zh-CN', { hour12: false })
}

/** 合并申报附件与申诉附件路径并去重 */
export function collectAttachmentUrls(row) {
  if (!row) return []
  return [...new Set([
    ...parseAttachmentUrls(row.attachment_urls),
    ...parseAttachmentUrls(row.appeal_attachment_urls),
  ])]
}

/** 受保护附件预览加载、缓存与销毁管理 */
export function useAttachmentPreviews(activeRow, onClearViewer) {
  const attachmentPreviewUrls = ref({})
  const attachmentPreviewRequests = new Map()
  let attachmentPreviewGeneration = 0

  function attachmentSrc(url) {
    return attachmentPreviewUrls.value[url] || ''
  }

  function clearAttachmentPreviewUrls() {
    attachmentPreviewGeneration += 1
    attachmentPreviewRequests.clear()
    Object.values(attachmentPreviewUrls.value).forEach(revokeProtectedAsset)
    attachmentPreviewUrls.value = {}
    if (onClearViewer) onClearViewer()
  }

  async function loadAttachment(url, row = activeRow.value) {
    if (!url || !row) return ''
    const existing = attachmentSrc(url)
    if (existing) return existing
    if (attachmentPreviewRequests.has(url)) return attachmentPreviewRequests.get(url)

    const generation = attachmentPreviewGeneration
    const request = fetchProtectedAsset(url).then(objectUrl => {
      if (generation !== attachmentPreviewGeneration || activeRow.value !== row) {
        revokeProtectedAsset(objectUrl)
        return ''
      }
      attachmentPreviewUrls.value = { ...attachmentPreviewUrls.value, [url]: objectUrl }
      return objectUrl
    }).catch(() => '')

    attachmentPreviewRequests.set(url, request)
    try {
      return await request
    } finally {
      if (attachmentPreviewRequests.get(url) === request) {
        attachmentPreviewRequests.delete(url)
      }
    }
  }

  function preloadAttachments(row) {
    collectAttachmentUrls(row).forEach(url => { void loadAttachment(url, row) })
  }

  onUnmounted(clearAttachmentPreviewUrls)

  return {
    attachmentPreviewUrls,
    attachmentSrc,
    clearAttachmentPreviewUrls,
    loadAttachment,
    preloadAttachments,
  }
}
