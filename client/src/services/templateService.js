import { createApiClient } from './apiClient'
import { readStoredUser } from '../utils/safeUser'

const API = (import.meta.env && import.meta.env.VITE_API_URL) || '/api'

class TemplateService {
  constructor() {
    this.ax = createApiClient(API)
  }

  /**
   * 导出指标配置为模板
   */
  async exportTemplate(metrics, categories) {
    try {
      const templateData = {
        version: "1.0",
        exported_at: new Date().toISOString(),
        exported_by: readStoredUser().id,
        metadata: {
          total_metrics: metrics.length,
          total_categories: categories.length,
          export_timestamp: new Date().toISOString()
        },
        structure: {
          categories: categories.map(cat => ({
            id: cat.id,
            name: cat.name,
            level: cat.level,
            parent_id: cat.parent_id || null,
            parent_name: cat.parent_name || categories.find(parent => parent.id === cat.parent_id)?.name || null,
            sort_order: cat.sort_order
          })),
          metrics: metrics.map(metric => ({
            name: metric.name,
            category_id: metric.category_id || null,
            category_name: metric.category_name || categories.find(cat => cat.id === metric.category_id)?.name || null,
            score_type: metric.score_type,
            score_value: metric.score_value,
            max_score: metric.max_score,
            description: metric.description,
            is_deduction: Boolean(metric.is_deduction),
            is_one_time: Boolean(metric.is_one_time),
            requires_proof: Boolean(metric.requires_proof),
            sort_order: metric.sort_order,
            score_config: metric.score_config || null
          }))
        }
      }

      // 创建下载链接
      const dataStr = JSON.stringify(templateData, null, 2)
      const dataBlob = new Blob([dataStr], { type: 'application/json' })
      const url = URL.createObjectURL(dataBlob)

      const link = document.createElement('a')
      link.href = url
      link.download = `metrics-template-${new Date().toISOString().split('T')[0]}.json`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)

      URL.revokeObjectURL(url)

      return { success: true, message: '模板导出成功' }
    } catch (error) {
      console.error('导出模板失败:', error)
      throw new Error('导出模板失败')
    }
  }

  /**
   * 从文件导入模板
   */
  async importTemplateFromFile(file) {
    try {
      if (!file) {
        throw new Error('请选择要导入的文件')
      }

      if (!/\.json$/i.test(file.name || '') && file.type !== 'application/json' && file.type !== 'text/json') {
        throw new Error('请上传JSON格式的文件')
      }

      const reader = new FileReader()
      return new Promise((resolve, reject) => {
        reader.onload = async (event) => {
          try {
            const templateData = JSON.parse(event.target.result)

            // 验证模板格式
            if (!this.validateTemplateFormat(templateData)) {
              reject(new Error('模板格式不正确，请检查文件内容'))
              return
            }

            // 解析模板数据
            const parsedData = await this.parseTemplateData(templateData)

            resolve({
              success: true,
              data: parsedData,
              template: templateData
            })

          } catch (parseError) {
            reject(new Error('解析模板文件失败：' + parseError.message))
          }
        }

        reader.onerror = () => {
          reject(new Error('读取文件失败'))
        }

        reader.readAsText(file)
      })
    } catch (error) {
      console.error('导入模板失败:', error)
      throw error
    }
  }

  async importTemplateFromString(value) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('请输入模板JSON内容')
    let templateData
    try {
      templateData = JSON.parse(value)
    } catch (error) {
      throw new Error('JSON格式不正确：' + error.message)
    }
    if (!this.validateTemplateFormat(templateData)) throw new Error('模板格式不正确，请检查文件内容')
    const data = await this.parseTemplateData(templateData)
    return { success: true, data, template: templateData }
  }

  async importTemplateFromUrl(rawUrl) {
    let url
    try { url = new URL(rawUrl, window.location.origin) } catch { throw new Error('URL格式不正确') }
    const configured = ((import.meta.env && import.meta.env.VITE_TEMPLATE_URL_ORIGINS) || '').split(',').map(item => item.trim()).filter(Boolean)
    const sameOrigin = url.origin === window.location.origin
    if (url.protocol !== 'https:') {
      throw new Error('模板URL必须使用HTTPS')
    }
    if (!sameOrigin && !configured.includes(url.origin)) {
      throw new Error('该模板来源不在管理员配置的白名单中')
    }
    const response = await fetch(url.href, { credentials: sameOrigin ? 'same-origin' : 'omit' })
    if (!response.ok) throw new Error(`模板获取失败（${response.status}）`)
    const text = await response.text()
    return this.importTemplateFromString(text)
  }

  /**
   * 验证模板格式
   */
  validateTemplateFormat(template) {
    if (!template.version || !template.structure) {
      return false
    }

    if (!Array.isArray(template.structure.categories) ||
        !Array.isArray(template.structure.metrics) ||
        template.structure.categories.length < 1 ||
        template.structure.metrics.length < 1 ||
        template.structure.categories.length > 200 ||
        template.structure.metrics.length > 2000) {
      return false
    }

    // 验证分类结构
    for (const category of template.structure.categories) {
      if (!category || !category.name || !Number.isInteger(category.level) || category.level < 1 || category.level > 2) {
        return false
      }
    }

    // 验证指标结构
    for (const metric of template.structure.metrics) {
      if (!metric || !metric.name || (!metric.category_id && !metric.category_name)) {
        return false
      }
    }

    return true
  }

  /**
   * 解析模板数据
   */
  async parseTemplateData(template) {
    const { categories, metrics } = template.structure

    // 构建分类映射
    const categoryMap = new Map()
    const categoryHierarchy = []

    // 按层级排序
    const sortedCategories = [...categories].sort((a, b) => a.level - b.level)

    for (const category of sortedCategories) {
      const sourceId = category.id ?? category.temp_id ?? category.name
      const parentSourceId = category.parent_id ?? category.parentId
      const parentName = category.parent_name || (parentSourceId ? categories.find(item => (item.id ?? item.temp_id) === parentSourceId)?.name : null)
      if (category.level === 2 && !parentName) {
        throw new Error(`分类「${category.name}」缺少可识别的父分类`)
      }
      const categoryInfo = {
        id: sourceId,
        name: category.name,
        level: category.level,
        parent_id: parentSourceId || null,
        parent_name: parentName || null,
        sort_order: category.sort_order || 0,
        tempId: `temp_cat_${categoryMap.size}`
      }

      categoryMap.set(categoryInfo.tempId, categoryInfo)
      categoryMap.set(sourceId, categoryInfo)
      categoryMap.set(categoryInfo.name, categoryInfo)
      categoryHierarchy.push(categoryInfo)
    }

    // 构建指标映射（关联到临时分类ID）
    const parsedMetrics = metrics.map((metric, index) => ({
      ...metric,
      id: Math.random().toString(36).substr(2, 9),
      tempCategoryId: categoryMap.get(metric.category_id)?.tempId || categoryMap.get(metric.category_name)?.tempId || null,
      category_name: metric.category_name || categoryMap.get(metric.category_id)?.name || '',
      tempId: `temp_metric_${index}`
    }))

    return {
      categories: categoryHierarchy,
      metrics: parsedMetrics,
      templateInfo: {
        version: template.version,
        exported_at: template.exported_at,
        exported_by: template.exported_by,
        metadata: template.metadata
      }
    }
  }

  /**
   * 应用模板到当前系统
   */
  async applyTemplate(parsedData) {
    try {
      const user = readStoredUser()

      // 准备提交数据
      const submitData = {
        college_id: user.college_id || null,
        categories: parsedData.categories.map(cat => ({
          name: cat.name,
          level: cat.level,
          parent_name: cat.parent_name || (cat.parent_id ? this.findCategoryNameByTempId(parsedData.categories, cat.parent_id) : undefined),
          sort_order: cat.sort_order
        })),
        metrics: parsedData.metrics.map(metric => ({
          category_name: metric.category_name || this.findCategoryNameByTempId(parsedData.categories, metric.tempCategoryId),
          name: metric.name,
          description: metric.description || '',
          score_type: metric.score_type || 'fixed',
          score_value: metric.score_value || 0,
          max_score: metric.max_score || metric.score_value || 0,
          is_deduction: Boolean(metric.is_deduction),
          is_one_time: Boolean(metric.is_one_time),
          requires_proof: Boolean(metric.requires_proof),
          sort_order: metric.sort_order || 0,
          score_config: metric.score_config || null
        }))
      }

      const response = await this.ax.post('/metrics-import/confirm', submitData)

      return {
        success: true,
        data: response.data.data,
        message: '模板应用成功'
      }

    } catch (error) {
      console.error('应用模板失败:', error)
      throw new Error(error.response?.data?.message || '应用模板失败')
    }
  }

  /**
   * 根据临时ID查找分类名称
   */
  findCategoryNameByTempId(categories, tempId) {
    const category = categories.find(cat => cat.tempId === tempId || cat.id === tempId || cat.name === tempId)
    return category ? category.name : ''
  }

  /**
   * 获取预设模板列表
   */
  async getPresetTemplates() {
    try {
      return [
        {
          id: 1,
          name: '通用综合测评模板',
          description: '适用于大多数高校的综合测评指标模板',
          category_count: 3,
          metric_count: 25,
          download_count: 156,
          rating: 4.8,
          template: this.buildPresetTemplate('通用综合测评模板', 3, 25)
        },
        {
          id: 2,
          name: '理工科专业模板',
          description: '针对理工科专业的特色指标模板',
          category_count: 4,
          metric_count: 32,
          download_count: 89,
          rating: 4.6,
          template: this.buildPresetTemplate('理工科专业模板', 4, 32)
        },
        {
          id: 3,
          name: '文科专业模板',
          description: '适合文科专业的综合测评指标',
          category_count: 3,
          metric_count: 28,
          download_count: 67,
          rating: 4.7,
          template: this.buildPresetTemplate('文科专业模板', 3, 28)
        }
      ]
    } catch (error) {
      console.error('获取预设模板失败:', error)
      throw new Error('获取预设模板失败')
    }
  }

  /**
   * 下载预设模板
   */
  async downloadPresetTemplate(templateId) {
    try {
      const templates = await this.getPresetTemplates()
      const item = templates.find(template => Number(template.id) === Number(templateId))
      if (!item?.template) throw new Error('模板不存在')
      const blob = new Blob([JSON.stringify(item.template, null, 2)], { type: 'application/json' })
      const downloadUrl = window.URL.createObjectURL(blob)

      const link = document.createElement('a')
      link.href = downloadUrl
      link.download = `preset-template-${templateId}.json`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)

      window.URL.revokeObjectURL(downloadUrl)

      return { success: true, message: '模板下载成功' }

    } catch (error) {
      console.error('下载模板失败:', error)
      throw new Error('下载模板失败')
    }
  }

  buildPresetTemplate(name, categoryCount, metricCount) {
    const categories = Array.from({ length: categoryCount }, (_, index) => ({
      id: `preset-cat-${index + 1}`,
      name: `${name}-${index + 1}`,
      level: 1,
      parent_id: null,
      parent_name: null,
      sort_order: index,
    }))
    const metrics = Array.from({ length: metricCount }, (_, index) => ({
      name: `示例指标${index + 1}`,
      category_id: categories[index % categories.length].id,
      category_name: categories[index % categories.length].name,
      score_type: 'fixed', score_value: 1, max_score: 10,
      description: '请根据本校评分细则调整', sort_order: index,
      is_deduction: false, is_one_time: false, requires_proof: false,
    }))
    return { version: '1.0', exported_at: new Date().toISOString(), exported_by: null, metadata: { name }, structure: { categories, metrics } }
  }
}

export default new TemplateService()
