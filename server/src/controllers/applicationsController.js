const pool = require('../config/db');
const {
  validateSingleAwardScore, validateAttachments, canTransitionStatus, resolveClaimedScore,
  applyCumulativeCaps, sanitizeApplicationExtraData, validateExtraDataSize, validateRemark,
} = require('../services/applicationRules');
const { recordAudit } = require('../services/auditLogger');
const {
  parseJsonValue,
  scoreErrorMessage,
  ensureOwnedUploads,
  buildListScopeConditions,
  resolveTierRevision,
} = require('../services/applicationHelpers');

function sameCollege(a, b) {
  return a == null ? b == null : (b != null && String(a) === String(b));
}

// GET /api/applications?user_id=&semester_id=&status=
async function list(req, res) {
  try {
    const { where, values } = await buildListScopeConditions(req);
    const [rows] = await pool.query(
      `SELECT a.*, u.name AS student_name, u.student_id, m.name AS metric_name,
              m.score_type, m.score_config, m.max_score, m.score_value, m.is_deduction,
              m.is_single_choice,
              ap.reason AS appeal_reason, r.name AS reviewer_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       LEFT JOIN appeals ap ON ap.application_id = a.id AND ap.id = (
         SELECT MAX(id) FROM appeals WHERE application_id = a.id
       )
       LEFT JOIN users r ON a.reviewer_id = r.id
       ${where} ORDER BY a.created_at DESC`,
      values
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// GET /api/applications/:id
async function get(req, res) {
  try {
    const [rows] = await pool.query(
      `SELECT a.*, u.name AS student_name, u.student_id, u.class_name AS student_class, u.college_id AS student_college_id,
              m.name AS metric_name
       FROM applications a
       JOIN users u ON a.user_id = u.id
       JOIN metrics m ON a.metric_id = m.id
       WHERE a.id = ?`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: '记录不存在' });
    const app = rows[0];
    const isOwner = String(app.user_id) === String(req.user.id);
    if (!isOwner) {
      // 非本人时：只有班委可以查看**本班**学生的申报详情。
      // 院级/校级在导出与统计里看汇总数据（走 exportController 的独立查询），
      // 但不逐条翻阅学生的申报详情 —— 详情里含佐证材料与审核意见，
      // 既然它们不参与审批，读取面就没有必要放开。
      if (req.user.role !== 'class_committee') {
        return res.status(403).json({ success: false, message: '权限不足' });
      }
      if (app.student_class !== req.user.class_name
        || !sameCollege(req.user.college_id, app.student_college_id)) {
        return res.status(403).json({ success: false, message: '只能查看本班学生的申请' });
      }
    }
    // 返回时移除内部字段
    delete app.student_class;
    delete app.student_college_id;
    res.json({ success: true, data: app });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// POST /api/applications - 学生提交申请
async function create(req, res) {
  let conn;
  try {
    // 允许学生与班委提交。班委本身就是学生，同样要申报自己的综测加分；
    // user_id 固定取登录者本人（下方 user_id = req.user.id），不存在代他人提交的
    // 可能，因此原先「仅 student」的限制属于过度收紧，直接把班委挡在了填报之外。
    // 辅导员/院管/校级不参加综测，仍然拒绝。
    if (!['student', 'class_committee'].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: '仅学生与班委可提交申请' });
    }
    const { semester_id, metric_id, score_claimed, remark, attachment_urls, extra_data } = req.body;
    const user_id = req.user.id;
    if (!semester_id || !metric_id || score_claimed === undefined) {
      return res.status(400).json({ success: false, message: '缺少必填字段' });
    }
    let attachmentUrls = attachment_urls;
    if (typeof attachment_urls === 'string') {
      try { attachmentUrls = JSON.parse(attachment_urls); } catch {
        return res.status(400).json({ success: false, message: '附件参数格式无效' });
      }
    }
    const attachmentCheck = validateAttachments(attachmentUrls);
    if (!attachmentCheck.ok) {
      return res.status(400).json({ success: false, message: '附件路径无效' });
    }
    attachmentUrls = attachmentCheck.value;

    // Lock the user row so concurrent submissions for the same student cannot
    // both pass the duplicate check before either INSERT commits.
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[student]] = await conn.query(
      `SELECT u.id, u.college_id, u.is_archived,
              (SELECT ws.stage FROM workflow_states ws
               WHERE ws.semester_id=? AND ws.class_name=u.class_name AND (ws.college_id <=> u.college_id)
               LIMIT 1) AS workflow_stage
       FROM users u WHERE u.id=? FOR UPDATE`, [semester_id, user_id]
    );
    if (!student || student.is_archived) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(403).json({ success: false, message: '账号已归档或不存在' });
    }

    const [[semester]] = await conn.query(
      `SELECT id, is_active, is_archived, submit_deadline, end_date
       FROM semesters WHERE id=? LOCK IN SHARE MODE`, [semester_id]
    );
    if (!semester) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '学期不存在' });
    }
    const today = new Date().toISOString().slice(0, 10);
    if (!semester.is_active || semester.is_archived
      || (semester.submit_deadline && String(semester.submit_deadline).slice(0, 10) < today)
      || (semester.end_date && String(semester.end_date).slice(0, 10) < today)) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '当前学期不在可申报状态' });
    }
    if (student.workflow_stage && student.workflow_stage !== 'student_filling') {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(409).json({ success: false, message: '当前班级工作流已提交或锁定，暂不可提交新申报' });
    }

    const [[metric]] = await conn.query(
      `SELECT max_score, is_deduction, is_active, is_one_time, is_single_choice, requires_proof, college_id
       FROM metrics WHERE id=? AND (college_id IS NULL OR college_id=?) LOCK IN SHARE MODE`,
      [metric_id, student.college_id]
    );
    if (!metric || !metric.is_active) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '指标不存在或已停用' });
    }
    if (metric.requires_proof && !attachmentUrls.length) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '该指标必须上传证明材料' });
    }
    const uploadCheck = await ensureOwnedUploads(conn, user_id, attachmentUrls, metric_id);
    if (!uploadCheck.ok) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(403).json({ success: false, message: uploadCheck.message });
    }

    let extraData = extra_data;
    if (typeof extraData === 'string') {
      try { extraData = JSON.parse(extraData); } catch {
        await conn.rollback(); conn.release(); conn = null;
        return res.status(400).json({ success: false, message: '附加数据格式无效' });
      }
    }
    if (extraData !== undefined && extraData !== null
      && (typeof extraData !== 'object' || Array.isArray(extraData))) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '附加数据格式无效' });
    }
    let canonicalScore = score_claimed;
    // Fetch the full metric definition for server-side score derivation. The
    // value supplied by the browser is only accepted when it matches the
    // configured fixed/tiered/formula rule.
    const [[metricDefinition]] = await conn.query(
      `SELECT name, score_type, score_value, score_config, max_score, is_deduction,
              is_one_time, is_single_choice
       FROM metrics WHERE id=? LOCK IN SHARE MODE`, [metric_id]
    );
    // 申报说明与 extra_data 都是学生自述内容，必须先限长再入库：
    // JSON 列与 TEXT 列放任学生塞任意长度，既是存储滥用，也会把审核端展示刷爆。
    const remarkCheck = validateRemark(remark);
    if (!remarkCheck.ok) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '申报说明不能超过 500 字' });
    }
    const extraCheck = validateExtraDataSize(extraData);
    if (!extraCheck.ok) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '附加数据过大' });
    }

    const derived = resolveClaimedScore(metricDefinition, score_claimed, extraData || {});
    if (!derived.ok) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '申报分值与指标规则不一致', reason: derived.reason });
    }
    canonicalScore = derived.value;
    const scoreResult = validateSingleAwardScore(canonicalScore, {
      maxScore: metric.max_score,
      isDeduction: Boolean(metric.is_deduction),
      minScore: metric.is_deduction && Number(metricDefinition?.score_value) < 0
        ? Number(metricDefinition.score_value) * 20 : null,
    });
    if (!scoreResult.ok) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: scoreErrorMessage(scoreResult) });
    }

    // 同一指标能否再申报，按指标性质分两种：
    //
    //  1) is_one_time（证书类，终身只加一次；见 init.sql 注释与 deepseekService）：
    //     该生只要有过任何一条记录就不能再报。这一查必须跨学期，否则学生可以在每个
    //     新学期重复申报同一张证书并重复加分。
    //  2) 可累计项（竞赛、论文、活动、社团…）：计分办法写的是「上限达到X分不再累加」，
    //     即同一类别获得多个奖项都应能申报（例如两个省级一等奖各 6 分，本身都没超该
    //     指标 8 分的上限），累计分值由审批时按指标上限裁剪（见 applicationRules.
    //     applyCumulativeCaps）。原先这里一律拒绝同指标的第二条申报，导致学生拿到
    //     第二个同类奖项根本报不上来。
    //     条数不再设功能上限：计分办法只规定**分值上限**（「上限达到 X 分不再累加」），
    //     没有规定条数。原先按 5 条封顶会让「青年马克思主义者培训」这类单价 0.5 分的
    //     指标只能报到 2.5 分就再也报不动（上限明明是 5 分）。
    //     以下是一道远高于正常用量的**防刷线**：纯粹防止有人提交上千条把审核队列灌爆，
    //     正常学生不可能触及。设 APPLICATIONS_SAFETY_CEILING=0 可完全关闭。
    const safetyCeiling = Number(process.env.APPLICATIONS_SAFETY_CEILING ?? 200);
    const MAX_APPLICATIONS_PER_METRIC = Number.isFinite(safetyCeiling) ? safetyCeiling : 200;

    // 单选指标（如「班级学生干部」）：一个学生只担任一个职务，档位互斥，
    // 同一学期内只能有一条记录。前端已限制只能选一项，这里做服务端兜底 ——
    // 否则构造请求仍可同时提交「班长」和「学习委员」两条，把自己加成两项职务。
    if (metric.is_single_choice) {
      const [single] = await conn.query(
        `SELECT id FROM applications
         WHERE user_id=? AND semester_id=? AND metric_id=?
           AND status IN ('pending','approved','appealing')
         FOR UPDATE`,
        [user_id, semester_id, metric_id]
      );
      if (single.length) {
        await conn.rollback(); conn.release(); conn = null;
        return res.status(409).json({
          success: false,
          message: '该项目每学期只能申报一项，如需更改请先撤回原申报',
        });
      }
    }

    if (metric.is_one_time) {
      const [ever] = await conn.query(
        'SELECT id FROM applications WHERE user_id=? AND metric_id=? LIMIT 1',
        [user_id, metric_id]
      );
      if (ever.length) {
        await conn.rollback(); conn.release(); conn = null;
        return res.status(409).json({ success: false, message: '该项目为一次性加分（如证书类），已提交过不能重复申报' });
      }
    } else {
      const [sameMetric] = await conn.query(
        `SELECT id FROM applications
         WHERE user_id=? AND semester_id=? AND metric_id=?
           AND status IN ('pending','approved','appealing')
         FOR UPDATE`,
        [user_id, semester_id, metric_id]
      );
      if (MAX_APPLICATIONS_PER_METRIC > 0 && sameMetric.length >= MAX_APPLICATIONS_PER_METRIC) {
        await conn.rollback(); conn.release(); conn = null;
        // 触发这条说明条数异常，正常使用不会遇到（分值的封顶在审核时按上限裁剪）
        return res.status(409).json({
          success: false,
          message: '该项目的申报条数异常，请联系辅导员处理',
        });
      }
    }

    // 这里曾经有一段「按内容比对」的幂等：同指标 + 同分值 + 同次数、60 秒内的提交
    // 直接复用既有记录。**已移除**，因为它造成过真实的数据丢失：
    //
    //   学生一次提交里报了「两个同等级奖项」（例如两个校级一等奖，分值与档位完全
    //   相同），两条请求几乎同时到达，第二条被判定为「重复点击」，静默复用第一条的
    //   记录 —— 数据库里只剩一条，学生少了一个奖项，且界面提示成功。
    //   （实际案例：某学生的学科竞赛（个人）两个校级第 1 名，只落库一条。）
    //
    // 内容比对在原理上就分不清「同一奖项点了两次」与「两个内容相同的真实奖项」；
    // 任何时间窗口都无解（那两条请求在同一秒发出）。
    //
    // 连点两次的防护由客户端负责：提交期间提交按钮处于禁用状态（submitting 标志），
    // 同一次提交内的多条记录是顺序发出的。若将来要做服务端幂等，必须由客户端为
    // **每个待提交条目**生成一个唯一 key 随请求带上，按 key 去重 —— 而不是比对内容。
    const [result] = await conn.query(
      'INSERT INTO applications (user_id, semester_id, metric_id, score_claimed, remark, attachment_urls, extra_data) VALUES (?,?,?,?,?,?,?)',
       [user_id, semester_id, metric_id, scoreResult.value, remarkCheck.value,
        attachmentUrls.length ? JSON.stringify(attachmentUrls) : null,
        extraData === undefined || extraData === null
          ? null
          // 展示口径的字段（metric_name / tiered_label）由服务端按指标配置重写，
          // 学生传什么都不作数 —— 否则可以拿校级的分值配「国家级·第1名」的标签
          // 去误导审核人。其余自述字段原样保留。
          : JSON.stringify(sanitizeApplicationExtraData(metricDefinition, extraData))]
    );
    const newId = result.insertId;
    await conn.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
      [newId, 'pending', '学生提交申请', user_id]
    );
    await recordAudit('application.created', req, {
      semester_id, metric_id, score_claimed: scoreResult.value,
      attachment_count: attachmentUrls.length,
    }, { db: conn, targetType: 'application', targetId: newId });
    await conn.commit();
    conn.release(); conn = null;
    res.status(201).json({ success: true, data: { id: newId } });
  } catch (e) {
    if (conn) {
      await conn.rollback().catch(() => {});
      conn.release();
    }
    if (e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ success: false, message: '该项目已提交，不能重复申报' });
    }
    res.status(500).json({ success: false, message: e.message });
  }
}

