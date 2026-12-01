<script setup>
import { ref, computed, onMounted } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage, ElMessageBox } from 'element-plus'
import { readStoredUser } from '../utils/safeUser'

const props = defineProps({
  readOnly: {
    type: Boolean,
    default: false,
  },
})

const API = import.meta.env.VITE_API_URL || '/api'
const token = () => localStorage.getItem('token')
const user = readStoredUser()
const role = user.role

const ax = createApiClient(API)

const list = ref([])
const semId = ref(null)
const semName = ref('')
const loading = ref(false)
const acting = ref({})
// 班委提交辅导员相关
const myWf = ref(null)
const myWfLoading = ref(false)
const submitting = ref(false)

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '班委已提交',
  counselor_confirmed: '辅导员已确认',
  college_submitted: '院已提交',
  finalized: '已完成',
}

const stageOrder = ['student_filling', 'class_submitted', 'counselor_confirmed', 'college_submitted', 'finalized']

function stagePercent(stage) {
  const idx = stageOrder.indexOf(stage)
  return Math.round(((idx < 0 ? 0 : idx) / (stageOrder.length - 1)) * 100)
}

// counselor: can confirm class_submitted → counselor_confirmed
// counselor: can return class_submitted → student_filling
// college_admin: can submit counselor_confirmed → college_submitted
// college_admin: can return counselor_confirmed → class_submitted
const canConfirm = computed(() => !props.readOnly && role === 'counselor')
const canCollegeSubmit = computed(() => !props.readOnly && role === 'college_admin')

async function fetchData() {
  loading.value = true
  try {
    const semRes = await ax.get('/semesters/active').catch(() => ({ data: {} }))
    semId.value = semRes.data?.data?.id
    semName.value = semRes.data?.data?.name || ''
    if (!semId.value) return
    const { data } = await ax.get(`/workflow/overview?semester_id=${semId.value}`)
    list.value = (data.data || []).filter(r => r.class_name && r.class_name.trim())
    // 班委角色：获取自己班级的工作流状态
    if (role === 'class_committee' && user.class_name) {
      await fetchMyWfStatus()
    }
  } catch {
    ElMessage.error('加载数据失败')
  } finally {
    loading.value = false
  }
}

// 班委获取自己班级的工作流状态
async function fetchMyWfStatus() {
  myWfLoading.value = true
  try {
    const { data } = await ax.get(`/workflow/status?semester_id=${semId.value}&class_name=${encodeURIComponent(user.class_name)}`)
    myWf.value = data.data
  } catch {
    // ignore
  } finally {
    myWfLoading.value = false
  }
}

// 班委提交给辅导员
async function submitToCounselor() {
  if (!confirm('确认将本班审核结果提交给辅导员？提交后班委不可撤回。')) return
  submitting.value = true
  try {
    await ax.post('/workflow/submit', { semester_id: semId.value })
    ElMessage.success('已成功提交给辅导员！')
    await fetchMyWfStatus()
  } catch (e) {
    ElMessage.error(e?.response?.data?.message || '提交失败')
  } finally {
    submitting.value = false
  }
}

