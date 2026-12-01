'use strict';

const crypto = require('crypto');

function normalizeRequestId(value) {
  const supplied = String(value || '').trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(supplied);
  const isTraceparent = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/i.test(supplied);
  return (isUuid || isTraceparent) ? supplied : crypto.randomUUID();
}

module.exports = { normalizeRequestId };
