const express = require('express');
const authController = require('../controllers/authController');
const dashboardController = require('../controllers/dashboardController');
const profileController = require('../controllers/profileController');
const hrController = require('../controllers/hrController');
const orgController = require('../controllers/orgController');
const workController = require('../controllers/workController');
const taskController = require('../controllers/taskController');
const operationsController = require('../controllers/operationsController');
const learningController = require('../controllers/learningController');
const communicationController = require('../controllers/communicationController');
const careerController = require('../controllers/careerController');
const analyticsController = require('../controllers/analyticsController');
const adminController = require('../controllers/adminController');
const shiftController = require('../controllers/shiftController');
const meetingController = require('../controllers/meetingController');
const workforceController = require('../controllers/workforceController');
const opsExtensionsController = require('../controllers/opsExtensionsController');
const superAdminController = require('../controllers/superAdminController');
const pmMessagingDocsController = require('../controllers/pmMessagingDocsController');
const ticketController = require('../controllers/ticketController');
const candidateImportController = require('../controllers/candidateImportController');
const { privateDocumentUpload, privateResumeUpload, privateOfficialDocUpload, privateMultiOfficialDocUpload, memorySheetUpload, streamingDeliverableUpload } = require('../middleware/upload');
const { workspaceNoStore } = require('../middleware/security');
const {
  workspaceLoginRateLimiter,
  requireWorkspaceAuth,
  requireRoles,
} = require('../middleware/auth');

const router = express.Router();

router.use(workspaceNoStore);

router.get('/', dashboardController.homeRedirect);
router.get('/verify', careerController.publicVerifyCertificate);
router.get('/verify/:code', careerController.publicVerifyCertificate);
router.get('/login', authController.showLogin);
router.post('/login', workspaceLoginRateLimiter, authController.login);
router.post('/logout', authController.logout);
router.get('/forgot-password', authController.showForgotPassword);
router.post('/forgot-password', workspaceLoginRateLimiter, authController.requestPasswordReset);
router.get('/reset-password', authController.showResetPassword);
router.post('/reset-password', workspaceLoginRateLimiter, authController.resetPassword);

router.get('/dashboard', requireWorkspaceAuth, dashboardController.dashboard);
router.get('/internship/details', requireWorkspaceAuth, requireRoles('intern'), dashboardController.internDetailsPage);
router.get('/internship/timeline', requireWorkspaceAuth, requireRoles('intern'), dashboardController.internTimelinePage);
router.get('/internship/mentor', requireWorkspaceAuth, requireRoles('intern'), dashboardController.internMentorPage);
router.get('/search', requireWorkspaceAuth, dashboardController.workspaceSearch);
router.get('/profile', requireWorkspaceAuth, profileController.showProfile);
router.get('/settings', requireWorkspaceAuth, profileController.showSettings);
router.post('/profile', requireWorkspaceAuth, profileController.updateProfile);
router.post('/profile/preferences', requireWorkspaceAuth, profileController.updatePreferences);
router.post('/profile/revoke-other-sessions', requireWorkspaceAuth, profileController.revokeOtherSessions);
router.get('/profile/change-password', requireWorkspaceAuth, profileController.showChangePassword);
router.post('/profile/change-password', requireWorkspaceAuth, profileController.changePassword);

router.get(
  '/projects',
  requireWorkspaceAuth,
  requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'),
  workController.listProjects
);
router.post('/projects', requireWorkspaceAuth, requireRoles('super_admin'), workController.createProject);
router.get('/projects/:id', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), workController.projectDetail);
router.post('/projects/:id/brief', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.updateProjectBrief);
router.post('/projects/:id/progress', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.updateProjectProgress);
router.post('/projects/:id/members', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.addProjectMember);
router.post('/projects/:id/members/:userId/remove', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.removeProjectMemberScoped);
router.post('/projects/:id/teams', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.createProjectTeam);
router.post('/projects/:id/teams/:teamId/team-lead', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.appointTeamLead);
router.post('/projects/:id/teams/:teamId/team-lead/remove', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.removeTeamLead);
router.get('/work/my-team', requireWorkspaceAuth, workController.myTeamOperations);
router.post('/projects/:id/teams/:teamId/members', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.addProjectTeamMember);
router.post('/projects/:id/raid', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.createProjectRaidItem);
router.post('/projects/:id/scope-change', requireWorkspaceAuth, requireRoles('project_manager'), workController.submitScopeChangeRequest);
router.post('/projects/:id/official-docs', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), privateOfficialDocUpload, pmMessagingDocsController.uploadAudienceOfficialDoc);
router.get('/work/messages', requireWorkspaceAuth, pmMessagingDocsController.messagesHub);
router.post('/work/messages/dm', requireWorkspaceAuth, pmMessagingDocsController.startDirectMessage);
router.post('/work/messages/:convId/send', requireWorkspaceAuth, pmMessagingDocsController.sendMessage);
router.get('/work/messages/:convId/poll', requireWorkspaceAuth, pmMessagingDocsController.pollMessages);
router.post('/projects/:id/milestones', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.addMilestone);
router.post('/projects/:id/milestones/:milestoneId/status', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.updateMilestoneStatus);
router.post('/projects/:id/comments', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), workController.addProjectComment);

