/**
 * Security contract for application input/state rules.
 *
 * The implementation is intentionally not mocked here.  These tests define the
 * pure-function boundary that controllers should call before writing an
 * application or changing its status.
 */
let rules = {};
try {
  // This module is introduced by the implementation task.  Keeping the load
  // fallback makes the initial TDD run report assertion failures rather than a
  // test-loader error while the contract is still red.
  rules = require('../src/services/applicationRules');
} catch (_error) {
  rules = {};
}

const validateScore = (...args) => (
  typeof rules.validateScore === 'function' ? rules.validateScore(...args) : { ok: null, missing: true }
);
const validateAttachments = (...args) => (
  typeof rules.validateAttachments === 'function' ? rules.validateAttachments(...args) : { ok: null, missing: true }
);
const canTransitionStatus = (...args) => (
  typeof rules.canTransitionStatus === 'function' ? rules.canTransitionStatus(...args) : null
);
const resolveClaimedScore = (...args) => (
  typeof rules.resolveClaimedScore === 'function' ? rules.resolveClaimedScore(...args) : { ok: null, missing: true }
);

describe('application score rules', () => {
  test('accepts a finite score within the metric maximum', () => {
    expect(validateScore(4.5, { maxScore: 10, isDeduction: false }))
      .toMatchObject({ ok: true, value: 4.5 });
  });

  test.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects non-finite score %p',
    (score) => {
      expect(validateScore(score, { maxScore: 10, isDeduction: false })).toMatchObject({ ok: false });
    },
  );

  test.each(['', null, false, [], {}])(
    'rejects non-numeric score payload %p',
    (score) => {
      expect(validateScore(score, { maxScore: 10, isDeduction: false })).toMatchObject({ ok: false });
    },
  );

  test('rejects a negative score for a non-deduction metric', () => {
    expect(validateScore(-0.01, { maxScore: 10, isDeduction: false })).toMatchObject({ ok: false });
  });

  test('allows a deduction down to the negative metric maximum', () => {
    expect(validateScore(-3, { maxScore: 5, isDeduction: true }))
      .toMatchObject({ ok: true, value: -3 });
    expect(validateScore(-5.01, { maxScore: 5, isDeduction: true })).toMatchObject({ ok: false });
  });

  test('rejects a score above the metric maximum', () => {
    expect(validateScore(10.01, { maxScore: 10, isDeduction: false })).toMatchObject({ ok: false });
  });
});

describe('application attachment rules', () => {
  test('accepts empty attachments and server-generated upload paths', () => {
    expect(validateAttachments(undefined)).toMatchObject({ ok: true });
    expect(validateAttachments([])).toMatchObject({ ok: true });
    expect(validateAttachments(['/uploads/1712345678-a1b2c3.pdf']))
      .toMatchObject({ ok: true });
  });

  test.each([
    null,
    '[/uploads/file.pdf]',
    ['/uploads/../server.env'],
    ['/uploads\\secret.txt'],
    ['https://example.invalid/evil.pdf'],
    ['javascript:alert(1)'],
    ['/uploads/'],
    [new Array(21).fill('/uploads/a.pdf')],
    [['/uploads/a.pdf', '/uploads/a.pdf']],
  ])('rejects unsafe attachment payload %p', (attachments) => {
    expect(validateAttachments(attachments)).toMatchObject({ ok: false });
  });
});

describe('application status transition rules', () => {
  test.each([
    ['pending', 'approved'],
    ['pending', 'rejected'],
    ['rejected', 'appealing'],
    ['appealing', 'approved'],
    ['appealing', 'rejected'],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransitionStatus(from, to)).toBe(true);
  });

  test.each([
    ['approved', 'approved'],
    ['approved', 'rejected'],
    ['approved', 'appealing'],
    ['pending', 'appealing'],
    ['rejected', 'approved'],
    ['rejected', 'rejected'],
    ['appealing', 'pending'],
    ['unknown', 'approved'],
  ])('rejects %s -> %s', (from, to) => {
    expect(canTransitionStatus(from, to)).toBe(false);
  });
});

describe('server-side score derivation', () => {
  test('derives fixed score from the configured value and count', () => {
    expect(resolveClaimedScore(
      { score_type: 'fixed', score_value: 2, max_score: 10, is_deduction: 0 },
      6,
      { count: 3 },
    )).toMatchObject({ ok: true, value: 6 });
  });

  test('rejects a forged fixed score', () => {
    expect(resolveClaimedScore(
      { score_type: 'fixed', score_value: 2, max_score: 10, is_deduction: 0 },
      10,
      { count: 3 },
    )).toMatchObject({ ok: false, reason: 'score_mismatch' });
  });

  test('derives formula score from a bounded course average', () => {
    expect(resolveClaimedScore(
      { score_type: 'formula', max_score: 50, is_deduction: 0 },
      40,
      { course_avg: 80 },
    )).toMatchObject({ ok: true, value: 40 });
    expect(resolveClaimedScore(
      { score_type: 'formula', max_score: 50, is_deduction: 0 },
      49,
      { course_avg: 80 },
    )).toMatchObject({ ok: false, reason: 'score_mismatch' });
  });

  test('derives a numeric tier score from score_config', () => {
    expect(resolveClaimedScore(
      { score_type: 'tiered', score_config: { first: 5, second: 3 }, max_score: 5, is_deduction: 0 },
      5,
      { tiered_key: 'first' },
    )).toMatchObject({ ok: true, value: 5 });
  });
});
