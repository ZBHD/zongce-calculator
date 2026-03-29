<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const token = () => localStorage.getItem('token')
const user = JSON.parse(localStorage.getItem('user') || '{}')
const classes = ref([])
const semId = ref(null)
const submitting = ref(false)
const returning = ref(false)
const returnTarget = ref(null)
const returnReason = ref('')
const msg = ref('')
const stageLabel = { student_filling:'填报中', class_submitted:'班委已提交', counselor_confirmed:'已确认', college_submitted:'院已提交', finalized:'已完成' }

async function fetchData() {
  const semRes = await axios.get(`${API}/semesters/active`, { headers: { Authorization: `Bearer ${token()}` } }).catch(() => ({ data: {} }))
  semId.value = semRes.data?.data?.id
  if (!semId.value) return
  const { data } = await axios.get(`${API}/workflow/overview?semester_id=${semId.value}`, { headers: { Authorization: `Bearer ${token()}` } })
  classes.value = data.data || []
}
async function confirmSubmit(class_name) {
  if (!window.confirm(`确认提交「${class_name}」给院学工办？`)) return
  submitting.value = true
  try {
    await axios.post(`${API}/workflow/counselor-confirm`, { semester_id: semId.value, class_name }, { headers: { Authorization: `Bearer ${token()}` } })
    msg.value = `「${class_name}」已提交给院学工办`
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '提交失败') } finally { submitting.value = false }
}
async function doReturn(class_name) {
  if (!returnReason.value) return alert('请填写退回原因')
  try {
    await axios.post(`${API}/workflow/return`, { semester_id: semId.value, class_name, return_reason: returnReason.value }, { headers: { Authorization: `Bearer ${token()}` } })
    msg.value = `「${class_name}」已退回给班委`
    returnTarget.value = null; returnReason.value = ''
    await fetchData()
  } catch (e) { alert(e.response?.data?.message || '退回失败') }
}
onMounted(fetchData)
</script>
<template>
  <div class="page-head co-confirm">
    <h2 class="coc-title">提交确认</h2>
    <div class="coc-msg" v-if="msg">{{ msg }}</div>
    <div v-if="!classes.length" class="coc-empty">暂无班级数据</div>
    <div v-for="cls in classes" :key="cls.class_name" class="coc-row main-block">
      <div class="coc-info">
        <span class="coc-class">{{ cls.class_name }}</span>
        <span class="coc-stage" :class="'stage-'+cls.stage">{{ stageLabel[cls.stage]||cls.stage }}</span>
        <span class="coc-counts">{{ cls.submitted_students }}/{{ cls.total_students }} 人已填报</span>
      </div>
      <div class="coc-btns">
        <button v-if="cls.stage==='class_submitted'" class="coc-confirm-btn" @click="confirmSubmit(cls.class_name)" :disabled="submitting">确认提交</button>
        <button v-if="cls.stage==='class_submitted'" class="coc-return-btn" @click="returnTarget=cls.class_name;returnReason=''">退回</button>
      </div>
      <div class="coc-return-form" v-if="returnTarget===cls.class_name">
        <input class="coc-input" v-model="returnReason" placeholder="退回原因（必填）" />
        <button class="coc-return-confirm" @click="doReturn(cls.class_name)">确认退回</button>
        <button class="coc-return-cancel" @click="returnTarget=null">取消</button>
      </div>
    </div>
  </div>
</template>
<style scoped>
@keyframes pageFadeUp{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}
.co-confirm{animation:pageFadeUp 0.38s cubic-bezier(.22,1,.36,1) both;padding:32px}
.coc-title{font-size:22px;font-weight:700;color:var(--text-1);margin-bottom:24px}
.coc-msg{padding:10px 14px;background:#C8392B18;color:#C8392B;border-radius:8px;font-size:13px;margin-bottom:16px}
.coc-empty{color:var(--text-3);font-size:14px}
.main-block{animation:pageFadeUp 0.42s cubic-bezier(.22,1,.36,1) .08s both}
.coc-row{background:var(--card-bg);border:1px solid var(--border);border-radius:10px;padding:16px 20px;margin-bottom:12px}
.coc-info{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.coc-class{font-weight:600;font-size:15px;color:var(--text-1)}
.coc-stage{font-size:12px;padding:2px 10px;border-radius:20px;background:var(--border);color:var(--text-2)}
.stage-class_submitted,.stage-counselor_confirmed{background:#C8392B18;color:#C8392B}
.coc-counts{font-size:13px;color:var(--text-3)}
.coc-btns{display:flex;gap:10px;margin-top:12px}
.coc-confirm-btn{padding:7px 18px;background:#C8392B;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}
.coc-return-btn{padding:7px 18px;background:var(--border);color:var(--text-2);border:none;border-radius:8px;cursor:pointer;font-size:14px}
.coc-return-form{display:flex;gap:10px;margin-top:12px;flex-wrap:wrap}
.coc-input{padding:8px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text-1);font-size:14px;flex:1;min-width:200px}
.coc-return-confirm{padding:8px 14px;background:#C8392B;color:#fff;border:none;border-radius:8px;cursor:pointer;font-size:14px}
.coc-return-cancel{padding:8px 14px;background:var(--border);color:var(--text-2);border:none;border-radius:8px;cursor:pointer;font-size:14px}
</style>