router.get('/work/clients', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.listClients);
router.post('/work/clients', requireWorkspaceAuth, requireRoles('super_admin'), workController.createClient);

router.get('/work/teams', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead'), workController.listTeams);
router.post('/work/teams', requireWorkspaceAuth, requireRoles('super_admin'), workController.createTeam);
router.get('/work/teams/:id', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead'), workController.teamDetail);
router.post('/work/teams/:id/members', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workController.addTeamMember);

// Phase 5: Tasks & Sprints
router.get('/work/sprints', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.listSprints);
router.post('/work/sprints', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), taskController.createSprint);
router.post('/work/sprints/:id/status', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), taskController.updateSprintStatus);

router.get('/work/tasks', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.listTasks);
router.post('/work/tasks', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), taskController.createTask);
router.get('/work/tasks/:id', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.taskDetail);
router.post('/work/tasks/:id/edit', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), taskController.editTask);
router.post('/work/tasks/:id/reassign', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), taskController.reassignTask);
router.post('/work/tasks/:id/status', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.updateTaskStatus);
router.post('/work/tasks/:id/submit', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), streamingDeliverableUpload, taskController.submitTaskWork);
router.post('/work/tasks/:id/reference-materials', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), streamingDeliverableUpload, taskController.addTaskReferenceMaterial);
router.get('/work/reference-materials/:refId/download', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.downloadTaskReferenceMaterial);
router.get('/work/scrum', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead', 'employee', 'intern'), require('../controllers/scrumController').scrumPage);
router.post('/work/scrum', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead', 'employee', 'intern'), require('../controllers/scrumController').submitScrumUpdate);
router.get('/work/tickets', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'intern'), ticketController.listTicketsPage);
router.post('/work/tasks/:id/tickets', requireWorkspaceAuth, requireRoles('intern'), ticketController.createTaskTicket);
router.get('/work/tickets/:id', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'intern'), ticketController.ticketDetailPage);
router.post('/work/tickets/:id/reply', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'intern'), ticketController.replyTicket);
router.post('/work/tickets/:id/status', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), ticketController.updateTicketStatus);
router.post('/work/tasks/:id/checklist', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.addChecklistItem);
router.post('/work/tasks/:id/checklist/:itemId/toggle', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.toggleChecklistItem);
router.post('/work/tasks/:id/comments', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'), taskController.addTaskComment);

// Phase 6: Attendance, Holidays, Leave Management & Daily Reports
router.get('/hr/attendance', requireWorkspaceAuth, operationsController.attendancePage);
router.post('/hr/attendance/check-in', requireWorkspaceAuth, operationsController.checkIn);
router.post('/hr/attendance/check-out', requireWorkspaceAuth, operationsController.checkOut);
router.post('/hr/attendance/break/start', requireWorkspaceAuth, operationsController.startBreak);
router.post('/hr/attendance/break/end', requireWorkspaceAuth, operationsController.endBreak);
router.post('/hr/attendance/break/:id/correct', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), operationsController.correctOpenBreak);
router.post('/hr/attendance/correct', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), operationsController.correctAttendance);
router.post('/hr/holidays', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), operationsController.createHoliday);

