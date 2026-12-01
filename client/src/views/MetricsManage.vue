<script setup>
import { ref, computed, onMounted } from 'vue'
import { createApiClient } from '../services/apiClient'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Loading } from '@element-plus/icons-vue'
import { readStoredUser } from '../utils/safeUser'

const API = import.meta.env.VITE_API_URL || '/api'
const ax = createApiClient(API)

const tree = ref([])
const loading = ref(false)

const dialogVisible = ref(false)
const dialogMode = ref('add')
const form = ref({ id: null, parent_id: '', name: '', score: '', score_type: 'fixed', score_config: '', description: '' })
const saving = ref(false)
const expandedKeys = ref(new Set())

// ---- AI 导入 ----
const userRole = ref(readStoredUser().role || '')

// 评分标准由院级维护，校级为只读。前端这里只是隐藏入口，真正的权限在服务端
// routes/metrics.js 的 requireMetricsWrite —— 隐藏按钮不等于授权。
const canWrite = computed(() => userRole.value === 'college_admin')
const importDialogVisible = ref(false)
const importStep = ref('upload') // 'upload' | 'parsing' | 'preview'
const importFile = ref(null)
const importParsed = ref({ categories: [], metrics: [] })
const importConfirming = ref(false)
const selectedCategory = ref(null) // 预览时选中的分类名

// 根据选中分类过滤指标列表
const filteredMetrics = computed(() => {
  if (!selectedCategory.value) return importParsed.value.metrics || []
  return (importParsed.value.metrics || []).filter(m => m.category_name === selectedCategory.value)
})

// 按 level 分组分类（用于左侧树）
const groupedCategories = computed(() => {
  const cats = importParsed.value.categories || []
  return {
    level1: cats.filter(c => c.level === 1),
    level2: cats.filter(c => c.level === 2),
  }
})

// AI 指标识别已封存（后端 POST /metrics-import/parse 同步关闭）。
// 入口保留但不可用：点击要给出原因，而不是静默无响应——静默会让用户以为页面坏了。
function notifyAiShelved() {
  ElMessage({
    message: 'AI 智能导入暂时封存，敬请期待',
    type: 'info',
    duration: 2600,
  })
}

// 封存期间不再从 UI 触达；恢复时把入口按钮改回 @click="openImportDialog" 即可。
function openImportDialog() {
  importStep.value = 'upload'
  importFile.value = null
  importParsed.value = { categories: [], metrics: [] }
  importDialogVisible.value = true
}

function handleFileChange(e) {
  importFile.value = e.target.files[0] || null
}

