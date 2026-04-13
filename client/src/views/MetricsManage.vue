<script setup>
import { ref, onMounted } from 'vue'
import axios from 'axios'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Loading } from '@element-plus/icons-vue'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'
const ax = axios.create({ baseURL: API })
ax.interceptors.request.use(cfg => {
  const t = localStorage.getItem('token')
  if (t) cfg.headers.Authorization = `Bearer ${t}`
  return cfg
})

const tree = ref([])
const loading = ref(false)

const dialogVisible = ref(false)
const dialogMode = ref('add')
const form = ref({ id: null, parent_id: '', name: '', score: '', score_type: 'fixed', score_config: '', description: '' })
const saving = ref(false)
const expandedKeys = ref(new Set())

// ---- AI 导入 ----
const userRole = ref(JSON.parse(localStorage.getItem('user') || '{}').role || '')
const importDialogVisible = ref(false)
const importStep = ref('upload') // 'upload' | 'parsing' | 'preview'
const importFile = ref(null)
const importParsed = ref({ categories: [], metrics: [] })
const importConfirming = ref(false)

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
    const user = JSON.parse(localStorage.getItem('user') || '{}')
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

async function fetchTree() {
  loading.value = true
  try {
    const res = await ax.get('/metrics')
    tree.value = res.data.data || res.data || []
  } catch { ElMessage.error('加载指标失败') }
  finally { loading.value = false }
}

onMounted(fetchTree)

function toggleExpand(id) {
  if (expandedKeys.value.has(id)) expandedKeys.value.delete(id)
  else expandedKeys.value.add(id)
}

