jest.mock('../src/config/db', () => ({ query: jest.fn() }));
const pool = require('../src/config/db');
const { addToBlacklist, isBlacklisted } = require('../src/middleware/tokenBlacklist');

test('persists token revocation and checks database after local cache miss', async () => {
  pool.query.mockResolvedValueOnce([{}]);
  await addToBlacklist('db-jti', Date.now() + 60000);
  expect(pool.query.mock.calls[0][0]).toContain('revoked_tokens');

  pool.query.mockResolvedValueOnce([[{ 1: 1 }]]);
  expect(await isBlacklisted('persisted-jti')).toBe(true);
  expect(pool.query.mock.calls[1][0]).toContain('expires_at > NOW()');
});

test('fails closed when revocation persistence is unavailable', async () => {
  pool.query.mockRejectedValueOnce(new Error('db down'));
  await expect(addToBlacklist('failed-jti', Date.now() + 60000))
    .rejects.toMatchObject({ code: 'TOKEN_REVOCATION_UNAVAILABLE' });
});

test('fails closed when revocation lookup is unavailable after cache miss', async () => {
  pool.query.mockRejectedValueOnce(new Error('db down'));
  await expect(isBlacklisted('lookup-failed-jti'))
    .rejects.toMatchObject({ code: 'TOKEN_REVOCATION_UNAVAILABLE' });
});
