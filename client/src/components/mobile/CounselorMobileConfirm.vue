<script setup>
import { onMounted, computed } from 'vue'
import { useCounselorWorkflow } from '../useCounselorWorkflow.js'

const {
  classes,
  semId,
  loading,
  actionMsg,
  submittingClass,
  expandedReturn,
  returnReason,
  fetchData,
  confirmClass,
  toggleReturn,
  doReturn,
  downloadClassFiles,
  pendingClasses,
} = useCounselorWorkflow()

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '待确认',
  counselor_confirmed: '已确认',
  college_submitted: '院已提交',
  finalized: '已完成',
}

const confirmedClasses = computed(() => classes.value.filter(c => c.stage !== 'class_submitted'))

onMounted(fetchData)
</script>

<template>
  <div class="cmc-root">
    <div class="cmc-head">
      <h2 class="cmc-title">提交确认</h2>
    </div>

    <div class="cmc-msg" v-if="actionMsg">{{ actionMsg }}</div>

    <div v-if="loading" class="cmc-loading">加载中…</div>

    <div v-else-if="!classes.length" class="cmc-empty">暂无班级数据</div>

    <template v-else>
      <!-- 待确认班级 -->
      <div class="cmc-section" v-if="pendingClasses.length">
        <div class="cmc-section-label">待确认（{{ pendingClasses.length }}）</div>
        <div v-for="cls in pendingClasses" :key="cls.class_name" class="cmc-card cmc-card-pending">
          <div class="cmc-card-top">
            <div class="cmc-class-name">{{ cls.class_name }}</div>
            <div class="cmc-count">{{ cls.total_students }} 人 · {{ cls.submitted_count }} 条</div>
          </div>

          <div class="cmc-actions">
            <button
              class="cmc-btn cmc-btn-confirm"
              :disabled="submittingClass === cls.class_name"
              @click="confirmClass(cls.class_name)"
            >
              {{ submittingClass === cls.class_name ? '提交中…' : '确认提交' }}
            </button>
            <button class="cmc-btn cmc-btn-return" @click="toggleReturn(cls.class_name)">
              {{ expandedReturn === cls.class_name ? '收起' : '退回' }}
            </button>
            <button class="cmc-btn cmc-btn-dl" @click="downloadClassFiles(cls.class_name)">
              材料包
            </button>
          </div>

          <div class="cmc-return-form" v-if="expandedReturn === cls.class_name">
            <textarea
              class="cmc-textarea"
              v-model="returnReason"
              placeholder="退回原因（必填）"
              rows="3"
            />
            <div class="cmc-return-btns">
              <button class="cmc-btn cmc-btn-confirm" @click="doReturn(cls.class_name)">确认退回</button>
              <button class="cmc-btn cmc-btn-cancel" @click="toggleReturn(cls.class_name)">取消</button>
            </div>
          </div>
        </div>
      </div>

      <div class="cmc-empty-pending" v-else>
        <div class="cmc-checkmark">✓</div>
        <div>所有班级均已处理</div>
      </div>

      <!-- 已确认班级折叠 -->
      <details class="cmc-section cmc-confirmed-section" v-if="confirmedClasses.length">
        <summary class="cmc-section-label cmc-summary">已确认（{{ confirmedClasses.length }}）</summary>
        <div v-for="cls in confirmedClasses" :key="cls.class_name" class="cmc-card cmc-card-done">
          <div class="cmc-card-top">
            <div class="cmc-class-name">{{ cls.class_name }}</div>
            <span class="cmc-stage-badge">{{ stageLabel[cls.stage] || cls.stage }}</span>
          </div>
          <button class="cmc-btn cmc-btn-dl" style="margin-top:8px" @click="downloadClassFiles(cls.class_name)">
            <svg class="cmc-dl-icon" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8 2v8M5 7l3 3 3-3M2 13h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            材料包
          </button>
        </div>
      </details>
    </template>
  </div>
</template>

<style scoped>
@import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Lora:ital@0;1&display=swap');
.cmc-root {
  padding: 16px 14px 24px;
  max-width: 480px;
  margin: 0 auto;
}
.cmc-head {
  margin-bottom: 16px;
}
.cmc-title {
  font-family: 'Lora', serif;
  font-size: 26px;
  font-weight: 400;
  color: var(--text);
  margin: 0;
}
.cmc-msg {
  margin-bottom: 12px;
  padding: 10px 12px;
  background: rgba(200, 57, 43, 0.08);
  border: 1px solid rgba(200,57,43,0.35);
  border-radius: 6px;
  font-size: 13px;
  color: #C8392B;
}
.cmc-loading,
.cmc-empty {
  text-align: center;
  padding: 40px 0;
  color: var(--text-faint, #bbb);
  font-size: 14px;
}
.cmc-section {
  margin-bottom: 16px;
}
.cmc-section-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: var(--text-faint, #bbb);
  margin-bottom: 8px;
  padding: 0 2px;
}
.cmc-summary {
  cursor: pointer;
  list-style: none;
  user-select: none;
}
.cmc-summary::-webkit-details-marker { display: none; }
.cmc-card {
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 12px;
  padding: 14px;
  margin-bottom: 10px;
}
.cmc-card-pending {
  border-color: rgba(200,57,43,0.45);
}
.cmc-card-done {
  opacity: 0.72;
}
.cmc-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.cmc-class-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1, #111);
}
.cmc-count {
  font-size: 12px;
  color: var(--text-3, #999);
}
.cmc-stage-badge {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 20px;
  background: var(--border, #e5e5e5);
  color: var(--text-2, #666);
}
.cmc-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.cmc-btn {
  flex: 1;
  padding: 9px 0;
  font-size: 13px;
  font-weight: 500;
  border: none;
  border-radius: 8px;
  cursor: pointer;
  transition: opacity 0.15s;
}
.cmc-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.cmc-btn-confirm {
  background: #C8392B;
  color: #fff;
}
.cmc-btn-return {
  background: var(--border, #e5e5e5);
  color: var(--text-2, #666);
}
.cmc-btn-dl {
  background: var(--bg-sub, #f5f5f5);
  color: var(--text-2, #666);
  border: 1px solid var(--border, #e5e5e5);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  line-height: 1;
}
.cmc-dl-icon {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  display: block;
}
.cmc-btn-cancel {
  background: var(--border, #e5e5e5);
  color: var(--text-2, #666);
}
.cmc-return-form {
  margin-top: 12px;
  border-top: 1px solid var(--border, #e5e5e5);
  padding-top: 12px;
}
.cmc-textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 10px;
  border: 1px solid var(--border, #e5e5e5);
  border-radius: 8px;
  background: var(--bg, #fff);
  color: var(--text-1, #111);
  font-size: 14px;
  resize: vertical;
  margin-bottom: 10px;
}
.cmc-return-btns {
  display: flex;
  gap: 8px;
}
.cmc-empty-pending {
  text-align: center;
  padding: 28px 0 12px;
  color: var(--text-faint, #bbb);
  font-size: 14px;
}
.cmc-checkmark {
  font-size: 32px;
  color: #2E7D52;
  margin-bottom: 8px;
}
.cmc-confirmed-section {
  border: none;
}
</style>
