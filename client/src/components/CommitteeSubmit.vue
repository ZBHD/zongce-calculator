<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')
const wf = ref(null)
const semId = ref(null)
const submitting = ref(false)
const msg = ref('')

async function fetchData() {
  const semRes = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: {} }))
  semId.value = semRes.data?.data?.id
  if (!semId.value || !user.class_name) return
  const { data } = await axios.get(`${API}/workflow/status?semester_id=${semId.value}&class_name=${encodeURIComponent(user.class_name)}`, { headers: { Authorization: `Bearer ${token()}` } })
  wf.value = data.data
}
async function submit() {
  if (!confirm('确认将本班审核结果提交给辅导员？提交后班委不可撤回。')) return
  submitting.value = true
  try {
    await axios.post(`${API}/workflow/submit`, { semester_id: semId.value }, { headers: { Authorization: `Bearer ${token()}` } })
    msg.value = '已成功提交给辅导员！'
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '提交失败') } finally { submitting.value = false }
}
onMounted(fetchData)
const stageLabel = { student_filling:'填报中（可提交）', class_submitted:'已提交给辅导员', counselor_confirmed:'辅导员已确认', college_submitted:'院已提交', finalized:'已完成' }
</script>
<template>
  <div class="page-head cs-submit">
    <h2 class="css-title">提交给辅导员</h2>
    <div class="css-msg" v-if="msg">{{ msg }}</div>
    <div class="css-card main-block" v-if="wf">
      <div class="css-stage-row">
        <span class="css-label">当前阶段</span>
        <span class="css-stage">{{ stageLabel[wf.stage] || wf.stage }}</span>
      </div>
      <div class="css-return" v-if="wf.returned_to==='class' && wf.return_reason">
        <span>⚠ 退回原因：{{ wf.return_reason }}</span>
      </div>
      <div class="css-desc">
        班委确认本班所有同学的申报均已完成审核后，点击下方按钮将结果提交给辅导员。
      </div>
      <button
        class="css-submit-btn"
        :disabled="wf.stage !== 'student_filling' || submitting"
        @click="submit"
      >
        {{ submitting ? '提交中...' : wf.stage === 'student_filling' ? '提交给辅导员' : '已提交（不可重复提交）' }}
      </button>
    </div>
    <div v-else class="css-empty">加载中...</div>
  </div>
</template>
<style scoped>
@keyframes pageFadeUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
.cs-submit{animation:pageFadeUp 0.38s cubic-bezier(.22,1,.36,1) both;padding:32px}
.css-title{font-size:22px;font-weight:700;color:var(--text-1);margin-bottom:24px}
.css-msg{padding:10px 14px;background:#C8392B18;color:#C8392B;border-radius:8px;font-size:13px;margin-bottom:16px}
.main-block{animation:pageFadeUp 0.42s cubic-bezier(.22,1,.36,1) .08s both}
.css-card{background:var(--card-bg);border:1px solid var(--border);border-radius:12px;padding:24px;max-width:500px}
.css-stage-row{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.css-label{font-size:13px;color:var(--text-3)}
.css-stage{font-size:14px;font-weight:600;color:var(--text-1)}
.css-return{padding:8px 12px;background:#C8392B10;color:#C8392B;border-radius:8px;font-size:13px;margin-bottom:16px}
.css-desc{font-size:14px;color:var(--text-2);line-height:1.6;margin-bottom:20px}
.css-submit-btn{padding:10px 24px;background:#C8392B;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:15px;font-weight:600}
.css-submit-btn:disabled{background:var(--border);color:var(--text-3);cursor:not-allowed}
.css-empty{color:var(--text-3);font-size:14px}
</style>
