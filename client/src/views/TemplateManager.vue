<template>
  <div class="template-manager-page">
    <!-- 页面头部 -->
    <div class="page-head">
      <div class="page-title">模板管理</div>
      <div class="head-actions">
        <el-button-group>
          <el-button type="primary" @click="showImportDialog = true">
            <el-icon><Upload /></el-icon>
            导入模板
          </el-button>

          <el-button type="success" @click="exportCurrentTemplate">
            <el-icon><Download /></el-icon>
            导出当前模板
          </el-button>
        </el-button-group>
      </div>
    </div>

    <!-- 预设模板市场 -->
    <div class="preset-templates-section">
      <h3>预设模板市场</h3>

      <div class="templates-grid">
        <div
          v-for="template in presetTemplates"
          :key="template.id"
          class="template-card"
        >
          <div class="card-header">
            <h4>{{ template.name }}</h4>
            <div class="rating">
              <el-rate
                v-model="template.rating"
                disabled
                show-score
                text-color="#ff9900"
                score-template="{value}分"
              />
            </div>
          </div>

          <p class="description">{{ template.description }}</p>

          <div class="template-stats">
            <span class="stat">
              <el-icon><Folder /></el-icon>
              {{ template.category_count }}个分类
            </span>
            <span class="stat">
              <el-icon><Document /></el-icon>
              {{ template.metric_count }}条指标
            </span>
            <span class="stat">
              <el-icon><TrendCharts /></el-icon>
              {{ template.download_count }}次下载
            </span>
          </div>

          <div class="card-actions">
            <el-button
              size="small"
              type="primary"
              @click="downloadPresetTemplate(template.id)"
            >
              下载模板
            </el-button>

            <el-button
              size="small"
              @click="previewTemplate(template.id)"
            >
              预览
            </el-button>
          </div>
        </div>
      </div>
    </div>

    <!-- 模板预览 -->
    <el-dialog v-model="showPreviewDialog" :title="previewTitle" width="760px" destroy-on-close>
      <div v-if="previewData" class="preview-section preview-dialog-content">
        <div class="preview-stats">
          <span>分类数：{{ previewData.structure.categories.length }}</span>
          <span>指标数：{{ previewData.structure.metrics.length }}</span>
          <span>版本：{{ previewData.version }}</span>
        </div>
        <el-table :data="previewData.structure.metrics.slice((previewPage - 1) * previewMetricLimit, previewPage * previewMetricLimit)" size="small" max-height="420">
          <el-table-column prop="name" label="指标名称" min-width="220" />
          <el-table-column prop="category_name" label="所属分类" min-width="160" />
          <el-table-column prop="score_type" label="类型" width="100" />
          <el-table-column prop="score_value" label="分值" width="80" />
        </el-table>
        <el-pagination v-if="previewData.structure.metrics.length > previewMetricLimit" layout="prev, pager, next" :page-size="previewMetricLimit" :total="previewData.structure.metrics.length" @current-change="previewPage = $event" />
      </div>
    </el-dialog>

    <!-- 导入模板对话框 -->
    <el-dialog
      v-model="showImportDialog"
      title="导入模板"
      width="600px"
      destroy-on-close
    >
      <div class="import-options">
        <div class="option-section">
          <h4>选择导入方式</h4>

          <div class="import-methods">
            <el-radio-group v-model="importMethod">
              <el-radio label="file">从文件导入</el-radio>
              <el-radio label="url">从URL导入</el-radio>
              <el-radio label="paste">粘贴JSON</el-radio>
            </el-radio-group>
          </div>
        </div>

        <!-- 文件导入 -->
        <div v-if="importMethod === 'file'" class="import-content">
          <div class="file-upload-zone">
            <input
              type="file"
              accept=".json"
              @change="handleFileChange"
              ref="fileInput"
              style="display: none"
            />

            <div
              class="upload-area"
              @click="$refs.fileInput.click()"
              @dragover.prevent
              @drop.prevent="handleDrop"
            >
              <el-icon class="upload-icon"><UploadFilled /></el-icon>
              <p>点击或拖拽文件到此处上传</p>
              <p class="hint">支持JSON格式，最大10MB</p>
            </div>

            <div v-if="selectedFile" class="file-info">
              <el-icon class="file-icon"><Document /></el-icon>
              <span>{{ selectedFile.name }}</span>
              <span class="file-size">({{ formatFileSize(selectedFile.size) }})</span>
              <el-button
                size="small"
                type="text"
                @click="clearSelectedFile"
              >
                清除
              </el-button>
            </div>
          </div>
        </div>

        <!-- URL导入 -->
        <div v-if="importMethod === 'url'" class="import-content">
          <el-form>
            <el-form-item label="模板URL">
              <el-input
                v-model="importUrl"
                placeholder="请输入模板文件的URL地址"
                clearable
              />
              <div class="url-hint">仅支持 HTTPS；外部来源必须由管理员配置 URL 白名单。</div>
              <el-button
                type="primary"
                size="small"
                @click="fetchTemplateFromUrl"
                :loading="loading.urlFetch"
                style="margin-top: 8px"
              >
                获取模板
              </el-button>
            </el-form-item>
          </el-form>
        </div>

        <!-- 粘贴JSON -->
        <div v-if="importMethod === 'paste'" class="import-content">
          <el-form>
            <el-form-item label="JSON内容">
              <el-input
                v-model="pasteJson"
                type="textarea"
                rows="8"
                placeholder="请粘贴JSON格式的模板内容"
              />
            </el-form-item>
            <el-form-item>
              <el-button
                type="primary"
                @click="parsePastedJson"
                :loading="loading.jsonParse"
              >
                解析JSON
              </el-button>
            </el-form-item>
          </el-form>
        </div>

        <!-- 解析结果预览 -->
        <div v-if="parsedData" class="preview-section">
          <h5>解析结果预览</h5>
          <div class="preview-stats">
            <span>分类数：{{ parsedData.categories.length }}</span>
            <span>指标数：{{ parsedData.metrics.length }}</span>
            <span>版本：{{ parsedData.templateInfo?.version || '未知' }}</span>
          </div>

          <el-table
            :data="parsedData.categories.slice((categoryPage - 1) * categoryPageSize, categoryPage * categoryPageSize)"
            style="width: 100%"
            size="small"
          >
            <el-table-column prop="name" label="分类名称" />
            <el-table-column prop="level" label="层级" width="60" />
            <el-table-column prop="sort_order" label="排序" width="60" />
          </el-table>

          <el-pagination
            v-if="parsedData.categories.length > 5"
            :current-page="categoryPage"
            :page-size="categoryPageSize"
            :total="parsedData.categories.length"
            layout="pager"
            @current-change="loadMoreCategories"
          />
        </div>
      </div>

      <template #footer>
        <el-button @click="showImportDialog = false">取消</el-button>
        <el-button
          type="primary"
          @click="applyTemplate"
          :disabled="!canApplyTemplate"
          :loading="loading.apply"
        >
          应用模板
        </el-button>
      </template>
    </el-dialog>

    <!-- 应用成功提示 -->
    <el-dialog
      v-model="showSuccessDialog"
      title="应用成功"
      width="400px"
    >
      <div class="success-content">
        <el-icon class="success-icon"><CircleCheck /></el-icon>
        <p>模板已成功应用到系统中！</p>
        <p class="result-info">
          新增分类：{{ applyResult.categoriesCreated }} 个<br/>
          新增指标：{{ applyResult.metricsCreated }} 条
        </p>
      </div>

      <template #footer>
        <el-button type="primary" @click="showSuccessDialog = false">
          确定
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import {
  Upload,
  Download,
  Folder,
  Document,
  TrendCharts,
  UploadFilled,
  CircleCheck
} from '@element-plus/icons-vue'
import templateService from '../services/templateService'
import axios from 'axios'
import { ElMessage } from 'element-plus'
const API = import.meta.env.VITE_API_URL || '/api'