function openAdd(parentId = null) {
  form.value = { id: null, parent_id: parentId || '', name: '', score: '', score_type: 'fixed', score_config: '', description: '' }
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

function flatParentOptions(nodes, depth = 0) {
  const opts = []
  for (const n of nodes) {
    opts.push({ value: n.id, label: '　'.repeat(depth) + n.name })
    if (n.children?.length) opts.push(...flatParentOptions(n.children, depth + 1))
  }
  return opts
}
</script>

<template>
  <div class="page">
    <div class="page-head">
      <div class="page-title">指标管理</div>
      <div class="head-actions">
        <button class="btn-primary" @click="openAdd()">+ 新增顶级指标</button>
        <button
          v-if="userRole === 'college_admin' || userRole === 'school_admin'"
          class="btn-ai-import"
          @click="openImportDialog"
        >
          <span class="ai-icon"></span>
          AI 智能导入
        </button>
      </div>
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
          <div class="row-ops">
            <button class="op-btn" @click="openAdd(l1.id)">+ 子项</button>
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
              <div class="row-ops">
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
                <div class="row-ops">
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
            <label>所属分类（留空为顶级）</label>
            <select v-model="form.parent_id" class="form-select">
              <option value="">— 顶级 —</option>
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
              <option value="cumulative">cumulative（累加）</option>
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
  </div>
</template>

<template>
  <div class="page">
    <div class="page-head">
      <div class="page-title">指标管理</div>
      <div class="head-actions">
        <button class="btn-primary" @click="openAdd()">+ 新增顶级指标</button>
        <button
          v-if="userRole === 'college_admin' || userRole === 'school_admin'"
          class="btn-ai-import"
          @click="openImportDialog"
        >
          <span class="ai-icon"></span>
          AI 智能导入
        </button>
      </div>
    </div>

    <!-- AI 导入对话框 -->
    <el-dialog v-model="importDialogVisible" title="AI 智能识别导入指标" width="720px" :close-on-click-modal="false" destroy-on-close>
      <!-- Step: upload -->
      <div v-if="importStep === 'upload'" class="import-upload">
        <div class="upload-zone">
          <input type="file" accept=".docx,.pdf" @change="handleFileChange" class="file-input" />
          <p v-if="importFile" class="file-name">已选择：{{ importFile.name }}</p>
        </div>
        <p class="import-hint">上传综测评价办法文档（.docx 或 .pdf），AI 将自动识别指标结构并生成评分规则。</p>
      </div>

      <!-- Step: parsing -->
      <div v-if="importStep === 'parsing'" class="import-parsing">
        <el-icon class="is-loading ai-spinner"><Loading /></el-icon>
        <h3>AI 正在深度解析文档</h3>
        <p>智能算法正在分析文档结构和评分规则，请稍候...</p>
        <div class="progress-bar">
          <div class="progress-fill"></div>
        </div>
      </div>

      <!-- Step: preview -->
      <div v-if="importStep === 'preview'" class="import-preview">
        <div class="preview-summary">
          <div class="summary-stats">
            <span class="stat-card">
              <span class="stat-number">{{ importParsed.categories.length }}</span>
              <span class="stat-label">个分类</span>
            </span>
            <span class="stat-divider"></span>
            <span class="stat-card">
              <span class="stat-number">{{ importParsed.metrics.length }}</span>
              <span class="stat-label">条指标</span>
            </span>
          </div>
          <p class="preview-note">请仔细核对识别结果，确认无误后点击导入。如需修改可直接在表格中编辑。</p>
        </div>
        <div class="metrics-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>分类</th>
                <th>指标名称</th>
                <th>类型</th>
                <th>分值</th>
                <th>上限</th>
                <th>扣分项</th>
                <th>一次性</th>
                <th>证明材料</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="metric in importParsed.metrics" :key="metric.id || metric.name" class="metric-row">
                <td class="category-cell">{{ metric.category_name }}</td>
                <td class="name-cell">{{ metric.name }}</td>
                <td class="type-cell">
                  <span class="badge" :class="'badge-' + metric.score_type">
                    {{ metric.score_type === 'fixed' ? '固定分' : metric.score_type === 'tiered' ? '分档' : '公式' }}
                  </span>
                </td>
                <td class="score-cell">{{ metric.score_value }}</td>
                <td class="max-score-cell">{{ metric.max_score }}</td>
                <td class="deduction-cell">{{ metric.is_deduction ? '是' : '否' }}</td>
                <td class="one-time-cell">{{ metric.is_one_time ? '是' : '否' }}</td>
                <td class="proof-cell">{{ metric.requires_proof ? '需要' : '无需' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <template #footer>
        <el-button @click="importDialogVisible = false">取消</el-button>
        <el-button v-if="importStep === 'upload'" type="primary" @click="startParse" :disabled="!importFile" class="btn-glow">
          开始智能解析
        </el-button>
        <el-button v-if="importStep === 'preview'" type="success" @click="confirmImport" :loading="importConfirming" class="btn-glow">
          确认导入指标
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page { padding: 40px 48px; background: var(--bg, #FAFAF8); min-height: 100vh; }
.page-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 28px; }
.page-title { font-family: 'Noto Serif SC', serif; font-size: 22px; font-weight: 700; color: var(--text, #1A1A1A); }
.btn-primary { background: var(--accent, #C8392B); color: #fff; border: none; padding: 8px 18px; font-size: 13px; cursor: pointer; letter-spacing: 0.5px; transition: opacity 0.15s; }
.btn-primary:hover { opacity: 0.88; }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-secondary { background: none; border: 1px solid var(--border, #E0DED8); padding: 8px 16px; font-size: 13px; color: var(--text-sub, #444); cursor: pointer; transition: all 0.15s; }
.btn-secondary:hover { border-color: var(--text, #1A1A1A); color: var(--text, #1A1A1A); }
.tree-wrap { border: 1px solid var(--border, #E0DED8); }
.empty { padding: 40px; text-align: center; color: var(--text-muted, #888); font-size: 13px; }
.loading-hint { padding: 40px; text-align: center; color: var(--text-muted, #888); font-size: 13px; }
.l1-block { border-bottom: 1px solid var(--border, #E0DED8); }
.l1-block:last-child { border-bottom: none; }
.tree-row { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; transition: background 0.12s; }
.tree-row:hover { background: var(--bg-hover, #F0EFEC); }
.l1-row { background: var(--bg-sub, #F4F3F0); font-weight: 600; }
.l2-row { padding-left: 32px; }
.l3-row { padding-left: 56px; background: #FAFAF8; }
.row-left { display: flex; align-items: center; gap: 8px; cursor: pointer; flex: 1; }
.expand-icon { font-size: 12px; color: var(--text-muted, #888); width: 14px; }
.node-name { font-size: 13px; color: var(--text, #1A1A1A); }
.node-score { font-size: 11px; color: var(--accent, #C8392B); background: #fde8e6; padding: 1px 6px; }
.node-type { font-size: 10px; color: var(--text-muted, #888); background: var(--bg-sub, #F4F3F0); padding: 1px 6px; letter-spacing: 0.5px; }
.row-ops { display: flex; gap: 4px; }
.op-btn { background: none; border: none; font-size: 12px; color: var(--text-muted, #888); cursor: pointer; padding: 2px 6px; transition: color 0.15s; }
.op-btn:hover { color: var(--text, #1A1A1A); }
.op-btn.danger:hover { color: var(--accent, #C8392B); }
.l2-list { border-top: 1px solid var(--border, #E0DED8); }
.l3-list { border-top: 1px solid #ECEAE4; }
.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 500; display: flex; align-items: center; justify-content: center; }
.modal { background: var(--bg, #FAFAF8); width: 500px; max-height: 90vh; overflow-y: auto; border: 1px solid var(--border, #E0DED8); }
.modal-head { padding: 20px 24px 0; font-family: 'Noto Serif SC', serif; font-size: 16px; font-weight: 700; color: var(--text, #1A1A1A); }
.modal-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }
.modal-foot { padding: 0 24px 20px; display: flex; gap: 10px; justify-content: flex-end; }
.form-row { display: flex; flex-direction: column; gap: 5px; }
.form-row label { font-size: 11px; color: var(--text-muted, #888); letter-spacing: 0.5px; }
.form-input { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; }
.form-input:focus { border-color: var(--text, #1A1A1A); }
.form-select { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); font-size: 13px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; cursor: pointer; }
.form-textarea { padding: 8px 10px; border: 1px solid var(--border, #E0DED8); font-size: 12px; color: var(--text, #1A1A1A); background: var(--bg, #FAFAF8); outline: none; resize: vertical; font-family: monospace; }
.form-textarea:focus { border-color: var(--text, #1A1A1A); }

@keyframes pageFadeUp {
  from { opacity: 0; transform: translateY(14px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* AI Import Styles */
.btn-ai-import {
  background: linear-gradient(135deg, #1a237e 0%, #3949ab 100%);
  color: #ffd700;
  border: none;
  padding: 10px 22px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 8px;
  letter-spacing: 0.5px;
  transition: all 0.3s cubic-bezier(0.22,1,0.36,1);
  box-shadow: 0 4px 12px rgba(26, 35, 126, 0.3);
}

.btn-ai-import::before {
  content: '';
  position: absolute;
  top: 0;
  left: -100%;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, transparent, rgba(255,215,0,0.2), transparent);
  transition: left 0.5s;
}

.btn-ai-import:hover::before {
  left: 100%;
}

.btn-ai-import:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(26, 35, 126, 0.4);
}

.ai-icon {
  width: 16px;
  height: 16px;
  border: 2px solid currentColor;
  border-radius: 50%;
  position: relative;
  background: radial-gradient(circle at 30% 30%, currentColor 20%, transparent 20%);
}

.ai-icon::after {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 6px;
  height: 6px;
  background: currentColor;
  clip-path: polygon(0 0, 100% 50%, 0 100%);
}

.head-actions {
  display: flex;
  gap: 12px;
}

/* Import Dialog Styles */
.import-upload .upload-zone {
  border: 2px dashed #3949ab;
  border-radius: 12px;
  padding: 40px 20px;
  text-align: center;
  margin-bottom: 20px;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
  transition: all 0.3s ease;
}

.import-upload .upload-zone:hover {
  border-color: #1a237e;
  background: linear-gradient(135deg, #f0f2ff 0%, #ffffff 100%);
}

.file-input {
  display: block;
  margin: 0 auto 16px;
  padding: 12px 20px;
  background: linear-gradient(135deg, #1a237e 0%, #3949ab 100%);
  color: #ffd700;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.3s ease;
}

.file-input:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(26, 35, 126, 0.4);
}

.import-hint {
  color: #546e7a;
  font-size: 14px;
  line-height: 1.6;
  margin: 0;
  padding: 0 20px;
}

.file-name {
  font-size: 13px;
  color: #1a237e;
  margin-top: 8px;
  font-weight: 500;
}

.import-parsing {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 24px;
  padding: 60px 20px;
  text-align: center;
}

.ai-spinner {
  font-size: 48px;
  color: #1a237e;
  animation: spin 1.2s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.import-parsing h3 {
  font-family: 'Playfair Display', serif;
  font-size: 20px;
  color: #1a237e;
  margin: 0;
  font-weight: 600;
}

.import-parsing p {
  color: #546e7a;
  font-size: 14px;
  margin: 0;
}

.progress-bar {
  width: 200px;
  height: 4px;
  background: #e8eaf6;
  border-radius: 2px;
  overflow: hidden;
  position: relative;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #1a237e, #ffd700, #1a237e);
  background-size: 200% 100%;
  animation: progressWave 2s ease-in-out infinite;
  border-radius: 2px;
}

@keyframes progressWave {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

.import-preview .preview-summary {
  padding: 20px;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
  border-radius: 12px;
  margin-bottom: 24px;
  border: 1px solid #e8eaf6;
}

.summary-stats {
  display: flex;
  align-items: center;
  gap: 20px;
  margin-bottom: 16px;
}

.stat-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.stat-number {
  font-size: 28px;
  font-weight: 700;
  color: #1a237e;
  font-family: 'Playfair Display', serif;
}

.stat-label {
  font-size: 12px;
  color: #546e7a;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.stat-divider {
  width: 1px;
  height: 30px;
  background: #e8eaf6;
}

.preview-note {
  color: #546e7a;
  font-size: 13px;
  line-height: 1.5;
  margin: 0;
}

.metrics-table {
  max-height: 400px;
  overflow-y: auto;
  border: 1px solid #e8eaf6;
  border-radius: 8px;
}

.data-table {
  width: 100%;
  border-collapse: collapse;
  background: white;
}

.data-table th {
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
  padding: 16px 12px;
  text-align: left;
  font-weight: 600;
  color: #1a237e;
  font-size: 13px;
  border-bottom: 2px solid #e8eaf6;
  position: sticky;
  top: 0;
  z-index: 10;
}

.data-table td {
  padding: 12px;
  border-bottom: 1px solid #f0f0f0;
  font-size: 13px;
  color: #424242;
}

.metric-row:hover {
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
}

.category-cell {
  font-weight: 500;
  color: #1a237e;
}

.badge {
  padding: 4px 10px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.badge-fixed { background: #e8eaf6; color: #1a237e; }
.badge-tiered { background: #fff8e1; color: #f57f17; }
.badge-formula { background: #e0f2f1; color: #00695c; }

.btn-glow {
  position: relative;
  overflow: hidden;
}

.btn-glow::after {
  content: '';
  position: absolute;
  top: 0;
  left: -100%;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent);
  transition: left 0.5s;
}

.btn-glow:hover::after {
  left: 100%;
}

.page-head { animation: pageFadeUp 0.38s cubic-bezier(0.22,1,0.36,1) both; }
.tree-wrap  { animation: pageFadeUp 0.42s cubic-bezier(0.22,1,0.36,1) 0.08s both; }
.import-dialog { animation: pageFadeUp 0.4s cubic-bezier(0.22,1,0.36,1) 0.1s both; }
</style>
