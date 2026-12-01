'use strict';

/**
 * 角色口径的唯一定义。
 *
 * 核心约定：**业务上的「学生」包含班委。**
 *
 * 班委首先是学生 —— 同样上课、同样参加综测、同样要填申报、同样算在班级人数里。
 * `student` 与 `class_committee` 的区分只是**权限**上的：班委多了一项审核本班申报
 * 的职责。它不该影响任何**人数统计**或「能不能看自己的东西」。
 *
 * 这个口径曾经漂移过：workflow 的填报进度修过一次（见 routes/workflow.js 的注释），
 * 但 reportController 的班级人数、calculateController 的本人成绩查询、
 * metricsController 的学生视图都还写着 `role = 'student'`，于是 41 人的班级
 * 被统计成 38 人、班委打不开自己的报告和成绩。
 *
 * 因此统一在这里定义，各处引用常量，不再各写各的字符串。
 */

/** 业务上的「学生」：学生 + 班委。用于人数统计、本人数据查询、学生视图。 */
const STUDENT_ROLES = ['student', 'class_committee'];

/** 管理侧角色（不含学生）：用于「谁有权审核/管理」的判断。 */
const STAFF_ROLES = ['school_admin', 'college_admin', 'counselor', 'class_committee'];

/** 纯管理角色（不含班委）：用于学院/学校级别的管理与导出。 */
const ADMIN_ROLES = ['school_admin', 'college_admin'];

/** 该角色是否属于「学生」口径（含班委）。 */
function isStudentRole(role) {
  return STUDENT_ROLES.includes(role);
}

/** SQL 片段：`u.role IN ('student','class_committee')`，别名可换。 */
function studentRoleIn(alias = 'u') {
  return `${alias}.role IN ('student','class_committee')`;
}

module.exports = { STUDENT_ROLES, STAFF_ROLES, ADMIN_ROLES, isStudentRole, studentRoleIn };