async function doAction(type, className) {
  if (!semId.value) return
  const key = `${type}-${className}`
  acting.value = { ...acting.value, [key]: true }
  try {
    if (type === 'confirm') {
      // counselor confirms class_submitted
      await ax.post('/workflow/counselor-confirm', { semester_id: semId.value, class_name: className })
      ElMessage.success(`${className} 已确认，已提交至院学工办`)
    } else if (type === 'college-submit') {
      // college_admin submits to school
      await ax.post('/workflow/college-submit', { semester_id: semId.value, class_name: className })
      ElMessage.success(`${className} 已提交至校学工办`)
    } else if (type === 'return-to-class') {
      const { value: reason } = await ElMessageBox.prompt('请填写退回原因', '退回给班委', {
        confirmButtonText: '确认退回',
        cancelButtonText: '取消',
        inputPlaceholder: '退回原因（必填）',
        inputValidator: v => v && v.trim() ? true : '请填写退回原因',
      })
      await ax.post('/workflow/return', { semester_id: semId.value, class_name: className, return_reason: reason })
      ElMessage.success(`${className} 已退回给班委`)
    } else if (type === 'return-to-counselor') {
      const { value: reason } = await ElMessageBox.prompt('请填写退回原因', '退回给辅导员', {
        confirmButtonText: '确认退回',
        cancelButtonText: '取消',
        inputPlaceholder: '退回原因（必填）',
        inputValidator: v => v && v.trim() ? true : '请填写退回原因',
      })
      await ax.post('/workflow/return', { semester_id: semId.value, class_name: className, return_reason: reason })
      ElMessage.success(`${className} 已退回给辅导员`)
    }
    await fetchData()
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e?.response?.data?.message || '操作失败')
  } finally {
    acting.value = { ...acting.value, [key]: false }
  }
}

onMounted(fetchData)
</script>