const presetTemplates = ref([])
const showImportDialog = ref(false)
const loading = ref({
  urlFetch: false,
  jsonParse: false,
  apply: false,
  fetchTemplates: false
})

// 导入相关状态
const importMethod = ref('file')
const selectedFile = ref(null)
const importUrl = ref('')
const pasteJson = ref('')

// 解析数据
const parsedData = ref(null)
const categoryPage = ref(1)
const categoryPageSize = 5
const showPreviewDialog = ref(false)
const previewData = ref(null)
const previewTitle = ref('模板预览')
const previewPage = ref(1)
const previewMetricLimit = 10

// 应用结果
const showSuccessDialog = ref(false)
const applyResult = ref({ categoriesCreated: 0, metricsCreated: 0 })

// 计算属性
const canApplyTemplate = computed(() => {
  return parsedData.value !== null
})

// 方法定义

// 获取预设模板列表
const fetchPresetTemplates = async () => {
  try {
    loading.value.fetchTemplates = true
    presetTemplates.value = await templateService.getPresetTemplates()
  } catch (error) {
    console.error('获取预设模板失败:', error)
    ElMessage.error('获取预设模板失败')
  } finally {
    loading.value.fetchTemplates = false
  }
}

// 下载预设模板
const downloadPresetTemplate = async (templateId) => {
  try {
    await templateService.downloadPresetTemplate(templateId)
    ElMessage.success('模板下载成功')
  } catch (error) {
    ElMessage.error(error.message || '下载失败')
  }
}