// 上限表与裁剪逻辑见 services/applicationRules.applyCumulativeCaps ——
// 审批与申诉两条写入路径共用同一实现。

// PUT /api/applications/:id/review - 班委审核
async function review(req, res) {
  try {
    const { status, score_approved: rawScore, review_remark } = req.body;
    const reviewer_id = req.user.id;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'status 必须为 approved 或 rejected' });
    }

    // 安全修复：使用事务 + 行锁防止竞态条件（并发审批）
    const conn = await pool.getConnection();
    await conn.beginTransaction();
    try {
    // SELECT ... FOR UPDATE 加行锁，防止并发审批
    const [appBase] = await conn.query(
      `SELECT a.score_claimed, a.user_id, a.status, a.metric_id, a.semester_id,
              a.extra_data, u.class_name, u.college_id, s.is_archived,
              ws.stage AS workflow_stage,
              m.name AS metric_name, m.score_type, m.score_value, m.score_config, m.is_one_time,
              m.max_score, m.is_deduction, m.is_active, m.is_single_choice
       FROM applications a JOIN metrics m ON m.id=a.metric_id
       JOIN users u ON u.id=a.user_id
       JOIN semesters s ON s.id=a.semester_id
       LEFT JOIN workflow_states ws ON ws.semester_id=a.semester_id
         AND ws.class_name=u.class_name AND (ws.college_id <=> u.college_id)
       WHERE a.id=? FOR UPDATE`,
      [req.params.id]
    );
    if (!appBase.length) { await conn.rollback(); conn.release(); return res.status(404).json({ success: false, message: '记录不存在' }); }
    // 幂等性校验：只能审批 pending 状态的申请
    if (appBase[0].status !== 'pending') { await conn.rollback(); conn.release(); return res.status(409).json({ success: false, message: `该申请已处于「${appBase[0].status}」状态，无法重复审批` }); }
    if (appBase[0].is_archived) {
      await conn.rollback(); conn.release();
      return res.status(409).json({ success: false, message: '归档学期不可审批' });
    }
    if (appBase[0].workflow_stage && appBase[0].workflow_stage !== 'student_filling') {
      await conn.rollback(); conn.release();
      return res.status(409).json({ success: false, message: '当前班级工作流已提交或锁定，不可审批' });
    }

    // 班委不可自审：class_committee 不能审核自己提交的申报
    const denyReview = async (statusCode, message) => {
      await conn.rollback().catch(() => {});
      conn.release();
      return res.status(statusCode).json({ success: false, message });
    };
    if (!appBase[0].is_active) {
      return denyReview(409, '该指标已停用，不能审批');
    }
    if (req.user.role === 'class_committee' && String(appBase[0].user_id) === String(req.user.id)) {
      return denyReview(403, '不能审核自己提交的申报');
    }
    // 兜底：只有班委能审批申报。路由白名单已经拦了，这里再挡一次 ——
    // 评审链路是唯一能改分的入口，角色边界值得双重保险：白名单改错一处，
    // 就等于给校级/院级/辅导员各开一个改分后门（扫描器用 HDU001 直接审批
    // 学生申报，正是钻了白名单过宽的空子）。
    if (req.user.role !== 'class_committee') {
      return denyReview(403, '仅班委可审批学生申报');
    }
    // 班委只能审核本班学生的申报
    if (!appBase[0].class_name || appBase[0].class_name !== req.user.class_name
      || !sameCollege(req.user.college_id, appBase[0].college_id)) {
      return denyReview(403, '只能审核本班学生的申报');
    }
    let finalScore = null;
    // 审核时修正档位／次数：学生按某个档位申报，审核人按实际材料判为另一档
    // （例如上报「省级第2名」，实际是「国家级第3名」；下调同理）。
    // 分值一律由服务端按 score_config 反算，不采信前端传来的数字；改动写入
    // extra_data 并进审计（before/after 都带档位信息）。
    const revisionRequested = req.body.tiered_key !== undefined || req.body.tiered_rank !== undefined;
    let revisedExtraData = null;
    let canonicalScore = null;
    let revisionNote = null;
    if (revisionRequested && status === 'approved') {
      const rev = resolveTierRevision(appBase[0], {
        tiered_key: req.body.tiered_key,
        tiered_rank: req.body.tiered_rank,
        review_remark,
      });
      if (!rev.ok) return denyReview(rev.statusCode, rev.message);
      canonicalScore = rev.canonicalScore;
      revisedExtraData = rev.revisedExtraData;
      revisionNote = rev.revisionNote;
    }

    if (status === 'approved') {
      finalScore = canonicalScore !== null
        ? canonicalScore
        : (rawScore === undefined || rawScore === null || rawScore === ''
            ? appBase[0].score_claimed : rawScore);
      const scoreCheck = validateSingleAwardScore(finalScore, {
        maxScore: appBase[0].max_score,
        isDeduction: Boolean(appBase[0].is_deduction),
      });
      if (!scoreCheck.ok) return denyReview(400, scoreErrorMessage(scoreCheck));
      finalScore = scoreCheck.value;
      // 「批准分值不能超过学生申报分值」只适用于人工调分值的场景。
      // 改档位时分值是按新档位反算的，本来就可能高于或低于学生原申报值
      // （例如省级第2名改成国家级第3名，分值从 7 升到 8），因此跳过该方向校验。
      if (canonicalScore === null) {
        const claimed = Number(appBase[0].score_claimed);
        if (Number.isFinite(claimed)) {
          const invalidDirection = appBase[0].is_deduction
            ? finalScore < claimed
            : finalScore > claimed;
          if (invalidDirection) return denyReview(400, '批准分值不能超过学生申报分值');
        }
      }
    }
    const warnings = [];
    const [[previousApplication]] = await conn.query('SELECT status, score_approved, reviewer_id, review_remark, extra_data FROM applications WHERE id=? FOR UPDATE', [req.params.id]);

    if (status === 'approved') {
      // Lock all existing approved rows for this student/semester while caps
      // are calculated, so two reviewers cannot both consume the same remain.
      await conn.query(
        `SELECT a.id FROM applications a
         WHERE a.user_id=? AND a.semester_id=(SELECT semester_id FROM applications WHERE id=?)
           AND a.status='approved' FOR UPDATE`,
        [appBase[0].user_id, req.params.id]
      );
      // 获取本条申请的指标分类信息
      const [appRows] = await conn.query(
        `SELECT a.user_id, a.semester_id, mc2.name AS cat2_name, mc1.name AS cat1_name
         FROM applications a
         JOIN metrics m ON a.metric_id = m.id
         JOIN metric_categories mc2 ON m.category_id = mc2.id
         JOIN metric_categories mc1 ON mc2.parent_id = mc1.id
         WHERE a.id = ?`,
        [req.params.id]
      );
      if (appRows.length) {
        const { user_id, semester_id, cat2_name, cat1_name } = appRows[0];
        // 三重上限（二级分类 / 跨分类合并组 / 一级大类）的裁剪集中在
        // applicationRules.applyCumulativeCaps，申诉审批路径调用的是同一个函数。
        const capped = await applyCumulativeCaps(conn, {
          userId: user_id,
          semesterId: semester_id,
          applicationId: req.params.id,
          cat2Name: cat2_name,
          cat1Name: cat1_name,
          score: finalScore,
          metricId: appBase[0].metric_id,
          metricName: appBase[0].metric_name,
          metricMaxScore: appBase[0].max_score,
          isDeduction: Boolean(appBase[0].is_deduction),
        });
        finalScore = capped.score;
        warnings.push(...capped.warnings);
      }
    }

    // 两处必须用同一个已截断的值。原来只有 UPDATE 截断到 500，写 application_logs
    // 的 comment 时用的是原始备注：express.json 上限 1MB，而 comment 是 TEXT（64KB），
    // 超长备注会在这里抛「Data too long」，错误文本又被批量审核的 207 响应原样回显。
    const boundedRemark = typeof review_remark === 'string' ? review_remark.trim().slice(0, 500) : null;
    if (revisedExtraData) {
      // 审核改档位：把新档位写回 extra_data，学生端与导出都能看到最终认定的档位
      await conn.query(
        'UPDATE applications SET status=?, score_approved=?, review_remark=?, reviewer_id=?, reviewed_at=NOW(), extra_data=? WHERE id=?',
        [status, finalScore, boundedRemark, reviewer_id, JSON.stringify(revisedExtraData), req.params.id]
      );
    } else {
      await conn.query(
        'UPDATE applications SET status=?, score_approved=?, review_remark=?, reviewer_id=?, reviewed_at=NOW() WHERE id=?',
        [status, finalScore, boundedRemark, reviewer_id, req.params.id]
      );
    }
    await conn.query(
      'INSERT INTO application_logs (application_id, status, comment, operator_id) VALUES (?, ?, ?, ?)',
      [req.params.id, status, boundedRemark, reviewer_id]
    );
    await recordAudit('application.reviewed', req, {
      status, score_approved: finalScore,
      warnings,
      // 改档位必须留痕：原档位在前值快照里，新档位在这里，两者都会进审计事件
      ...(revisedExtraData ? { extra_data_revised: revisedExtraData } : {}),
      ...(revisionNote ? { tier_revised: revisionNote } : {}),
    }, {
      db: conn, targetType: 'application', targetId: req.params.id,
      beforeState: previousApplication || null,
      afterState: {
        status, score_approved: finalScore, reviewer_id,
        ...(revisedExtraData ? { extra_data: revisedExtraData } : {}),
      },
    });
    await conn.commit();
    conn.release();
    res.json({ success: true, score_approved: finalScore, warnings });
    } catch (innerErr) {
      await conn.rollback().catch(() => {});
      conn.release();
      throw innerErr;
    }
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

