'use strict';

const MAX_DRAFT_BYTES = 512 * 1024;

function parsePositiveId(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function validateDraftData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'draft_not_object' };
  }
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return { ok: false, reason: 'draft_not_serializable' };
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_DRAFT_BYTES) {
    return { ok: false, reason: 'draft_too_large' };
  }
  return { ok: true, value };
}

module.exports = { MAX_DRAFT_BYTES, parsePositiveId, validateDraftData };
