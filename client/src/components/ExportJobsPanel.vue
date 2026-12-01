<script setup>
/**
 * 导出任务面板（桌面端）—— 进行中的任务 + 历史记录。
 *
 * 打包是**分钟级**的（出口带宽 0.43MB/s，一个班 136MB 要传 6 分钟），所以
 * 完成时不能指望用户还盯着这一页。产物保留 6 小时，面板在这里等他回来取。
 */
import { onMounted, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useExportJobs, STATUS_TEXT, isExpired } from '../composables/useExportJobs'

const props = defineProps({
  apiBase: { type: String, required: true },
  token: { type: Function, required: true },
  // 父组件建完任务后把 id 传进来，面板据此提示「已加入」
  lastCreatedId: { type: String, default: '' },
})

const emit = defineEmits(['expired'])

const {
  jobs, active, finished, hasActive, creating, error,
  refresh, retry, cancel, downloadUrl, formatSize,
} = useExportJobs(props.apiBase, props.token)

// 注意用 props.lastCreatedId：defineProps 的返回值在 <script setup> 里**不会**
// 自动展开成同名变量（模板里可以，脚本里不行）。直接写 lastCreatedId 会在运行时
// 抛 ReferenceError，整个组件渲染不出来 —— 而打包完全不报错。
watch(() => props.lastCreatedId, (id) => {
  if (id) ElMessage.success('已加入导出队列，完成后可在此下载')
})

watch(error, (msg) => { if (msg) ElMessage.error(msg) })

onMounted(refresh)

/** 相对时间：任务列表里「3 分钟前」比绝对时间更好扫。 */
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

async function onRetry(job) {
  const created = await retry(job)
  if (created) ElMessage.success('已重新提交导出任务')
}

async function onDelete(job) {
  if (await cancel(job)) ElMessage.success('已删除')
}

defineExpose({ refresh })
</script>

<template>
  <section class="exp-panel">
    <header class="exp-head">
      <div>
        <h3 class="exp-title">
          导出任务
          <span v-if="hasActive" class="exp-pulse" aria-hidden="true"></span>
        </h3>
        <p class="exp-sub">
          打包在后台进行，可离开本页。文件保留 6 小时，过期后需重新导出。
        </p>
      </div>
      <button class="exp-refresh" :disabled="creating" @click="refresh">刷新</button>
    </header>

    <div v-if="!jobs.length" class="exp-empty">
      暂无导出任务
    </div>

    <ul v-else class="exp-list">
      <li
        v-for="(job, i) in jobs"
        :key="job.id"
        class="exp-item"
        :class="`is-${job.status}`"
        :style="{ animationDelay: `${Math.min(i, 6) * 0.04}s` }"
      >
        <div class="exp-main">
          <div class="exp-name" :title="job.label">{{ job.label }}</div>
          <div class="exp-meta">
            <span class="exp-status" :class="`s-${job.status}`">
              {{ STATUS_TEXT[job.status] || job.status }}
            </span>
            <span v-if="job.status === 'running' && job.total" class="exp-count">
              {{ job.processed }} / {{ job.total }} 个文件
            </span>
            <span v-if="job.status === 'done' && job.file_size" class="exp-size">
              {{ formatSize(job.file_size) }}
            </span>
            <span class="exp-time">{{ relTime(job.created_at) }}</span>
          </div>

          <!-- 进度条：只在排队/打包时出现，避免终态残留一条满格的条 -->
          <div v-if="job.status === 'queued' || job.status === 'running'" class="exp-bar">
            <div class="exp-bar-fill" :style="{ '--p': Math.max(2, job.progress || 0) / 100 }"></div>
          </div>

          <p v-if="job.status === 'failed'" class="exp-err">{{ job.error || '导出失败' }}</p>
          <p v-else-if="isExpired(job)" class="exp-err">导出文件已过期（保留 6 小时），请重新导出</p>
          <p v-else-if="job.status === 'done'" class="exp-hint">{{ expireText(job) }}</p>
        </div>

        <div class="exp-actions">
          <a
            v-if="job.status === 'done' && !isExpired(job)"
            class="exp-btn primary"
            :href="downloadUrl(job)"
            :download="job.label"
          >下载</a>
          <button
            v-else-if="job.status === 'failed' || isExpired(job)"
            class="exp-btn"
            :disabled="creating"
            @click="onRetry(job)"
          >重试</button>
          <button
            v-if="job.status === 'queued' || !['running'].includes(job.status)"
            class="exp-btn ghost"
            :disabled="job.status === 'running'"
            @click="onDelete(job)"
          >{{ job.status === 'queued' ? '取消' : '删除' }}</button>
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
@keyframes expFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
@keyframes expPulse {
  0%, 100% { opacity: 0.35; transform: scale(0.9); }
  50%      { opacity: 1;    transform: scale(1.15); }
}