// DELETE /api/applications/:id - 学生撤回（仅 pending 状态）
async function remove(req, res) {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [[row]] = await conn.query(
      `SELECT a.status, a.user_id, s.is_archived, ws.stage AS workflow_stage
       FROM applications a
       JOIN semesters s ON s.id=a.semester_id
       JOIN users u ON u.id=a.user_id
       LEFT JOIN workflow_states ws ON ws.semester_id=a.semester_id
         AND ws.class_name=u.class_name AND (ws.college_id <=> u.college_id)
       WHERE a.id=? FOR UPDATE`, [req.params.id]
    );
    if (!row) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(404).json({ success: false, message: '记录不存在' });
    }
    if (String(row.user_id) !== String(req.user.id)) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(403).json({ success: false, message: '仅申请本人可撤回' });
    }
    if (row.is_archived) {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(409).json({ success: false, message: '归档学期不可撤回' });
    }
    if (row.workflow_stage && row.workflow_stage !== 'student_filling') {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(409).json({ success: false, message: '当前班级工作流已提交或锁定，不可撤回申请' });
    }
    if (row.status !== 'pending') {
      await conn.rollback(); conn.release(); conn = null;
      return res.status(400).json({ success: false, message: '仅待审核的申请可撤回' });
    }
    await conn.query('DELETE FROM application_logs WHERE application_id=?', [req.params.id]);
    await conn.query('DELETE FROM applications WHERE id=?', [req.params.id]);
    await recordAudit('application.withdrawn', req, {}, {
      db: conn, targetType: 'application', targetId: req.params.id,
    });
    await conn.commit();
    conn.release(); conn = null;
    res.json({ success: true });
  } catch (e) {
    if (conn) { await conn.rollback().catch(() => {}); conn.release(); }
    res.status(500).json({ success: false, message: e.message });
  }
}

