export const ANNOUNCEMENT_TARGET_ROLE_LABELS = {
  all: '全部用户',
  student: '学生',
  class_committee: '班委',
  counselor: '辅导员',
  college_admin: '院学工办',
  school_admin: '校学工办',
}

export function formatAnnouncementTargetRole(targetRole) {
  return ANNOUNCEMENT_TARGET_ROLE_LABELS[targetRole] || targetRole
}

export function getAnnouncementTargetOptions(role) {
  if (role === 'school_admin') {
    return [
      { value: 'all', label: '全部用户' },
      { value: 'student', label: '仅学生' },
      { value: 'class_committee', label: '仅班委' },
      { value: 'counselor', label: '仅辅导员' },
      { value: 'college_admin', label: '仅院学工办' },
      { value: 'school_admin', label: '仅校学工办' },
    ]
  }
  if (role === 'college_admin') {
    return [
      { value: 'all', label: '本院全体' },
      { value: 'student', label: '本院学生' },
      { value: 'class_committee', label: '本院班委' },
      { value: 'counselor', label: '本院辅导员' },
    ]
  }
  if (role === 'counselor') {
    return [
      { value: 'all', label: '所带班级全体' },
      { value: 'student', label: '所带班级学生' },
      { value: 'class_committee', label: '所带班级班委' },
    ]
  }
  if (role === 'class_committee') {
    return [
      { value: 'all', label: '本班全体' },
      { value: 'student', label: '本班学生' },
    ]
  }
  return [{ value: 'all', label: '全部用户' }]
}

export function shouldLockAnnouncementClass(role) {
  return role === 'class_committee'
}
