const express = require('express');
const router = express.Router();
const { requireAuth, requirePlatformAdmin } = require('../middleware/auth');
const c = require('../controllers/platformController');

router.use(requireAuth, requirePlatformAdmin);
router.get('/overview', c.getOverview);
router.get('/registry', c.getRegistry);
router.put('/registry', c.updateRegistry);
router.get('/accounts', c.listAccounts);
router.put('/accounts/:id/status', c.updateAccountStatus);
router.post('/accounts/:id/revoke-sessions', c.revokeAccountSessions);
router.get('/audit', c.listAudit);
router.get('/audit/:id', c.getAuditById);
router.get('/settings', c.getSettings);
router.put('/settings', c.updateSettings);
router.get('/schools', c.listSchools);
router.post('/schools', c.createSchool);
router.get('/authorizations', c.listAuthorizations);
router.post('/authorizations', c.createAuthorization);
router.post('/schools/:id/deployments', c.createDeployment);
router.get('/deployments/:id', c.getDeployment);
router.get('/security-alerts', c.listSecurityAlerts);

module.exports = router;