router.get('/hr/leaves', requireWorkspaceAuth, operationsController.leavesPage);
router.post('/hr/leaves', requireWorkspaceAuth, operationsController.applyLeave);
router.post('/hr/leaves/:id/decide', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), operationsController.decideLeave);
router.post('/hr/leaves/:id/reverse', requireWorkspaceAuth, operationsController.reverseOrCancelLeave);
router.post('/hr/leaves/conflicts/:id/resolve', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), operationsController.resolveConflict);
router.post('/hr/leaves/reassign-task', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), operationsController.reassignAffectedTask);

router.get('/work/reports', requireWorkspaceAuth, operationsController.reportsPage);
router.post('/work/reports', requireWorkspaceAuth, operationsController.submitDailyReport);
router.post('/work/reports/:id/review', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), operationsController.reviewDailyReport);

// Milestone 3: Task Time Logs, Team Availability & Streaming Project Deliverables
router.get('/work/time-logs', requireWorkspaceAuth, workforceController.timeLogsPage);
router.post('/work/time-logs', requireWorkspaceAuth, workforceController.createTimeLog);
router.post('/work/time-logs/:id/update', requireWorkspaceAuth, workforceController.updateTimeLog);
router.post('/work/time-logs/:id/decide', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workforceController.decideTimeLog);
router.get('/work/availability', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead'), workforceController.teamAvailabilityBoard);
router.get('/work/deliverables', requireWorkspaceAuth, workforceController.deliverablesPage);
router.post('/work/deliverables', requireWorkspaceAuth, streamingDeliverableUpload, workforceController.createDeliverable);
router.get('/work/deliverables/:id/download', requireWorkspaceAuth, workforceController.downloadDeliverable);
router.post('/work/deliverables/:id/review', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), workforceController.reviewDeliverable);

// Milestone 4: Skills, Resource Finder, Onboarding/Exit, Knowledge Base, Assets & Project Risks
router.get('/ops/skills', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee'), opsExtensionsController.skillsPage);
router.post('/ops/skills', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead', 'employee'), opsExtensionsController.addSkill);
router.post('/ops/skills/:id/verify', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), opsExtensionsController.verifySkill);
router.get('/ops/resource-finder', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead'), opsExtensionsController.resourceFinderPage);

router.get('/ops/lifecycle', requireWorkspaceAuth, opsExtensionsController.onboardingExitPage);
router.post('/ops/lifecycle/onboarding', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), opsExtensionsController.addOnboardingItem);
router.post('/ops/lifecycle/onboarding/:id/ack', requireWorkspaceAuth, opsExtensionsController.acknowledgeOnboardingItem);
router.post('/ops/lifecycle/exit', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), opsExtensionsController.initiateExit);
router.post('/ops/lifecycle/exit/:id/finalize', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), opsExtensionsController.finalizeExit);

router.get('/ops/knowledge', requireWorkspaceAuth, opsExtensionsController.knowledgeBasePage);
router.post('/ops/knowledge', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), opsExtensionsController.createKnowledgeArticle);

router.get('/ops/assets', requireWorkspaceAuth, opsExtensionsController.assetsPage);
router.post('/ops/assets', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), opsExtensionsController.createAsset);
router.post('/ops/assets/:id/return', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), opsExtensionsController.returnAsset);

router.get('/ops/risks', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'team_lead'), opsExtensionsController.risksPage);
router.post('/ops/risks', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), opsExtensionsController.createRisk);
router.post('/ops/risks/:id/status', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), opsExtensionsController.updateRiskStatus);

// Phase 7: Learning Hub & Performance Evaluations
router.get('/learning', requireWorkspaceAuth, learningController.learningHub);
router.post('/learning', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'team_lead'), learningController.createResource);
router.post('/learning/:id/progress', requireWorkspaceAuth, learningController.updateProgress);

router.get('/performance', requireWorkspaceAuth, learningController.performancePage);
router.post('/performance/rubric', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), learningController.updateRubric);
router.post('/performance/evaluate', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), learningController.createEvaluation);

// Phase 8: Private Documents, Announcements & Notifications
router.get('/documents', requireWorkspaceAuth, communicationController.listDocuments);
router.post('/documents/upload', requireWorkspaceAuth, privateDocumentUpload, communicationController.uploadDocument);
router.get('/documents/:id/download', requireWorkspaceAuth, communicationController.downloadDocument);
router.post('/documents/:id/verify', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), communicationController.verifyDocument);

