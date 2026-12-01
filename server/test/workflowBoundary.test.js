jest.mock('../src/config/db', () => ({ query: jest.fn() }));
jest.mock('../src/services/auditLogger', () => ({ recordAudit: jest.fn() }));
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-012345678901234567890123';

const { ensureApplicationsSettled } = require('../src/routes/workflow');

describe('workflow stage boundary', () => {
  test('blocks transition while applications are pending or appealing', async () => {
    const db = { query: jest.fn().mockResolvedValue([[{ pending_count: 1 }]]) };
    await expect(ensureApplicationsSettled(db, 1, '一班', 2)).rejects.toMatchObject({ status: 409 });
  });

  test('allows transition when no unresolved applications remain', async () => {
    const db = { query: jest.fn().mockResolvedValue([[{ pending_count: 0 }]]) };
    await expect(ensureApplicationsSettled(db, 1, '一班', 2)).resolves.toBeUndefined();
  });
});