async function runReviewForBatch(req, id, action, comment) {
  return new Promise(resolve => {
    let statusCode = 200;
    let payload;
    const response = {
      status(code) { statusCode = code; return response; },
      json(body) { payload = body; resolve({ statusCode, payload }); },
      setHeader() { return response; },
    };
    review({
      ...req,
      params: { id: String(id) },
      body: { status: action, review_remark: comment || null },
    }, response).catch(error => resolve({ statusCode: 500, payload: { success: false, message: error.message } }));
  });
}

// POST /api/applications/batch-review - 批量审核
async function batchReview(req, res) {
  const { ids, action = req.body.status, comment = req.body.review_remark } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ success: false, message: 'ids 不能为空' });
  }
  if (ids.length > 100) {
    return res.status(400).json({ success: false, message: '单次批量审核不能超过100条' });
  }
  if (!['approved', 'rejected'].includes(action)) {
    return res.status(400).json({ success: false, message: 'action 必须为 approved 或 rejected' });
  }

  const uniqueIds = [...new Set(ids.map(id => String(id)))];
  let updated = 0;
  const errors = [];
  for (const id of uniqueIds) {
    const result = await runReviewForBatch(req, id, action, comment);
    if (result.statusCode >= 200 && result.statusCode < 300 && result.payload?.success) {
      updated++;
    } else {
      // 批量审核用 207 返回，而全局 5xx 脱敏中间件只处理 statusCode>=500，
      // 所以这里必须自己兜住：否则服务端异常原文（表名、列名、行号）会随
      // errors[].message 原样回显，等于送给调用方一份数据库 schema。
      const status = result.statusCode;
      errors.push({
        id,
        status,
        message: status >= 500 ? '服务器暂时无法处理请求' : (result.payload?.message || '审核失败'),
      });
    }
  }
  const partial = errors.length > 0;
  res.status(partial ? 207 : 200).json({
    success: !partial,
    partial,
    updated,
    errors,
    data: { count: updated, updated, errors },
  });
}