router.get('/notifications', requireWorkspaceAuth, communicationController.notificationsPage);
router.post('/notifications/direct', requireWorkspaceAuth, communicationController.sendDirectNotification);
router.post('/notifications/:id/edit', requireWorkspaceAuth, communicationController.editNotification);
router.post('/notifications/:id/delete', requireWorkspaceAuth, communicationController.deleteNotification);
router.post('/notifications/:id/dismiss', requireWorkspaceAuth, communicationController.dismissNotification);
router.post('/notifications/announcements', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), communicationController.createAnnouncement);
router.post('/notifications/:id/read', requireWorkspaceAuth, communicationController.markNotificationRead);
router.post('/notifications/read-all', requireWorkspaceAuth, communicationController.markAllRead);
router.post('/notifications/delete-all', requireWorkspaceAuth, communicationController.deleteAllMyNotifications);

// Work Session & Desktop Agent Monitoring Contracts
router.post('/work/session/start', requireWorkspaceAuth, superAdminController.startWorkSession);
router.post('/work/session/stop', requireWorkspaceAuth, superAdminController.stopWorkSession);
router.post('/api/monitoring/heartbeat', requireWorkspaceAuth, superAdminController.agentHeartbeat);

// Milestone 2: Meetings, Versioned Minutes, Decision Register & Action Items
router.get('/meetings', requireWorkspaceAuth, meetingController.meetingsPage);
router.post('/meetings', requireWorkspaceAuth, meetingController.createMeeting);
router.get('/meetings/:id', requireWorkspaceAuth, meetingController.meetingDetail);
router.post('/meetings/:id/rsvp', requireWorkspaceAuth, meetingController.rsvpMeeting);
router.post('/meetings/:id/attendance', requireWorkspaceAuth, meetingController.markMeetingAttendance);
router.post('/meetings/:id/reschedule', requireWorkspaceAuth, meetingController.rescheduleMeeting);
router.post('/meetings/:id/cancel', requireWorkspaceAuth, meetingController.cancelMeeting);
router.post('/meetings/:id/minutes', requireWorkspaceAuth, meetingController.saveMinutesVersion);
router.post('/meetings/:id/minutes/:minId/finalize', requireWorkspaceAuth, meetingController.finalizeMinutesVersion);
router.post('/meetings/:id/decisions', requireWorkspaceAuth, meetingController.createDecision);
router.post('/meetings/:id/action-items', requireWorkspaceAuth, meetingController.createActionItem);
router.post('/meetings/:id/action-items/:itemId/link-task', requireWorkspaceAuth, meetingController.linkActionItemToTask);
router.post('/meetings/:id/action-items/:itemId/convert-task', requireWorkspaceAuth, meetingController.convertActionItemToTask);
router.get('/decisions', requireWorkspaceAuth, meetingController.decisionsRegisterPage);
router.post('/decisions', requireWorkspaceAuth, meetingController.recordStandaloneDecision);
router.get('/decisions/:id', requireWorkspaceAuth, meetingController.decisionDetailPage);
router.post('/decisions/:id/status', requireWorkspaceAuth, meetingController.updateDecisionStatus);

// Phase 9: Recognition, Certificates & PPO
router.get('/career/recognition', requireWorkspaceAuth, careerController.recognitionPage);
router.post('/career/recognition', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), careerController.awardRecognition);

router.get('/career/certificates', requireWorkspaceAuth, careerController.certificatesPage);
router.get('/career/certificates/preview', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), careerController.previewCertificate);
router.post('/career/certificates', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), careerController.issueCertificate);
router.get('/career/certificates/:id/view', requireWorkspaceAuth, careerController.viewCertificate);
router.get('/career/certificates/:id/pdf', requireWorkspaceAuth, careerController.downloadCertificatePdf);

router.get('/career/ppo', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager', 'employee', 'intern'), careerController.ppoPage);
router.post('/career/ppo/recommend', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), careerController.recommendPpo);
router.post('/career/ppo/:id/decide', requireWorkspaceAuth, requireRoles('super_admin'), careerController.decidePpo);

