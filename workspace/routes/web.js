const express = require('express');
const authController = require('../controllers/authController');
const dashboardController = require('../controllers/dashboardController');
const profileController = require('../controllers/profileController');
const hrController = require('../controllers/hrController');
const orgController = require('../controllers/orgController');
const { workspaceNoStore } = require('../middleware/security');
const {
  workspaceLoginRateLimiter,
  requireWorkspaceAuth,
  requireRoles,
} = require('../middleware/auth');

const router = express.Router();

router.use(workspaceNoStore);

router.get('/', dashboardController.homeRedirect);
router.get('/login', authController.showLogin);
router.post('/login', workspaceLoginRateLimiter, authController.login);
router.post('/logout', authController.logout);

router.get('/dashboard', requireWorkspaceAuth, dashboardController.dashboard);
router.get('/profile', requireWorkspaceAuth, profileController.showProfile);
router.post('/profile', requireWorkspaceAuth, profileController.updateProfile);
router.get('/profile/change-password', requireWorkspaceAuth, profileController.showChangePassword);
router.post('/profile/change-password', requireWorkspaceAuth, profileController.changePassword);

router.get(
  '/projects',
  requireWorkspaceAuth,
  requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'mentor', 'intern'),
  dashboardController.projects
);

// HR & Onboarding Routes
router.get('/hr/candidates', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listCandidates);
router.post('/hr/candidates', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createCandidate);
router.post('/hr/candidates/:id/status', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.updateCandidateStatus);
router.post('/hr/candidates/:id/convert', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.convertCandidateToIntern);

router.get('/hr/batches', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listBatches);
router.post('/hr/batches', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createBatch);
router.post('/hr/domains', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createDomain);

router.get('/hr/interns', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'mentor'), hrController.listInterns);
router.post('/hr/interns', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createIntern);
router.post('/hr/interns/:id/resend-welcome', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.resendInternWelcome);
router.post('/hr/interns/:id/convert-employee', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.convertInternToEmployee);

router.get('/hr/employees', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listEmployees);
router.post('/hr/employees', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createEmployee);

// Organization & Department Routes
router.get('/org/departments', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'mentor'), orgController.listDepartments);
router.post('/org/departments', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.createDepartment);
router.get('/org/departments/:id', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'mentor'), orgController.departmentDetail);
router.post('/org/departments/:id', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.updateDepartment);
router.post('/org/departments/:id/assign-employee', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.assignEmployee);
router.post('/org/departments/:id/assign-intern', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.assignIntern);

// Admin & Governance Routes
router.get('/admin/users', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), dashboardController.listUsers);
router.get('/admin/audit-logs', requireWorkspaceAuth, requireRoles('super_admin'), dashboardController.auditLogs);
router.get('/admin/system', requireWorkspaceAuth, requireRoles('super_admin'), dashboardController.systemGovernance);

module.exports = router;
