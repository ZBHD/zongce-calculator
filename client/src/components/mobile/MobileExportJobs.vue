<script setup>
/**
 * 移动端导出任务列表 —— 与桌面的 ExportJobsPanel 共用同一份逻辑
 * （useExportJobs），只在呈现上适配手机：卡片纵向堆叠、按钮加大到可点区域、
 * 进度条更粗，暗色主题沿用全局 token。
 *
 * 打包是分钟级的（出口带宽 0.43MB/s，一个班上百兆要传几分钟），手机上尤其容易
 * 切走或锁屏，所以完成态必须能在他回来时看到并一键下载。
 */
import { onMounted } from 'vue'
import { useExportJobs, STATUS_TEXT, isExpired } from '../../composables/useExportJobs'

const props = defineProps({
  apiBase: { type: String, required: true },
  token: { type: Function, required: true },
})

const {
  jobs, hasActive, creating, error,
  refresh, retry, cancel, downloadUrl, formatSize,
} = useExportJobs(props.apiBase, props.token)

// 提交成功后的提示由父组件负责（那边才有 toast 上下文），这里只提供列表与操作

onMounted(refresh)
defineExpose({ refresh })

function relTime(value) {
  if (!value) return ''
  const t = new Date(String(value).replace(' ', 'T')).getTime()
  if (Number.isNaN(t)) return ''
  const diff = Date.now() - t
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`
  return `${Math.floor(diff / 86400000)} 天前`
}

function expireText(job) {
  if (!job.expires_at) return ''
  const t = new Date(String(job.expires_at).replace(' ', 'T')).getTime()
  if (Number.isNaN(t)) return ''
  const left = t - Date.now()
  if (left <= 0) return '已过期'
  if (left < 3600000) return `${Math.max(1, Math.floor(left / 60000))} 分钟后过期`
  return `${Math.floor(left / 3600000)} 小时内可下载`
}

async function onRetry(job) { await retry(job) }
async function onDelete(job) { await cancel(job) }
</script>

<template>
  <div v-if="jobs.length" class="mx-list">
    <div
      v-for="(job, i) in jobs"
      :key="job.id"
      class="mx-item"
      :class="`is-${job.status}`"
      :style="{ animationDelay: `${Math.min(i, 6) * 0.05}s` }"
    >
      <div class="mx-name" :title="job.label">{{ job.label }}</div>

      <div class="mx-meta">
        <span class="mx-status" :class="`s-${job.status}`">{{ STATUS_TEXT[job.status] || job.status }}</span>
        <span v-if="job.status === 'running' && job.total" class="mx-count">
          {{ job.processed }}/{{ job.total }}
        </span>
        <span v-if="job.status === 'done' && job.file_size" class="mx-size">{{ formatSize(job.file_size) }}</span>
        <span class="mx-time">{{ relTime(job.created_at) }}</span>
      </div>

      <div v-if="job.status === 'queued' || job.status === 'running'" class="mx-bar">
        <div class="mx-bar-fill" :style="{ '--p': Math.max(2, job.progress || 0) / 100 }"></div>
      </div>

      <p v-if="job.status === 'failed'" class="mx-err">{{ job.error || '导出失败' }}</p>
      <p v-else-if="isExpired(job)" class="mx-err">文件已过期（保留 6 小时）</p>
      <p v-else-if="job.status === 'done'" class="mx-hint">{{ expireText(job) }}</p>

      <div class="mx-actions">
        <a
          v-if="job.status === 'done' && !isExpired(job)"
          class="mx-btn primary"
          :href="downloadUrl(job)"
          :download="job.label"
        >下载</a>
        <button
          v-else-if="job.status === 'failed' || isExpired(job)"
          class="mx-btn"
          :disabled="creating"
          @click="onRetry(job)"
        >重试</button>
        <button
          v-if="job.status !== 'running'"
          class="mx-btn ghost"
          @click="onDelete(job)"
        >{{ job.status === 'queued' ? '取消' : '删除' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
@keyframes mxFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

.mx-list { display: flex; flex-direction: column; gap: 10px; }
.mx-item {
  padding: 13px 14px; border: 1px solid var(--border); border-radius: 12px;
  background: var(--bg-card);
  animation: mxFadeUp 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
}
.mx-item.is-running { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); }
.mx-item.is-failed { border-left: 3px solid var(--accent); }

.mx-name {
  font-size: 13.5px; font-weight: 500; color: var(--text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.mx-meta {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  margin-top: 5px; font-size: 11px; color: var(--text-faint);
}
.mx-status { font-weight: 600; }
.s-queued   { color: var(--text-muted); }
.s-running  { color: var(--accent); }
.s-done     { color: var(--green); }
.s-failed   { color: var(--accent); }
.s-canceled { color: var(--text-faint); }

.mx-bar { margin-top: 9px; height: 5px; border-radius: 3px; overflow: hidden; background: var(--border-light); }
.mx-bar-fill {
  width: 100%; height: 100%; border-radius: 3px; background: var(--accent);
  transform: scaleX(var(--p, 0.02)); transform-origin: left center;
  transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1);
}
.mx-err { margin: 7px 0 0; font-size: 11.5px; color: var(--accent); line-height: 1.5; }
.mx-hint { margin: 7px 0 0; font-size: 11px; color: var(--text-faint); }

.mx-actions { display: flex; gap: 8px; margin-top: 11px; }
.mx-btn {
  flex: 1; text-align: center; font-size: 13px; padding: 9px 12px; border-radius: 8px;
  border: 1px solid var(--border); background: transparent; color: var(--text-muted);
  text-decoration: none; display: inline-block; line-height: 1.3;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}
.mx-btn.primary { background: var(--text); border-color: var(--text); color: var(--bg); font-weight: 600; }
.mx-btn.primary:active { background: var(--accent); border-color: var(--accent); color: #FAFAF8; }
.mx-btn.ghost { flex: none; padding: 9px 14px; border-color: transparent; }
.mx-btn:disabled { opacity: 0.35; }
</style>
