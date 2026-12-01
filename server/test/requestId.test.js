const { normalizeRequestId } = require('../src/middleware/requestId');

describe('request id normalization', () => {
  test('preserves valid UUID and W3C traceparent values', () => {
    expect(normalizeRequestId('550e8400-e29b-41d4-a716-446655440000'))
      .toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(normalizeRequestId('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'))
      .toBe('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
  });

  test('replaces arbitrary or malformed values with a UUID', () => {
    const id = normalizeRequestId('attacker-controlled-id');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(normalizeRequestId('')).not.toBe('');
  });
});