async function startParse() {
  if (!importFile.value) return ElMessage.warning('请先选择文件')
  importStep.value = 'parsing'
  try {
    const fd = new FormData()
    fd.append('document', importFile.value)
    const res = await ax.post('/metrics-import/parse', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    importParsed.value = res.data.data
    importStep.value = 'preview'
  } catch (e) {
    importStep.value = 'upload'
    ElMessage.error(e.response?.data?.message || 'AI 解析失败，请重试')
  }
}

async function confirmImport() {
  importConfirming.value = true
  try {
    const user = readStoredUser()
    const res = await ax.post('/metrics-import/confirm', {
      college_id: user.college_id || null,
      categories: importParsed.value.categories,
      metrics: importParsed.value.metrics,
    })
    ElMessage.success(`导入成功：${res.data.data.metricsCreated} 条指标`)
    importDialogVisible.value = false
    fetchTree()
  } catch (e) {
    ElMessage.error(e.response?.data?.message || '导入失败')
  } finally {
    importConfirming.value = false
  }
}

function handleDrop(e) {
  const file = e.dataTransfer?.files?.[0]
  if (file && /\.(docx|pdf)$/i.test(file.name)) {
    importFile.value = file
  } else {
    ElMessage.warning('仅支持 .docx 或 .pdf 文件')
  }
}

const LEVEL_LABELS = { national: '国家级', provincial: '省级', city: '市级', school: '校级', college: '院级' }
function levelLabel(key) {
  return LEVEL_LABELS[key] || key
}

async function fetchTree() {
  loading.value = true
  try {
    const res = await ax.get('/metrics')
    tree.value = res.data.data || res.data || []
  } catch (e) {
    console.error('[metrics] fetchTree error:', e)
    ElMessage.error('加载指标失败：' + (e.response?.data?.message || e.message))
  } finally { loading.value = false }
}

onMounted(fetchTree)

function toggleExpand(id) {
  if (expandedKeys.value.has(id)) expandedKeys.value.delete(id)
  else expandedKeys.value.add(id)
}

function openAdd(parentId = null) {
  const defaultParent = parentId || flatParentOptions(tree.value)[0]?.value || ''
  form.value = { id: null, parent_id: defaultParent, name: '', score: '', score_type: 'fixed', score_config: '', description: '' }
  dialogMode.value = 'add'
  dialogVisible.value = true
}

function openEdit(node) {
  form.value = {
    id: node.id,
    parent_id: node.parent_id || '',
    name: node.name,
    score: node.score ?? '',
    score_type: node.score_type || 'fixed',
    score_config: node.score_config ? (typeof node.score_config === 'string' ? node.score_config : JSON.stringify(node.score_config, null, 2)) : '',
    description: node.description || ''
  }
  dialogMode.value = 'edit'
  dialogVisible.value = true
}

async function saveMetric() {
  if (!form.value.name) return ElMessage.warning('名称不能为空')
  if (dialogMode.value === 'add' && !form.value.parent_id) return ElMessage.warning('请选择所属二级分类')
  saving.value = true
  try {
    const payload = {
      parent_id: form.value.parent_id || null,
      name: form.value.name,
      score: form.value.score === '' ? null : Number(form.value.score),
      score_type: form.value.score_type,
      description: form.value.description,
      score_config: form.value.score_config ? JSON.parse(form.value.score_config) : null
    }
    if (dialogMode.value === 'add') {
      await ax.post('/metrics', payload)
    } else {
      await ax.put(`/metrics/${form.value.id}`, payload)
    }
    ElMessage.success(dialogMode.value === 'add' ? '新增成功' : '更新成功')
    dialogVisible.value = false
    fetchTree()
  } catch (e) {
    const msg = e.response?.data?.message || e.message
    ElMessage.error('操作失败：' + msg)
  } finally { saving.value = false }
}

async function deleteMetric(node) {
  await ElMessageBox.confirm(`确定删除「${node.name}」吗？若有子项将一并删除。`, '删除确认', { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' })
  try {
    await ax.delete(`/metrics/${node.id}`)
    ElMessage.success('已删除')
    fetchTree()
  } catch (e) { ElMessage.error(e.response?.data?.message || '删除失败') }
}

function flatParentOptions(nodes) {
  const opts = []
  for (const l1 of nodes || []) {
    for (const l2 of l1.children || []) {
      opts.push({ value: l2.id, label: `${l1.name} / ${l2.name}` })
    }
  }
  return opts
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div class="page-title">指标管理</div>
      <div class="head-actions">
        <button v-if="canWrite" class="btn-primary" @click="openAdd()">+ 新增顶级指标</button>
        <button
          v-if="canWrite"
          type="button"
          class="btn-ai-import is-shelved"
          aria-disabled="true"
          title="AI 智能导入暂时封存，恢复后会在此处开放"
          @click="notifyAiShelved"
        >
          <span class="ai-icon" aria-hidden="true"></span>
          AI 智能导入
          <span class="soon-badge">
            <span class="soon-badge__dot" aria-hidden="true"></span>敬请期待
          </span>
        </button>
      </div>
    </div>

    <!-- 评分标准的维护归院级。校级保留只读视图用于查看全校通用标准；
         先把原因说清楚，而不是让管理员点了一圈才发现按钮都不见了。 -->
    <div v-if="!canWrite" class="readonly-note">
      <span>校级为只读视图：评分标准由各学院维护，此处可查看全校通用标准。</span>
    </div>

    <div class="tree-wrap" v-if="!loading">
      <div v-if="!tree.length" class="empty">暂无指标数据</div>
      <div v-for="l1 in tree" :key="l1.id" class="l1-block">
        <!-- 一级 -->
        <div class="tree-row l1-row">
          <div class="row-left" @click="toggleExpand(l1.id)">
            <span class="expand-icon">{{ expandedKeys.has(l1.id) ? '▾' : '▸' }}</span>
            <span class="node-name">{{ l1.name }}</span>
            <span v-if="l1.score != null" class="node-score">{{ l1.score }}分</span>
          </div>
          <div v-if="canWrite" class="row-ops">
            <button class="op-btn" @click="openEdit(l1)">编辑</button>
            <button class="op-btn danger" @click="deleteMetric(l1)">删除</button>
          </div>
        </div>

        <!-- 二级 -->
        <div v-if="expandedKeys.has(l1.id)" class="l2-list">
          <div v-for="l2 in (l1.children || [])" :key="l2.id">
            <div class="tree-row l2-row">
              <div class="row-left" @click="toggleExpand(l2.id)">
                <span class="expand-icon">{{ (l2.children?.length) ? (expandedKeys.has(l2.id) ? '▾' : '▸') : '·' }}</span>
                <span class="node-name">{{ l2.name }}</span>
                <span v-if="l2.score != null" class="node-score">{{ l2.score }}分</span>
                <span class="node-type">{{ l2.score_type }}</span>
              </div>
              <div v-if="canWrite" class="row-ops">
                <button class="op-btn" @click="openAdd(l2.id)">+ 子项</button>
                <button class="op-btn" @click="openEdit(l2)">编辑</button>
                <button class="op-btn danger" @click="deleteMetric(l2)">删除</button>
              </div>
            </div>

            <!-- 三级 -->
            <div v-if="expandedKeys.has(l2.id) && l2.children?.length" class="l3-list">
              <div v-for="l3 in l2.children" :key="l3.id" class="tree-row l3-row">
                <div class="row-left">
                  <span class="expand-icon">·</span>
                  <span class="node-name">{{ l3.name }}</span>
                  <span v-if="l3.score != null" class="node-score">{{ l3.score }}分</span>
                  <span class="node-type">{{ l3.score_type }}</span>
                </div>
                <div v-if="canWrite" class="row-ops">
                  <button class="op-btn" @click="openEdit(l3)">编辑</button>
                  <button class="op-btn danger" @click="deleteMetric(l3)">删除</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div v-else class="loading-hint">加载中…</div>

    <!-- 新增/编辑弹窗 -->
    <div v-if="dialogVisible" class="modal-mask" @click.self="dialogVisible = false">
      <div class="modal">
        <div class="modal-head">{{ dialogMode === 'add' ? '新增指标' : '编辑指标' }}</div>
        <div class="modal-body">
          <div class="form-row">
            <label>所属二级分类</label>
            <select v-model="form.parent_id" class="form-select">
              <option value="" disabled>请选择二级分类</option>
              <option v-for="opt in flatParentOptions(tree)" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>指标名称 *</label>
            <input v-model="form.name" class="form-input" placeholder="请输入名称" />
          </div>
          <div class="form-row">
            <label>分值上限</label>
            <input v-model="form.score" class="form-input" type="number" placeholder="如：10" />
          </div>
          <div class="form-row">
            <label>分值类型</label>
            <select v-model="form.score_type" class="form-select">
              <option value="fixed">fixed（固定分）</option>
              <option value="tiered">tiered（分档）</option>
              <option value="formula">formula（公式，如课程平均分）</option>
            </select>
          </div>
          <div class="form-row">
            <label>分值配置（JSON，选填）</label>
            <textarea v-model="form.score_config" class="form-textarea" rows="4" placeholder='{"national":[8,7,6,5,4],...}'></textarea>
          </div>
          <div class="form-row">
            <label>描述说明</label>
            <input v-model="form.description" class="form-input" placeholder="简要说明（选填）" />
          </div>
        </div>
        <div class="modal-foot">
          <button class="btn-secondary" @click="dialogVisible = false">取消</button>
          <button class="btn-primary" @click="saveMetric" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>

    <!-- AI 智能导入弹窗 -->
    <div v-if="importDialogVisible" class="modal-mask" @click.self="importDialogVisible = false">
      <div class="modal modal-lg">
        <div class="modal-head">
          <span>AI 智能导入</span>
          <div class="step-bar">
            <span :class="['step-dot', { active: importStep === 'upload', done: importStep !== 'upload' }]">1</span>
            <span class="step-line" :class="{ done: importStep !== 'upload' }"></span>
            <span :class="['step-dot', { active: importStep === 'parsing', done: importStep === 'preview' }]">2</span>
            <span class="step-line" :class="{ done: importStep === 'preview' }"></span>
            <span :class="['step-dot', { active: importStep === 'preview' }]">3</span>
          </div>
        </div>

        <!-- 步骤 1：上传 -->
        <div v-if="importStep === 'upload'" class="modal-body">
          <div class="upload-zone" @click="$refs.aiFileInput.click()" @dragover.prevent @drop.prevent="handleDrop">
            <div class="upload-icon">+</div>
            <div class="upload-text">点击或拖拽文件到此处</div>
            <div class="upload-hint">支持 .docx / .pdf 格式</div>
            <input ref="aiFileInput" type="file" accept=".docx,.pdf" style="display:none" @change="handleFileChange" />
          </div>
          <div v-if="importFile" class="file-info">
            <span class="file-name">{{ importFile.name }}</span>
            <span class="file-size">{{ (importFile.size / 1024).toFixed(1) }} KB</span>
            <button class="file-remove" @click="importFile = null">&times;</button>
          </div>
        </div>

        <!-- 步骤 2：解析中 -->
        <div v-else-if="importStep === 'parsing'" class="modal-body parsing-body">
          <div class="parsing-spinner"></div>
          <div class="parsing-text">AI 正在解析文档，请稍候…</div>
          <div class="parsing-hint">通常需要 10-30 秒</div>
        </div>

        <!-- 步骤 3：预览确认（左右分栏）-->
        <div v-else-if="importStep === 'preview'" class="modal-body preview-body">
          <div class="import-preview">
            <!-- 左侧：分类树 -->
            <div class="preview-sidebar">
              <div class="sidebar-title">识别到的分类</div>
              <div
                class="sidebar-item"
                :class="{ active: !selectedCategory }"
                @click="selectedCategory = null"
              >
                全部分类
                <span class="sidebar-count">{{ (importParsed.metrics || []).length }}</span>
              </div>
              <div v-for="c1 in groupedCategories.level1" :key="c1.name">
                <div
                  class="sidebar-item level-1"
                  :class="{ active: selectedCategory === c1.name }"
                  @click="selectedCategory = c1.name"
                >
                  {{ c1.name }}
                </div>
                <div
                  v-for="c2 in groupedCategories.level2.filter(c => c.parent_name === c1.name)"
                  :key="c2.name"
                  class="sidebar-item level-2"
                  :class="{ active: selectedCategory === c2.name }"
                  @click="selectedCategory = c2.name"
                >
                  {{ c2.name }}
                </div>
              </div>
            </div>

            <!-- 右侧：指标表格 -->
            <div class="preview-main">
              <div class="main-header">
                <span>指标列表</span>
                <span class="main-count">共 {{ filteredMetrics.length }} 条</span>
              </div>
              <div v-if="!filteredMetrics.length" class="empty-hint">该分类下暂无指标</div>
              <div v-for="(m, idx) in filteredMetrics" :key="idx" class="metric-card">
                <div class="metric-head">
                  <span class="metric-name">{{ m.name }}</span>
                  <span class="metric-type" :class="m.score_type">{{ m.score_type }}</span>
                  <span v-if="m.is_deduction" class="metric-tag tag-deduct">扣分</span>
                  <span v-if="m.is_one_time" class="metric-tag tag-once">仅一次</span>
                </div>
                <div class="metric-detail">
                  <span class="detail-score" :class="{ deduct: m.is_deduction }">
                    {{ m.is_deduction ? '' : '+' }}{{ m.score_value }}分
                  </span>
                  <span v-if="m.max_score" class="detail-max">上限 {{ m.max_score }}分</span>
                </div>
                <!-- 分档详情 -->
                <div v-if="m.score_type === 'tiered' && m.score_config" class="tiered-detail">
                  <div v-for="(tiers, level) in m.score_config" :key="level" class="tiered-row">
                    <span class="tiered-level">{{ levelLabel(level) }}：</span>
                    <span v-for="(val, rank) in tiers" :key="rank" class="tiered-item">
                      {{ rank }} {{ val }}分
                    </span>
                  </div>
                </div>
                <div v-if="m.description" class="metric-desc">{{ m.description }}</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 底部按钮 -->
        <div class="modal-foot">
          <button class="btn-secondary" @click="importDialogVisible = false">取消</button>
          <button v-if="importStep === 'upload'" class="btn-primary" :disabled="!importFile" @click="startParse">
            开始解析
          </button>
          <button v-if="importStep === 'preview'" class="btn-primary" :disabled="importConfirming" @click="confirmImport">
            {{ importConfirming ? '导入中…' : '确认导入' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 全局 style.css 的 .page-head 引用了 pageFadeUp，但该 keyframes 只定义在各组件的
   scoped 块里；scoped 会被 Vue 重命名，无法供全局规则取用，所以那几处入场动效
   一直是死代码。这里就近声明一次，让本页页头真正动起来。 */
@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}
.page-head {
  animation: pageFadeUp 0.38s var(--motion-ease-out) both;
}

/* 只读说明条：与「敬请期待」的虚线区分开——这里是「你能看但不能改」，
   不是「还没做」，所以用实线边框。 */
.readonly-note {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 32px 16px;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-left: 3px solid var(--text-3);
  border-radius: 8px;
  background: var(--bg-sub);
  color: var(--text-2);
  font-size: 13px;
  line-height: 1.6;
  animation: pageFadeUp 0.42s var(--motion-ease-out) 0.08s both;
}

/* 加宽弹窗（预览步骤需要更多空间） */
.modal-lg {
  width: 920px;
  max-width: 95vw;
}

/* 步骤指示器 */
.step-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.step-dot {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--bg-sub);
  border: 2px solid var(--border);
  color: var(--text-3);
  font-size: 12px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}
.step-dot.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.step-dot.done {
  background: var(--green);
  border-color: var(--green);
  color: #fff;
}
.step-line {
  width: 32px;
  height: 2px;
  background: var(--border);
  transition: background 0.2s;
}
.step-line.done {
  background: var(--green);
}

/* 文件上传区 */
.upload-zone {
  border: 2px dashed var(--border);
  border-radius: 10px;
  padding: 48px 24px;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.upload-zone:hover {
  border-color: var(--accent);
  background: rgba(200, 57, 43, 0.04);
}
.upload-icon {
  font-size: 36px;
  color: var(--text-3);
  margin-bottom: 12px;
  line-height: 1;
}
.upload-text {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
  margin-bottom: 6px;
}
.upload-hint {
  font-size: 13px;
  color: var(--text-3);
}
.file-info {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 8px 12px;
  background: var(--bg-sub);
  border-radius: 6px;
  font-size: 13px;
}
.file-name {
  color: var(--text-1);
  font-weight: 500;
  flex: 1;
}
.file-size {
  color: var(--text-3);
}
.file-remove {
  background: none;
  border: none;
  color: var(--text-3);
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  padding: 0 4px;
}
.file-remove:hover { color: var(--accent); }

/* 解析中 */
.parsing-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 56px 24px;
  gap: 16px;
}
.parsing-spinner {
  width: 40px;
  height: 40px;
  border: 3px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
.parsing-text {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-1);
}
.parsing-hint {
  font-size: 13px;
  color: var(--text-3);
}

/* 预览：左右分栏 */
.preview-body {
  padding: 0;
  max-height: 70vh;
  overflow: hidden;
}
.import-preview {
  display: flex;
  height: 70vh;
  max-height: 70vh;
}

/* 左侧分类树 */
.preview-sidebar {
  width: 200px;
  min-width: 200px;
  border-right: 1px solid var(--border);
  overflow-y: auto;
  padding: 12px 0;
}
.sidebar-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-3);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 0 14px 8px;
}
.sidebar-item {
  padding: 8px 14px;
  font-size: 13px;
  color: var(--text-1);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  transition: background 0.1s;
  border-left: 3px solid transparent;
}
.sidebar-item:hover { background: var(--bg-hover); }
.sidebar-item.active {
  background: rgba(200, 57, 43, 0.08);
  border-left-color: var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.sidebar-item.level-1 {
  font-weight: 600;
  font-size: 13px;
}
.sidebar-item.level-2 {
  padding-left: 26px;
  font-size: 12px;
  color: var(--text-2);
}
.sidebar-count {
  font-size: 11px;
  background: var(--bg-sub);
  padding: 1px 6px;
  border-radius: 10px;
  color: var(--text-3);
}

/* 右侧指标表格 */
.preview-main {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px;
}
.main-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
}
.main-count {
  color: var(--text-3);
  font-weight: 400;
  font-size: 12px;
}
.empty-hint {
  text-align: center;
  color: var(--text-3);
  padding: 40px;
  font-size: 14px;
}
.metric-card {
  background: var(--bg-sub);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 14px;
  margin-bottom: 10px;
  transition: box-shadow 0.15s;
}
.metric-card:hover {
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
}
.metric-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.metric-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
  flex: 1;
}
.metric-type {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 4px;
  font-weight: 600;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-2);
}
.metric-type.tiered {
  background: rgba(200, 57, 43, 0.1);
  border-color: rgba(200, 57, 43, 0.25);
  color: var(--accent);
}
.metric-type.formula {
  background: rgba(46, 125, 82, 0.1);
  border-color: rgba(46, 125, 82, 0.25);
  color: var(--green);
}
.metric-tag {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  font-weight: 500;
}
.tag-deduct {
  background: rgba(200, 57, 43, 0.08);
  color: var(--accent);
}
.tag-once {
  background: rgba(100, 100, 100, 0.08);
  color: var(--text-2);
}
.metric-detail {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 4px;
}
.detail-score {
  font-size: 16px;
  font-weight: 700;
  color: var(--green);
}
.detail-score.deduct {
  color: var(--accent);
}
.detail-max {
  font-size: 12px;
  color: var(--text-3);
}

/* 分档展开面板 */
.tiered-detail {
  margin-top: 6px;
  padding: 8px 10px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 12px;
}
.tiered-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 4px;
  align-items: center;
}
.tiered-row:last-child { margin-bottom: 0; }
.tiered-level {
  font-weight: 600;
  color: var(--text-2);
  min-width: 40px;
}
.tiered-item {
  color: var(--text-1);
  padding: 1px 0;
}
.metric-desc {
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.5;
}
</style>