<template>
  <div class="wfp-page">
    <div class="wfp-head">
      <div class="wfp-eyebrow">WORKFLOW · PROGRESS</div>
      <h1 class="wfp-title">填报进度总览</h1>
      <div class="wfp-sem" v-if="semName">当前学期：<strong>{{ semName }}</strong></div>
    </div>

    <div v-if="loading" class="wfp-empty">加载中…</div>

    <template v-else>
      <!-- 班委专属：提交给辅导员面板 -->
      <div v-if="role === 'class_committee'" class="wfp-submit-banner">
        <div class="wfp-banner-left">
          <div class="wfp-banner-badge">当前班级 · {{ user.class_name }}</div>
          <div v-if="myWf" class="wfp-banner-stage">
            <span class="wfp-banner-label">状态</span>
            <span class="wfp-banner-stage-val" :class="'bs-' + (myWf.stage || 'student_filling')">
              {{ stageLabel[myWf.stage] || myWf.stage }}
            </span>
          </div>
          <div v-if="myWf && myWf.returned_to === 'class' && myWf.return_reason" class="wfp-banner-return">
            <span class="wfp-banner-return-icon">↩</span>
            <span>退回原因：{{ myWf.return_reason }}</span>
          </div>
          <div class="wfp-banner-hint">
            确认本班所有同学申报均已审核后提交给辅导员
          </div>
        </div>
        <div class="wfp-banner-right">
          <button
            class="wfp-banner-btn"
            :disabled="!myWf || myWf.stage !== 'student_filling' || submitting"
            @click="submitToCounselor"
          >
            {{ myWfLoading ? '加载中…' : submitting ? '提交中…' : myWf && myWf.stage !== 'student_filling' ? '已提交' : '提交给辅导员' }}
          </button>
        </div>
      </div>

      <!-- 进度列表（所有角色可见） -->
      <div v-if="!list.length" class="wfp-empty">
        <div class="wfp-empty-icon">◎</div>
        <div>暂无进度数据</div>
      </div>

      <div v-else class="wfp-list">
        <div
          v-for="(row, i) in list"
          :key="row.class_name"
          class="wfp-row"
          :class="{ 'wfp-row-mine': role === 'class_committee' && row.class_name === user.class_name }"
          :style="{ animationDelay: (0.06 + i * 0.04) + 's' }"
        >
          <div class="wfp-row-top">
            <div class="wfp-left">
              <div class="wfp-class-name">{{ row.class_name }}</div>
              <div v-if="role === 'class_committee' && row.class_name === user.class_name" class="wfp-mine-tag">我的班级</div>
              <div class="wfp-stage" :class="'stage-' + (row.stage || 'student_filling')">
                {{ stageLabel[row.stage] || '填报中' }}
              </div>
            </div>
            <div class="wfp-fill-info">
              <span class="wfp-fill-count">{{ row.submitted_students }}</span>
              <span class="wfp-fill-sep">/</span>
              <span class="wfp-fill-total">{{ row.total_students }}</span>
              <span class="wfp-fill-label">人已填报</span>
            </div>
            <div class="wfp-actions" v-if="canConfirm && row.stage === 'class_submitted'">
              <button
                class="wfp-btn wfp-btn-primary"
                :disabled="acting[`confirm-${row.class_name}`]"
                @click="doAction('confirm', row.class_name)"
              >{{ acting[`confirm-${row.class_name}`] ? '处理中…' : '确认提交' }}</button>
              <button
                class="wfp-btn wfp-btn-danger"
                :disabled="acting[`return-to-class-${row.class_name}`]"
                @click="doAction('return-to-class', row.class_name)"
              >{{ acting[`return-to-class-${row.class_name}`] ? '处理中…' : '退回班委' }}</button>
            </div>
            <div class="wfp-actions" v-else-if="canCollegeSubmit && row.stage === 'counselor_confirmed'">
              <button
                class="wfp-btn wfp-btn-primary"
                :disabled="acting[`college-submit-${row.class_name}`]"
                @click="doAction('college-submit', row.class_name)"
              >{{ acting[`college-submit-${row.class_name}`] ? '处理中…' : '提交校学工办' }}</button>
              <button
                class="wfp-btn wfp-btn-danger"
                :disabled="acting[`return-to-counselor-${row.class_name}`]"
                @click="doAction('return-to-counselor', row.class_name)"
              >{{ acting[`return-to-counselor-${row.class_name}`] ? '处理中…' : '退回辅导员' }}</button>
            </div>
          </div>
          <div class="wfp-bar-wrap">
            <div class="wfp-bar-track">
              <div class="wfp-bar-fill" :style="{ '--progress': stagePercent(row.stage) + '%' }"></div>
            </div>
            <div class="wfp-bar-steps">
              <span
                v-for="(s, si) in stageOrder"
                :key="s"
                class="wfp-step"
                :class="{ active: stageOrder.indexOf(row.stage || 'student_filling') >= si }"
              >{{ stageLabel[s] }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.wfp-page { padding: 32px; max-width: 960px; }
.wfp-head { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; margin-bottom: 28px; }
.wfp-eyebrow { font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase; color: var(--text-3); margin-bottom: 6px; }
.wfp-title { font-size: 26px; font-weight: 700; color: var(--text-1); margin: 0 0 8px; }
.wfp-sem { font-size: 13px; color: var(--text-3); }
.wfp-sem strong { color: var(--text-1); }
.wfp-empty { color: var(--text-2); padding: 40px 0; text-align: center; font-size: 14px; }
.wfp-empty-icon { font-size: 28px; margin-bottom: 10px; }

/* 班委提交横幅 */
.wfp-submit-banner {
  display: flex;
  align-items: stretch;
  gap: 24px;
  background: linear-gradient(135deg, #FEF3F2 0%, #FFF7F6 100%);
  border: 1px solid #FECACA;
  border-color: #FECACA;
  border-radius: 12px;
  padding: 20px 24px;
  margin-bottom: 24px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
}
.wfp-banner-left { flex: 1; display: flex; flex-direction: column; gap: 8px; }
.wfp-banner-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #C8392B;
  letter-spacing: 0.5px;
}
.wfp-banner-stage {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}
.wfp-banner-label { font-size: 12px; color: var(--text-3); }
.wfp-banner-stage-val {
  font-size: 14px;
  font-weight: 600;
  padding: 2px 10px;
  border-radius: 20px;
  background: #E5E5E5;
  color: var(--text-2);
}
.wfp-banner-stage-val.bs-student_filling { background: #FEF3C7; color: #92400E; }
.wfp-banner-stage-val.bs-class_submitted { background: #DBEAFE; color: #1E40AF; }
.wfp-banner-stage-val.bs-counselor_confirmed { background: #D1FAE5; color: #065F46; }
.wfp-banner-stage-val.bs-finalized { background: #D1FAE5; color: #065F46; }
.wfp-banner-return {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  padding: 6px 10px;
  background: #FEF2F2;
  border-radius: 6px;
  font-size: 12px;
  color: #DC2626;
}
.wfp-banner-return-icon { font-weight: 700; }
.wfp-banner-hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-3);
}
.wfp-banner-right {
  display: flex;
  align-items: center;
}
.wfp-banner-btn {
  padding: 12px 28px;
  background: #C8392B;
  color: #fff;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  transition: all 0.15s;
}
.wfp-banner-btn:hover:not(:disabled) { opacity: 0.9; transform: translateY(-1px); }
.wfp-banner-btn:disabled {
  background: #D1D5DB;
  color: #9CA3AF;
  cursor: not-allowed;
  transform: none;
}

/* 进度列表 */
.wfp-list { display: flex; flex-direction: column; gap: 12px; animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.wfp-row {
  background: var(--card-bg);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px 20px;
  animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) both;
  transition: box-shadow 0.15s, border-color 0.15s;
}
.wfp-row:hover { box-shadow: 0 2px 12px rgba(0,0,0,0.07); }
.wfp-row-mine {
  border-color: rgb(217, 148, 139); border-color: color-mix(in srgb, #C8392B 48%, var(--border));
  background: linear-gradient(90deg, #FEF7F6 0%, var(--card-bg) 30%);
}
.wfp-mine-tag {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: #C8392B;
  color: #fff;
  font-weight: 600;
}

.wfp-row-top { display: flex; align-items: center; gap: 16px; margin-bottom: 14px; flex-wrap: wrap; }
.wfp-left { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
.wfp-class-name { font-size: 15px; font-weight: 700; color: var(--text-1); white-space: nowrap; }

.wfp-stage {
  font-size: 11px;
  padding: 2px 10px;
  border-radius: 20px;
  background: var(--border);
  color: var(--text-2);
  white-space: nowrap;
  font-weight: 600;
}
.stage-class_submitted { background: #FEF3C7; color: #92400E; }
.stage-counselor_confirmed { background: #DBEAFE; color: #1E40AF; }
.stage-college_submitted { background: #D1FAE5; color: #065F46; }
.stage-finalized { background: #D1FAE5; color: #065F46; }

.wfp-fill-info { display: flex; align-items: baseline; gap: 2px; font-size: 13px; color: var(--text-1); white-space: nowrap; }
.wfp-fill-count { font-size: 18px; font-weight: 700; color: var(--text-1); }
.wfp-fill-sep { color: var(--text-3); }
.wfp-fill-total { font-size: 15px; font-weight: 600; color: var(--text-1); }
.wfp-fill-label { font-size: 12px; color: var(--text-2); margin-left: 4px; }

.wfp-actions { display: flex; gap: 8px; margin-left: auto; }
.wfp-btn {
  font-size: 12px;
  padding: 5px 14px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--card-bg);
  color: var(--text-1);
  cursor: pointer;
  transition: all 0.15s;
  white-space: nowrap;
  font-weight: 500;
}
.wfp-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.wfp-btn-primary { background: var(--accent, #C8392B); border-color: var(--accent, #C8392B); color: #fff; }
.wfp-btn-primary:hover:not(:disabled) { opacity: 0.85; }
.wfp-btn-danger { border-color: #ef4444; color: #ef4444; }
.wfp-btn-danger:hover:not(:disabled) { background: #ef4444; color: #fff; }

.wfp-bar-wrap { }
.wfp-bar-track { height: 4px; background: var(--border); border-radius: 2px; overflow: hidden; margin-bottom: 8px; }
.wfp-bar-fill { width: 100%; height: 100%; background: var(--accent, #C8392B); border-radius: 2px; transform: scaleX(var(--progress, 0%)); transform-origin: left center; transition: transform 0.5s cubic-bezier(0.22,1,0.36,1); will-change: transform; }
.wfp-bar-steps { display: flex; justify-content: space-between; }
.wfp-step { font-size: 10px; color: var(--text-3); transition: color 0.2s; }
.wfp-step.active { color: var(--text-1); font-weight: 600; }
</style>