// 预览模板
const previewTemplate = async (templateId) => {
  try {
    const item = presetTemplates.value.find(template => Number(template.id) === Number(templateId))
    if (!item?.template) throw new Error('模板不存在')
    previewData.value = item.template
    previewTitle.value = `${item.name} · 预览`
    previewPage.value = 1
    showPreviewDialog.value = true
  } catch (error) {
    ElMessage.error(error.message || '预览失败')
  }
}

// 处理文件选择
const handleFileChange = (event) => {
  const file = event.target.files[0]
  if (file) {
    selectedFile.value = file
    parseFile()
  }
}

// 处理文件拖放
const handleDrop = (event) => {
  const files = event.dataTransfer.files
  if (files.length > 0) {
    selectedFile.value = files[0]
    parseFile()
  }
}

// 清除选择的文件
const clearSelectedFile = () => {
  selectedFile.value = null
  parsedData.value = null
  if (fileInput.value) {
    fileInput.value.value = ''
  }
}

// 从URL获取模板
const fetchTemplateFromUrl = async () => {
  if (!importUrl.value) {
    ElMessage.warning('请输入URL地址')
    return
  }

  loading.value.urlFetch = true
  try {
    const result = await templateService.importTemplateFromUrl(importUrl.value.trim())
    parsedData.value = result.data
    ElMessage.success('模板获取并解析成功')
  } catch (error) {
    ElMessage.error(error.message || '获取模板失败')
  } finally {
    loading.value.urlFetch = false
  }
}

// 解析粘贴的JSON
const parsePastedJson = async () => {
  if (!pasteJson.value.trim()) {
    ElMessage.warning('请输入JSON内容')
    return
  }

  loading.value.jsonParse = true
  try {
    const result = await templateService.importTemplateFromString(pasteJson.value)
    parsedData.value = result.data
    categoryPage.value = 1
    ElMessage.success('JSON解析成功')
  } catch (error) {
    ElMessage.error(error.message || 'JSON解析失败')
  } finally {
    loading.value.jsonParse = false
  }
}

// 解析选择的文件
const parseFile = async () => {
  if (!selectedFile.value) return

  try {
    const result = await templateService.importTemplateFromFile(selectedFile.value)
    parsedData.value = result.data
    categoryPage.value = 1
    ElMessage.success('文件解析成功')
  } catch (error) {
    ElMessage.error(error.message || '文件解析失败')
  }
}

// 应用模板
const applyTemplate = async () => {
  if (!parsedData.value) return

  loading.value.apply = true
  try {
    const result = await templateService.applyTemplate(parsedData.value)
    applyResult.value = result.data
    showSuccessDialog.value = true
    parsedData.value = null
    showImportDialog.value = false
  } catch (error) {
    ElMessage.error(error.message || '应用模板失败')
  } finally {
    loading.value.apply = false
  }
}

// 导出当前模板
const exportCurrentTemplate = async () => {
  try {
    // 获取当前指标数据
    const response = await axios.get(`${API}/metrics`)
    const metrics = []
    const categories = []

    // 提取指标和分类数据
    extractMetricsAndCategories(response.data.data, metrics, categories)

    await templateService.exportTemplate(metrics, categories)
    ElMessage.success('模板导出成功')
  } catch (error) {
    console.error('导出模板失败:', error)
    ElMessage.error('导出模板失败')
  }
}

// 递归提取指标和分类
const extractMetricsAndCategories = (tree, metrics, categories) => {
  tree.forEach(item => {
    if (item.level === 1) {
      categories.push({
        name: item.name,
        level: 1,
        parent_id: null,
        sort_order: 0
      })
    }

    if (item.children) {
      item.children.forEach(child => {
        if (child.level === 2) {
          categories.push({
            name: child.name,
            level: 2,
            parent_id: item.id,
            sort_order: 0
          })
        }

        if (child.children) {
          child.children.forEach(grandChild => {
            metrics.push({
              name: grandChild.name,
              category_id: child.id,
              score_type: grandChild.score_type || 'fixed',
              score_value: grandChild.score_value || 0,
              description: grandChild.description || '',
              is_deduction: Boolean(grandChild.is_deduction),
              is_one_time: Boolean(grandChild.is_one_time),
              requires_proof: Boolean(grandChild.requires_proof),
              sort_order: grandChild.sort_order || 0
            })
          })
        }
      })
    }
  })
}