.exp-panel {
  animation: expFadeUp 0.42s cubic-bezier(0.22, 1, 0.36, 1) both;
}
.exp-head {
  display: flex; align-items: flex-start; justify-content: space-between;
  gap: 12px; margin-bottom: 14px;
}
.exp-title {
  margin: 0; font-size: 15px; font-weight: 600; color: var(--text);
  display: flex; align-items: center; gap: 8px;
}
/* 打包中才亮的小圆点 —— 让「还在跑」这件事一眼可见 */
.exp-pulse {
  width: 7px; height: 7px; border-radius: 50%; background: var(--accent);
  animation: expPulse 1.4s ease-in-out infinite;
}
.exp-sub { margin: 4px 0 0; font-size: 12px; color: var(--text-faint); line-height: 1.5; }
.exp-refresh {
  flex: none; font-size: 12px; padding: 5px 12px; border-radius: 6px; cursor: pointer;
  background: transparent; border: 1px solid var(--border); color: var(--text-muted);
  transition: color 0.15s ease, border-color 0.15s ease;
}
.exp-refresh:hover:not(:disabled) { color: var(--text); border-color: var(--text-muted); }
.exp-refresh:disabled { opacity: 0.4; cursor: not-allowed; }

.exp-empty {
  padding: 28px 0; text-align: center; font-size: 13px; color: var(--text-faint);
}

.exp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.exp-item {
  display: flex; align-items: center; gap: 14px;
  padding: 13px 15px; border: 1px solid var(--border); border-radius: 10px;
  background: var(--bg-card);
  animation: expFadeUp 0.4s cubic-bezier(0.22, 1, 0.36, 1) both;
  transition: border-color 0.15s ease;
}
.exp-item.is-running { border-color: color-mix(in srgb, var(--accent) 45%, var(--border)); }
/* 失败项左侧一道红 —— 扫视列表时不必逐行读文字 */
.exp-item.is-failed { border-left: 3px solid var(--accent); }

.exp-main { flex: 1; min-width: 0; }
.exp-name {
  font-size: 13.5px; color: var(--text); font-weight: 500;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.exp-meta {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  margin-top: 5px; font-size: 11.5px; color: var(--text-faint);
}
.exp-status { font-weight: 600; }
.s-queued  { color: var(--text-muted); }
.s-running { color: var(--accent); }
.s-done    { color: var(--green); }
.s-failed  { color: var(--accent); }
.s-canceled { color: var(--text-faint); }

.exp-bar {
  margin-top: 8px; height: 4px; border-radius: 2px; overflow: hidden;
  background: var(--border-light);
}
.exp-bar-fill {
  width: 100%; height: 100%; border-radius: 2px; background: var(--accent);
  transform: scaleX(var(--p, 0.02)); transform-origin: left center;
  transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1);
}
.exp-err { margin: 7px 0 0; font-size: 11.5px; color: var(--accent); line-height: 1.5; }
.exp-hint { margin: 7px 0 0; font-size: 11.5px; color: var(--text-faint); }

.exp-actions { flex: none; display: flex; align-items: center; gap: 8px; }
.exp-btn {
  font-size: 12px; padding: 6px 14px; border-radius: 6px; cursor: pointer;
  border: 1px solid var(--border); background: transparent; color: var(--text-muted);
  text-decoration: none; display: inline-block; line-height: 1.35;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}
.exp-btn:hover:not(:disabled) { color: var(--text); border-color: var(--text-muted); }
.exp-btn.primary {
  background: var(--text); border-color: var(--text); color: var(--bg); font-weight: 600;
}
.exp-btn.primary:hover { background: var(--accent); border-color: var(--accent); color: #FAFAF8; }
.exp-btn.ghost { border-color: transparent; }
.exp-btn.ghost:hover:not(:disabled) { color: var(--accent); border-color: transparent; }
.exp-btn:disabled { opacity: 0.35; cursor: not-allowed; }
</style>
