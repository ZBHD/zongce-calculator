/**
 * 异步导出任务的共享逻辑 —— 桌面端与移动端都用这一份。
 *
 * 起因（真实故障）：班委点「导出佐证材料」，浏览器报 `timeout of 20000ms exceeded`。
 * 前端 axios 全局写死 20 秒，而一个班的佐证包实测 136MB，服务器打包只要 8.7 秒，
 * **瓶颈是出口带宽（约 0.43MB/s），传完要 6 分钟**。20 秒必然超时；即便调大超时，
 * 用户点完也只是干等，不知道是在跑还是卡死了。
 *
 * 所以改成三段式：POST 建任务（立即返回）→ 轮询进度 → 原生下载。
 * 下载走 <a download>，完全不经过 axios，因此不受任何超时约束 —— 这是整件事的关键。
 *
 * 两端共用一份实现：这些判定（刚变完成时要自动起下载、进度到 100 后要停轮询、
 * 过期态怎么显示）散在两处必然会漂移，本项目已经为此吃过亏。
 */
import { ref, computed, onUnmounted } from 'vue'
import axios from 'axios'

const POLL_MS = 2000

/** 终态：不再变化，无需继续轮询。 */
const TERMINAL = new Set(['done', 'failed', 'canceled'])

export const STATUS_TEXT = {
  queued: '排队中',
  running: '打包中',
  done: '已完成',
  failed: '失败',
  canceled: '已取消',
}

export function useExportJobs(apiBase, tokenFn) {
  const jobs = ref([])
  const creating = ref(false)
  const error = ref('')
  let timer = null

  const authHeaders = () => ({ Authorization: `Bearer ${tokenFn()}` })

  const active = computed(() => jobs.value.filter(j => j.status === 'queued' || j.status === 'running'))
  const finished = computed(() => jobs.value.filter(j => !['queued', 'running'].includes(j.status)))
  const hasActive = computed(() => active.value.length > 0)

  async function refresh() {
    try {
      const { data } = await axios.get(`${apiBase}/export/jobs`, { headers: authHeaders() })
      if (data.success) jobs.value = data.data || []
    } catch { /* 拉历史失败不该打断页面；保留上一次的结果 */ }
    syncTimer()
  }

  /** 有进行中的任务才轮询；全部落地就停，避免无谓的定时请求。 */
  function syncTimer() {
    if (hasActive.value && !timer) {
      timer = setInterval(refresh, POLL_MS)
    } else if (!hasActive.value && timer) {
      clearInterval(timer)
      timer = null
    }
  }

  /**
   * 建一个导出任务。
   * @returns {Promise<object|null>} 建成的任务；失败返回 null（原因在 error / 事件里）
   */
  async function create(payload) {
    creating.value = true
    error.value = ''
    try {
      const { data } = await axios.post(`${apiBase}/export/jobs`, payload, { headers: authHeaders() })
      if (data.success) {
        jobs.value = [data.data, ...jobs.value]
        syncTimer()
        return data.data
      }
      error.value = data.message || '创建导出任务失败'
      return null
    } catch (e) {
      const status = e.response?.status
      error.value = e.response?.data?.message
        || (status === 429 ? '该项目已有导出任务在进行中，请等它完成后再试'
          : status === 403 ? '权限不足'
            : '创建导出任务失败')
      return null
    } finally {
      creating.value = false
    }
  }

  /** 用原任务的参数重新提交一次（失败后重试）。 */
  async function retry(job) {
    const p = job?.params || {}
    return create({
      kind: job.kind,
      semester_id: p.semesterId,
      class_name: p.className || undefined,
      college_id: p.collegeId || undefined,
    })
  }

  async function cancel(job) {
    try {
      await axios.delete(`${apiBase}/export/jobs/${job.id}`, { headers: authHeaders() })
      await refresh()
      return true
    } catch (e) {
      error.value = e.response?.data?.message || '操作失败'
      return false
    }
  }

  /**
   * 下载。用 <a download> 触发浏览器原生下载 —— 不占 axios、不受 20 秒超时约束，
   * 也不会把百兆文件读进内存（blob 方式会把整包读进 JS 堆，几台手机同时下就会崩）。
   */
  function downloadUrl(job) {
    return `${apiBase}/export/jobs/${job.id}/download`
  }

  function formatSize(bytes) {
    const n = Number(bytes)
    if (!Number.isFinite(n) || n <= 0) return ''
    if (n < 1024) return `${n} B`
    if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`
    return `${(n / 1048576).toFixed(1)} MB`
  }

  onUnmounted(() => {
    if (timer) { clearInterval(timer); timer = null }
  })

  return {
    jobs, active, finished, hasActive, creating, error,
    refresh, create, retry, cancel, downloadUrl, formatSize,
  }
}

/** 是否已过期（产物被清理后不能再下载）。 */
export function isExpired(job) {
  if (!job) return false
  if (job.status === 'canceled' && /过期/.test(job.error || '')) return true
  return job.status === 'done' && job.expires_at && new Date(job.expires_at) < new Date()
}