// 加载更多分类（用于分页）
const loadMoreCategories = (page) => {
  categoryPage.value = page
}

// 格式化文件大小
const formatFileSize = (bytes) => {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

// 生命周期钩子
onMounted(() => {
  fetchPresetTemplates()
})

// 组件引用
const fileInput = ref(null)
</script>

<style scoped>
.template-manager-page {
  padding: 40px 48px;
  background: var(--bg, #FAFAF8);
  min-height: 100vh;
}

/* 页面头部 */
.page-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 32px;
}

.page-title {
  font-family: 'Noto Serif SC', serif;
  font-size: 22px;
  font-weight: 700;
  color: var(--text, #1A1A1A);
}

.head-actions {
  display: flex;
  gap: 12px;
}

/* 预设模板区域 */
.preset-templates-section {
  background: white;
  border-radius: 12px;
  padding: 24px;
  border: 1px solid #e8eaf6;
}

.preset-templates-section h3 {
  margin: 0 0 24px 0;
  font-size: 18px;
  color: #1a237e;
  font-weight: 600;
}

.templates-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 20px;
}

.template-card {
  border: 1px solid #e8eaf6;
  border-radius: 8px;
  padding: 20px;
  transition: all 0.3s ease;
  background: white;
}

.template-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.1);
  border-color: #1a237e;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 12px;
}

.card-header h4 {
  margin: 0;
  font-size: 16px;
  color: #1a237e;
  font-weight: 600;
  flex: 1;
}

.rating {
  margin-left: 12px;
}

.description {
  font-size: 13px;
  color: #546e7a;
  line-height: 1.5;
  margin-bottom: 16px;
}

.template-stats {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.stat {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #546e7a;
}

.stat .el-icon {
  color: #1a237e;
}

.card-actions {
  display: flex;
  gap: 8px;
}

/* 导入对话框样式 */
.import-options {
  max-height: 500px;
  overflow-y: auto;
}

.option-section {
  margin-bottom: 24px;
  padding-bottom: 20px;
  border-bottom: 1px solid #e8eaf6;
}

.option-section h4 {
  margin: 0 0 16px 0;
  font-size: 16px;
  color: #1a237e;
  font-weight: 600;
}

.import-methods {
  margin-top: 12px;
}

.import-content {
  margin-bottom: 20px;
}

.upload-area {
  border: 2px dashed #1a237e;
  border-radius: 8px;
  padding: 40px 20px;
  text-align: center;
  cursor: pointer;
  transition: all 0.3s ease;
  background: linear-gradient(135deg, #f8f9ff 0%, #ffffff 100%);
}

.upload-area:hover {
  border-color: #3949ab;
  background: linear-gradient(135deg, #f0f2ff 0%, #ffffff 100%);
}

.upload-icon {
  font-size: 48px;
  color: #1a237e;
  margin-bottom: 16px;
}

.upload-area p {
  margin: 0;
  color: #546e7a;
}

.hint {
  font-size: 12px;
  margin-top: 8px;
  color: #90a4ae;
}

.file-info {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding: 12px;
  background: #f8f9ff;
  border-radius: 6px;
}

.file-icon {
  color: #1a237e;
}

.file-size {
  color: #546e7a;
  font-size: 12px;
}

.preview-section {
  margin-top: 20px;
  padding: 16px;
  background: #f8f9ff;
  border-radius: 8px;
  border: 1px solid #e8eaf6;
}
.url-hint { margin-top: 6px; font-size: 12px; color: var(--text-3, #7b7f87); line-height: 1.4; }
.preview-dialog-content { padding: 0; background: transparent; border: 0; }

.preview-section h5 {
  margin: 0 0 12px 0;
  font-size: 14px;
  color: #1a237e;
  font-weight: 600;
}

.preview-stats {
  display: flex;
  gap: 16px;
  margin-bottom: 16px;
  font-size: 13px;
  color: #546e7a;
}

.success-content {
  text-align: center;
  padding: 20px 0;
}

.success-icon {
  font-size: 48px;
  color: #4caf50;
  margin-bottom: 16px;
}

.result-info {
  margin: 16px 0 0 0;
  font-size: 14px;
  color: #546e7a;
  line-height: 1.6;
}

.result-info span {
  display: block;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .template-manager-page {
    padding: 20px 16px;
  }

  .templates-grid {
    grid-template-columns: 1fr;
  }

  .card-header {
    flex-direction: column;
    gap: 8px;
  }

  .rating {
    margin-left: 0;
  }

  .preview-stats {
    flex-direction: column;
    gap: 4px;
  }
}
</style>
