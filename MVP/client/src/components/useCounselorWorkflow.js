import { computed, ref } from 'vue'
import axios from 'axios'

const API = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'

const stageLabel = {
  student_filling: '填报中',
  class_submitted: '待确认',
  counselor_confirmed: '已确认',
  college_submitted: '院已提交',
  finalized: '已完成',
}

const stageKey = {
  student_filling: 'filling',
  class_submitted: 'pending',
  counselor_confirmed: 'confirmed',
  college_submitted: 'submitted',
  finalized: 'done',
}

function token() {
  return localStorage.getItem('token')
}

async function axiosDownload(url, filename) {
  const response = await axios.get(url, {
    headers: { Authorization: `Bearer ${token()}` },
    responseType: 'blob',
  })

  const contentType = response.headers['content-type'] || ''
  if (contentType.includes('application/json')) {
    const text = await response.data.text()
    const json = JSON.parse(text)
    throw new Error(json.message || '下载失败')
  }

  const blobUrl = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = blobUrl
  link.download = filename
  link.click()
  URL.revokeObjectURL(blobUrl)
}

export function useCounselorWorkflow() {
  const classes = ref([])
  const semId = ref(null)
  const semName = ref('')
  const loading = ref(false)
  const actionMsg = ref('')
  const submittingClass = ref(null)
  const expandedReturn = ref(null)
  const returnReason = ref('')

  async function fetchData() {
    loading.value = true
    try {
      const semRes = await axios.get(`${API}/semesters/active`, {
        headers: { Authorization: `Bearer ${token()}` },
      }).catch(() => ({ data: {} }))

      semId.value = semRes.data?.data?.id
      semName.value = semRes.data?.data?.name || ''
      if (!semId.value) {
        classes.value = []
        return
      }

      const { data } = await axios.get(`${API}/workflow/overview?semester_id=${semId.value}`, {
        headers: { Authorization: `Bearer ${token()}` },
      })
      classes.value = data.data || []
    } catch (error) {
      classes.value = []
      actionMsg.value = error.response?.data?.message || '获取班级数据失败'
    } finally {
      loading.value = false
    }
  }

  function toggleReturn(className) {
    if (expandedReturn.value === className) {
      expandedReturn.value = null
      returnReason.value = ''
      return
    }
    expandedReturn.value = className
    returnReason.value = ''
  }

  async function confirmClass(className) {
    if (!window.confirm(`确认提交「${className}」给院学工办？`)) return

    submittingClass.value = className
    try {
      await axios.post(
        `${API}/workflow/counselor-confirm`,
        { semester_id: semId.value, class_name: className },
        { headers: { Authorization: `Bearer ${token()}` } }
      )
      actionMsg.value = `「${className}」已提交给院学工办`
      await fetchData()
    } catch (error) {
      actionMsg.value = error.response?.data?.message || '提交失败'
    } finally {
      submittingClass.value = null
    }
  }

  async function doReturn(className) {
    if (!returnReason.value.trim()) {
      actionMsg.value = '请填写退回原因'
      return
    }

    try {
      await axios.post(
        `${API}/workflow/return`,
        { semester_id: semId.value, class_name: className, return_reason: returnReason.value.trim() },
        { headers: { Authorization: `Bearer ${token()}` } }
      )
      actionMsg.value = `「${className}」已退回给班委`
      expandedReturn.value = null
      returnReason.value = ''
      await fetchData()
    } catch (error) {
      actionMsg.value = error.response?.data?.message || '退回失败'
    }
  }

  async function downloadRanking(className) {
    if (!semId.value) {
      actionMsg.value = '当前无激活学期'
      return
    }

    try {
      await axiosDownload(
        `${API}/export/ranking/${semId.value}?class_name=${encodeURIComponent(className)}`,
        `${className}综合测评排名.xlsx`
      )
    } catch (error) {
      actionMsg.value = error.message || '下载失败'
    }
  }

  async function downloadAcademic(className) {
    if (!semId.value) {
      actionMsg.value = '当前无激活学期'
      return
    }

    try {
      await axiosDownload(
        `${API}/export/academic/${semId.value}?class_name=${encodeURIComponent(className)}`,
        `${className}学习成绩排名.xlsx`
      )
    } catch (error) {
      actionMsg.value = error.message || '下载失败'
    }
  }

  async function downloadClassFiles(className) {
    if (!semId.value) {
      actionMsg.value = '当前无激活学期'
      return
    }

    actionMsg.value = `正在打包「${className}」…`
    try {
      await axiosDownload(
        `${API}/export/counselor-class-package/${semId.value}?class_name=${encodeURIComponent(className)}`,
        `${className}_材料包.zip`
      )
      actionMsg.value = `「${className}」下载完成`
    } catch (error) {
      actionMsg.value = error.message || '下载失败'
    }
  }

  async function downloadPackage() {
    if (!semId.value) {
      actionMsg.value = '当前无激活学期'
      return
    }
    if (!classes.value.length) {
      actionMsg.value = '暂无班级数据'
      return
    }

    actionMsg.value = `开始下载全部 ${classes.value.length} 个班级…`
    let done = 0
    for (const cls of classes.value) {
      try {
        await axiosDownload(
          `${API}/export/counselor-class-package/${semId.value}?class_name=${encodeURIComponent(cls.class_name)}`,
          `${cls.class_name}_材料包.zip`
        )
        done += 1
        actionMsg.value = `已下载 ${done}/${classes.value.length}：${cls.class_name}`
      } catch (error) {
        actionMsg.value = `「${cls.class_name}」下载失败：${error.message || '下载失败'}`
      }
    }
    actionMsg.value = `全部下载完成（${done}/${classes.value.length} 个班级）`
  }

  const summary = computed(() => {
    const total = classes.value.length
    const pending = classes.value.filter(item => item.stage === 'class_submitted').length
    const confirmed = classes.value.filter(item => ['counselor_confirmed', 'college_submitted', 'finalized'].includes(item.stage)).length
    const submittedStudents = classes.value.reduce((sum, item) => sum + Number(item.submitted_students || 0), 0)
    const totalStudents = classes.value.reduce((sum, item) => sum + Number(item.total_students || 0), 0)

    return { total, pending, confirmed, submittedStudents, totalStudents }
  })

  const pendingClasses = computed(() => classes.value.filter(item => item.stage === 'class_submitted'))

  return {
    actionMsg,
    classes,
    doReturn,
    downloadAcademic,
    downloadClassFiles,
    downloadPackage,
    downloadRanking,
    expandedReturn,
    fetchData,
    loading,
    pendingClasses,
    returnReason,
    semId,
    semName,
    stageKey,
    stageLabel,
    submittingClass,
    summary,
    toggleReturn,
    confirmClass,
  }
}
