// 密码强度规则的唯一定义处。
//
// 这里刻意区分两类密码，而不是把它们统一成一个强度：
//
//   1. `validatePasswordStrength`（自助改密、用户自己设定的密码）：
//      >= 8 位且含大小写字母与特殊字符。
//   2. 管理员建号 / 批量导入时下发的「初始密码」：只要求 >= 6 位。
//      学校实际流程是给学生发统一初始口令（如 123456），把它一刀切禁掉会直接
//      废掉批量建号这条路，运维只会绕过系统去直接改库。因此对初始密码不做强度
//      要求，但**必须**配合 is_first_login=1：首次登录被 428 闸门挡住，必须先
//      改成强密码才能做别的。风险由「强制改密」兜住，而不是由强度规则兜。
//
// 所以新增用户时的关键不变量是：is_first_login 必须为 1（users 表默认值即为 1）；
// 管理员重置密码时也必须把它置回 1 —— 否则重置出来的弱口令会永久生效。
const MIN_LENGTH = 8;
const MAX_LENGTH = 128;
const SPECIAL_CHARACTER = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/;

/** 自助设定密码的强度校验（管理员建号的下发初始密码不适用）。 */
function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) {
    return { ok: false, message: `密码不能少于${MIN_LENGTH}位` };
  }
  if (password.length > MAX_LENGTH) {
    return { ok: false, message: `密码不能超过${MAX_LENGTH}位` };
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !SPECIAL_CHARACTER.test(password)) {
    return { ok: false, message: '密码必须包含大写字母、小写字母和特殊字符' };
  }
  return { ok: true };
}

/** 管理员下发初始密码时的宽松校验：只管长度，强度交由首登强制改密保证。 */
function validateInitialPassword(password) {
  if (typeof password !== 'string' || password.length < 6 || password.length > MAX_LENGTH) {
    return { ok: false, message: '初始密码长度需在 6-128 位之间' };
  }
  return { ok: true };
}

module.exports = { validatePasswordStrength, validateInitialPassword, MIN_LENGTH, MAX_LENGTH };