// GET /api/applications/:id/logs - 申请时间线
async function getLogs(req, res) {
  try {
    // 行级权限：本人或其管辖范围内的管理角色
    const [appRows] = await pool.query(
      `SELECT a.user_id, u.class_name, u.college_id
       FROM applications a JOIN users u ON u.id=a.user_id WHERE a.id=?`,
      [req.params.id]
    );
    if (!appRows.length) return res.status(404).json({ success: false, message: '记录不存在' });
    const isOwner = String(appRows[0].user_id) === String(req.user.id);
    if (!isOwner) {
      // 时间线里含每一步的审核意见，与申报详情同级敏感：非本人时只有本班班委可读。
      // 此前校级是无条件放行的，而校级并不参与审批，没有读它的必要。
      const allowed = req.user.role === 'class_committee'
        && appRows[0].class_name === req.user.class_name
        && sameCollege(req.user.college_id, appRows[0].college_id);
      if (!allowed) return res.status(403).json({ success: false, message: '权限不足' });
    }
    const [rows] = await pool.query(
      `SELECT l.*, u.name AS operator_name
       FROM application_logs l
       LEFT JOIN users u ON l.operator_id = u.id
       WHERE l.application_id = ?
       ORDER BY l.created_at ASC`,
      [req.params.id]
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
}

module.exports = { list, get, create, review, remove, batchReview, getLogs };