// Phase 10: Analytics & CSV Exports
router.get('/analytics', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), analyticsController.analyticsPage);
router.get('/analytics/export', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager'), analyticsController.exportCsv);

// HR & Onboarding Routes
router.get('/hr/candidates', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listCandidates);
router.get('/hr/candidates/import', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), candidateImportController.importPage);
router.get('/hr/candidates/import/template', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), candidateImportController.downloadTemplate);
router.post('/hr/candidates/import/preview', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), memorySheetUpload, candidateImportController.previewUpload);
router.post('/hr/candidates/import/confirm', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), candidateImportController.confirmImport);
router.get('/hr/candidates/import/errors/:token', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), candidateImportController.downloadErrors);
router.post('/hr/candidates', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), privateResumeUpload, hrController.createCandidate);
router.get('/hr/candidates/:id/resume', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.downloadCandidateResume);
router.post('/hr/candidates/:id/status', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.updateCandidateStatus);
router.post('/hr/candidates/:id/interviews', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.recordCandidateInterview);
router.post('/hr/candidates/:id/convert', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.convertCandidate);
router.post('/hr/candidates/:id/convert-employee', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.convertCandidateToEmployee);

router.get('/hr/batches', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listBatches);
router.post('/hr/batches', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createBatch);
router.post('/hr/domains', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createDomain);
router.post('/hr/domains/:id/toggle', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.toggleDomain);

router.get('/hr/interns', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listInterns);
router.post('/hr/interns', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createIntern);
router.post('/hr/interns/:id/update', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.updateInternMaster);
router.post('/hr/interns/:id/edit-rejected', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.editRejectedIntern);
router.post('/hr/interns/:id/extend', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.extendInternship);
router.post('/hr/interns/:id/terminate', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.terminateInternship);
router.post('/hr/interns/:id/mentor', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.assignInternMentor);
router.post('/hr/interns/:id/resubmit', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.resubmitIntern);
router.post('/hr/interns/:id/resend-welcome', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.resendInternWelcome);
router.post('/hr/interns/:id/convert-employee', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.convertInternToEmployee);

router.get('/hr/employees', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.listEmployees);
router.post('/hr/employees', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.createEmployee);
router.post('/hr/employees/:id/update', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.updateEmployeeMaster);
router.post('/hr/employees/:id/resubmit', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), hrController.resubmitEmployee);

// HR & Individual Shift Management
router.get('/hr/shifts', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), shiftController.shiftsPage);
router.post('/hr/shifts', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), shiftController.createShift);
router.post('/hr/shifts/:id/toggle', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), shiftController.toggleShift);
router.post('/hr/shifts/assign', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), shiftController.assignUserShift);
router.get('/hr/shifts/my', requireWorkspaceAuth, shiftController.myShiftPage);

// Organization & Department Routes
router.get('/org/departments', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), orgController.listDepartments);
router.post('/org/departments', requireWorkspaceAuth, requireRoles('super_admin'), orgController.createDepartment);
router.post('/org/departments/:id/delete', requireWorkspaceAuth, requireRoles('super_admin'), orgController.deleteDepartment);
router.post('/org/designations', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.createDesignation);
router.post('/org/designations/:id/toggle', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.toggleDesignation);
router.post('/org/designations/:id/delete', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.deleteDesignation);
router.get('/org/departments/:id', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), orgController.departmentDetail);
router.post('/org/departments/:id', requireWorkspaceAuth, requireRoles('super_admin'), orgController.updateDepartment);
router.post('/org/departments/:id/assign-employee', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.assignEmployee);
router.post('/org/departments/:id/assign-intern', requireWorkspaceAuth, requireRoles('super_admin', 'hr'), orgController.assignIntern);

// Admin & Governance Routes (Super Admin Control Room)
router.get('/admin/approvals', requireWorkspaceAuth, requireRoles('super_admin'), adminController.approvalsPage);
router.post('/approvals/request', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'team_lead'), adminController.submitApprovalRequest);
router.post('/admin/approvals/requests/:id/decide', requireWorkspaceAuth, requireRoles('super_admin'), adminController.decideApprovalRequest);
router.post('/admin/approvals/intern/:id/approve', requireWorkspaceAuth, requireRoles('super_admin'), adminController.approveIntern);
router.post('/admin/approvals/intern/:id/reject', requireWorkspaceAuth, requireRoles('super_admin'), adminController.rejectIntern);
router.post('/admin/approvals/employee/:id/approve', requireWorkspaceAuth, requireRoles('super_admin'), adminController.approveEmployee);
router.post('/admin/approvals/employee/:id/reject', requireWorkspaceAuth, requireRoles('super_admin'), adminController.rejectEmployee);

