import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'

class TemplateService {
  constructor() {
    this.ax = axios.create({ baseURL: API })
    this.ax.interceptors.request.use(cfg => {
      const t = localStorage.getItem('token')
      if (t) cfg.headers.Authorization = `Bearer ${t}`
      return cfg
    })
  }

  /**
   * 导出指标配置为模板
   */
  async exportTemplate(metrics, categories) {
    try {
      const templateData = {
        version: "1.0",
        exported_at: new Date().toISOString(),
        exported_by: JSON.parse(localStorage.getItem('user') || '{}').id,
        metadata: {
          total_metrics: metrics.length,
          total_categories: categories.length,
          export_timestamp: new Date().toISOString()
        },
        structure: {
          categories: categories.map(cat => ({
            name: cat.name,
            level: cat.level,
            parent_id: cat.parent_id,
            sort_order: cat.sort_order
          })),
          metrics: metrics.map(metric => ({
            name: metric.name,
            category_id: metric.category_id,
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

      if (!file.type.includes('json')) {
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

  /**
   * 验证模板格式
   */
  validateTemplateFormat(template) {
    if (!template.version || !template.structure) {
      return false
    }

    if (!Array.isArray(template.structure.categories) ||
        !Array.isArray(template.structure.metrics)) {
      return false
    }

    // 验证分类结构
    for (const category of template.structure.categories) {
      if (!category.name || typeof category.level !== 'number') {
        return false
      }
    }

    // 验证指标结构
    for (const metric of template.structure.metrics) {
      if (!metric.name || !metric.category_id) {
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
      const categoryInfo = {
        id: Math.random().toString(36).substr(2, 9), // 临时ID
        name: category.name,
        level: category.level,
        parent_id: category.parent_id || null,
        sort_order: category.sort_order || 0,
        tempId: `temp_cat_${Math.random().toString(36).substr(2, 5)}`
      }

      categoryMap.set(categoryInfo.tempId, categoryInfo)
      categoryHierarchy.push(categoryInfo)
    }

    // 构建指标映射（关联到临时分类ID）
    const parsedMetrics = metrics.map(metric => ({
      ...metric,
      id: Math.random().toString(36).substr(2, 9),
      tempCategoryId: categoryMap.get(metric.category_id)?.tempId || null,
      tempId: `temp_metric_${Math.random().toString(36).substr(2, 5)}`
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
      const user = JSON.parse(localStorage.getItem('user') || '{}')

      // 准备提交数据
      const submitData = {
        college_id: user.college_id || null,
        categories: parsedData.categories.map(cat => ({
          name: cat.name,
          level: cat.level,
          parent_name: cat.parent_id ? this.findCategoryNameByTempId(
            parsedData.categories,
            cat.parent_id
          ) : undefined,
          sort_order: cat.sort_order
        })),
        metrics: parsedData.metrics.map(metric => ({
          category_name: this.findCategoryNameByTempId(
            parsedData.categories,
            metric.tempCategoryId
          ),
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
    const category = categories.find(cat => cat.tempId === tempId)
    return category ? category.name : ''
  }

  /**
   * 获取预设模板列表
   */
  async getPresetTemplates() {
    try {
      // 这里可以调用后端API获取预设模板
      // 目前返回模拟数据
      return [
        {
          id: 1,
          name: '通用综合测评模板',
          description: '适用于大多数高校的综合测评指标模板',
          category_count: 3,
          metric_count: 25,
          download_count: 156,
          rating: 4.8
        },
        {
          id: 2,
          name: '理工科专业模板',
          description: '针对理工科专业的特色指标模板',
          category_count: 4,
          metric_count: 32,
          download_count: 89,
          rating: 4.6
        },
        {
          id: 3,
          name: '文科专业模板',
          description: '适合文科专业的综合测评指标',
          category_count: 3,
          metric_count: 28,
          download_count: 67,
          rating: 4.7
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
      // 这里应该调用后端API获取预设模板文件
      // 目前返回一个示例URL
      const templateUrls = {
        1: '/templates/general-metrics.json',
        2: '/templates/engineering-metrics.json',
        3: '/templates/humanities-metrics.json'
      }

      const url = templateUrls[templateId]
      if (!url) {
        throw new Error('模板不存在')
      }

      const response = await this.ax.get(url, {
        responseType: 'blob'
      })

      const blob = new Blob([response.data], { type: 'application/json' })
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
}

export default new TemplateService()