const pool = require('../config/db');
const {
  expectedScoreFor,
  normalizeTierSelection,
  buildTierLabel,
} = require('./applicationRules');

const MANAGEMENT_ROLES = ['school_admin', 'college_admin', 'counselor', 'class_committee'];

function parseJsonValue(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function scoreErrorMessage(result) {
  const messages = {
    score_not_finite: '申报分值必须是有限数字',
    score_below_min: '申报分值不能低于允许下限',
    score_above_max: '申报分值超过指标上限',
    metric_max_invalid: '指标上限配置无效',
  };
  return messages[result.reason] || '申报分值无效';
}

/**
 * 校验附件：必须属于本人、且绑定到本次申报的指标。
 * 返回 { ok, reason } —— 把失败原因分细，而不是笼统一个 403：
 * 附件相关的失败在用户侧表现为「传上去了却交不上去」，不区分原因极难排查
 * （真实案例：移动端漏传 metric_id，附件以 NULL 入库，用户反复提交都失败）。
 */
async function ensureOwnedUploads(conn, userId, attachmentUrls, metricId) {
  if (!attachmentUrls.length) return { ok: true };
  const names = attachmentUrls.map(url => url.slice('/uploads/'.length));
  const placeholders = names.map(() => '?').join(',');
  const [rows] = await conn.query(
    `SELECT filename, metric_id FROM file_uploads WHERE user_id=? AND filename IN (${placeholders})`,
    [userId, ...names]
  );
  if (rows.length !== names.length) {
    return { ok: false, reason: 'missing', message: '部分附件不存在或不属于当前账号，请重新上传' };
  }
  const unbound = rows.filter(row => row.metric_id === null || row.metric_id === undefined);
  if (unbound.length) {
    return { ok: false, reason: 'unbound', message: '附件未绑定申报项目，请删除后重新上传' };
  }
  const foreign = rows.filter(row => Number(row.metric_id) !== Number(metricId));
  if (foreign.length) {
    return { ok: false, reason: 'other_metric', message: '附件属于其他申报项目，请按项目分别上传' };
  }
  return { ok: true };
}

/** 构建申报列表接口的角色作用域 SQL 条件与参数。 */
async function buildListScopeConditions(req) {
  const { user_id, semester_id, status } = req.query;
  const isAdmin = MANAGEMENT_ROLES.includes(req.user.role);
  const conditions = [];
  const values = [];

  // 学生只能查自己的申请
  if (!isAdmin) {
    conditions.push('a.user_id = ?');
    values.push(req.user.id);
  } else if (user_id) {
    conditions.push('a.user_id = ?');
    values.push(user_id);
  }
  // 班委只能查本班申请
  if (req.user.role === 'class_committee') {
    if (!req.user.class_name) conditions.push('1=0');
    else {
      conditions.push('u.class_name = ? AND (u.college_id <=> ?)');
      values.push(req.user.class_name, req.user.college_id ?? null);
    }
  }
  // 辅导员只能查管辖班级申请
  if (req.user.role === 'counselor') {
    const [ccRows] = await pool.query(
      'SELECT class_name, college_id FROM counselor_classes WHERE counselor_id=?', [req.user.id]
    );
    if (ccRows.length) {
      const pairs = ccRows.map(() => '(u.class_name=? AND (u.college_id=? OR ? IS NULL))').join(' OR ');
      conditions.push(`(${pairs})`);
      for (const row of ccRows) values.push(row.class_name, row.college_id, row.college_id);
    } else {
      conditions.push('1=0'); // 无管辖班级则返回空
    }
  }
  // 院学工办只能查本学院申请
  if (req.user.role === 'college_admin') {
    const [[caller]] = await pool.query('SELECT college_id FROM users WHERE id=?', [req.user.id]);
    const colId = caller?.college_id ?? req.user.college_id;
    if (colId == null) conditions.push('1=0');
    else { conditions.push('u.college_id = ?'); values.push(colId); }
  }
  if (semester_id) { conditions.push('a.semester_id = ?'); values.push(semester_id); }
  if (status) { conditions.push('a.status = ?'); values.push(status); }

  return {
    where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '',
    values,
  };
}

/**
 * 审核时修正档位：校验档位配置与审核意见，服务端反算 canonicalScore，并构造新 extra_data。
 * 返回 { ok, statusCode?, message?, canonicalScore, revisedExtraData, revisionNote }。
 */
function resolveTierRevision(appRow, { tiered_key, tiered_rank, review_remark }) {
  if (appRow.score_type !== 'tiered') {
    return { ok: false, statusCode: 400, message: '该指标不是分级指标，无法改档位' };
  }
  const selection = normalizeTierSelection(
    { score_config: appRow.score_config },
    tiered_key,
    tiered_rank,
  );
  if (!selection.ok) {
    return { ok: false, statusCode: 400, message: '档位选择无效' };
  }
  const revisionReason = typeof review_remark === 'string' ? review_remark.trim() : '';
  if (revisionReason.length < 5) {
    return { ok: false, statusCode: 400, message: '改正档位时必须填写审核意见（至少 5 个字）说明依据' };
  }

  const currentExtra = appRow.extra_data && typeof appRow.extra_data === 'object'
    ? appRow.extra_data : {};
  const nextExtra = { ...currentExtra };
  nextExtra.tiered_key = selection.tierKey;
  if (selection.tierRank !== null) nextExtra.tiered_rank = selection.tierRank;
  else delete nextExtra.tiered_rank;
  nextExtra.tiered_label = buildTierLabel(
    appRow.score_config, selection.tierKey, selection.tierRank,
  );
  const baseCount = Number(nextExtra.count);
  nextExtra.count = Number.isInteger(baseCount) && baseCount >= 1 && baseCount <= 20 ? baseCount : 1;

  const computed = expectedScoreFor({
    score_type: appRow.score_type,
    score_value: appRow.score_value,
    score_config: appRow.score_config,
    max_score: appRow.max_score,
    is_deduction: appRow.is_deduction,
    is_one_time: appRow.is_one_time,
    is_single_choice: appRow.is_single_choice,
  }, nextExtra);
  if (!computed.ok) {
    return { ok: false, statusCode: 400, message: '改为该档位后不符合指标规则，无法改判' };
  }
  const canonicalScore = Number(computed.value);
  if (nextExtra.score !== undefined) {
    nextExtra.score = Number((canonicalScore / nextExtra.count).toFixed(2));
  }
  const revisionNote = `${currentExtra.tiered_label || currentExtra.tiered_key || '未标注'} → ${nextExtra.tiered_label}`;
  return {
    ok: true,
    canonicalScore,
    revisedExtraData: nextExtra,
    revisionNote,
  };
}

module.exports = {
  MANAGEMENT_ROLES,
  parseJsonValue,
  scoreErrorMessage,
  ensureOwnedUploads,
  buildListScopeConditions,
  resolveTierRevision,
};