router.get('/admin/workforce', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.workforceDirectory);
router.get('/admin/live-monitor', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.liveMonitorPage);
router.get('/admin/live-monitor/json', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.liveMonitorJson);
router.get('/admin/monitoring/screenshots/:id', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.viewScreenshot);

router.get('/admin/projects', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.projectsControlPage);
router.get('/admin/projects/workload', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.pmWorkloadPage);
router.get('/admin/projects/workload/:pmId', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.pmWorkloadDetail);
router.post('/admin/projects', requireWorkspaceAuth, requireRoles('super_admin'), privateMultiOfficialDocUpload, superAdminController.createProjectControl);
router.get('/admin/projects/:id', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.projectControlDetail);
router.post('/admin/projects/:id/control', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.updateProjectControl);
router.post('/admin/projects/:id/delete-permanent', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.deleteProjectPermanent);
router.post('/admin/projects/:id/official-docs', requireWorkspaceAuth, requireRoles('super_admin', 'project_manager'), privateOfficialDocUpload, superAdminController.uploadOfficialDoc);
router.get('/projects/official-docs/:docId/download', requireWorkspaceAuth, pmMessagingDocsController.downloadOfficialDocScoped);

router.get('/admin/hr-accountability', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.hrAccountabilityPage);
router.get('/admin/notifications', requireWorkspaceAuth, requireRoles('super_admin'), communicationController.adminNotificationControlPage);

router.get('/admin/reports', requireWorkspaceAuth, requireRoles('super_admin', 'hr', 'project_manager', 'employee', 'intern'), superAdminController.reportsCenterPage);
router.get('/admin/reports/export', requireWorkspaceAuth, superAdminController.exportReport);

router.get('/admin/smtp', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.smtpCenterPage);
router.post('/admin/smtp/config', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.saveSmtpConfig);
router.post('/admin/smtp/test-connection', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.testSmtpAction);
router.post('/admin/smtp/test-email', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.sendSmtpTestEmailAction);
router.post('/admin/smtp/templates/:id/toggle', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.toggleEmailTemplate);
router.post('/admin/smtp/queue/process', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.processEmailQueueNow);

router.get('/admin/settings', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.settingsSecurityPage);
router.post('/admin/settings/designations', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.createDesignation);
router.post('/admin/settings/designations/:id/update', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.updateDesignation);
router.post('/admin/settings/designations/:id/toggle', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.toggleDesignation);
router.post('/admin/settings/departments/:id/toggle', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.toggleDepartment);

router.get('/admin/search', requireWorkspaceAuth, requireRoles('super_admin'), adminController.globalSearch);
router.get('/admin/users', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.peopleAndRolesPage);
router.post('/admin/users/create-person', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.addHrUser);
router.post('/admin/users/add-hr', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.addHrUser);
router.post('/admin/users/assign-role', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.assignRoleToUser);
router.post('/admin/users/:id/remove-role', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.removeRoleFromUser);
router.post('/admin/users/:id/toggle-status', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.toggleUserStatus);
router.post('/admin/users/:id/resend-invite', requireWorkspaceAuth, requireRoles('super_admin'), superAdminController.resendUserInvite);
router.get('/admin/users/:id', requireWorkspaceAuth, requireRoles('super_admin'), adminController.userDetail360);
router.post('/admin/users/:id/block', requireWorkspaceAuth, requireRoles('super_admin'), adminController.blockUser);
router.post('/admin/users/:id/reactivate', requireWorkspaceAuth, requireRoles('super_admin'), adminController.reactivateUser);
router.post('/admin/users/:id/revoke-sessions', requireWorkspaceAuth, requireRoles('super_admin'), adminController.revokeUserSessions);
router.post('/admin/users/:id/reset-password', requireWorkspaceAuth, requireRoles('super_admin'), adminController.initiatePasswordReset);

router.get('/admin/audit-logs', requireWorkspaceAuth, requireRoles('super_admin'), dashboardController.auditLogs);
router.get('/admin/system', requireWorkspaceAuth, requireRoles('super_admin'), dashboardController.systemGovernance);

module.exports = router;
