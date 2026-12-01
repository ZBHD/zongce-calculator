'use strict';

const { validateDraftData, parsePositiveId } = require('../src/services/draftRules');

describe('draft request rules', () => {
  test('accepts a JSON object within the size limit', () => {
    expect(validateDraftData({ formState: { '1': { checked: true } } })).toMatchObject({ ok: true });
  });

  test.each([null, [], 'draft', 1, true])('rejects non-object draft payload %p', (value) => {
    expect(validateDraftData(value)).toMatchObject({ ok: false });
  });

  test('rejects an oversized draft payload', () => {
    expect(validateDraftData({ value: 'x'.repeat(512 * 1024 + 1) })).toMatchObject({ ok: false });
  });

  test.each([1, '1', 42])('accepts positive integer ids %p', (value) => {
    expect(parsePositiveId(value)).toBe(Number(value));
  });

  test.each([0, -1, '1.2', '', null, {}, 'abc'])('rejects invalid ids %p', (value) => {
    expect(parsePositiveId(value)).toBeNull();
  });
});
