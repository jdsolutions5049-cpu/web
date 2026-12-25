const path = require('path');
const fs = require('fs');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Intern,
  Employee,
  Department,
  Designation,
  Domain,
  Batch,
  Client,
  Project,
  ProjectMember,
  ProjectMilestone,
  ProjectComment,
  ProjectOfficialDocument,
  ProjectDocumentAccessLog,
  ProjectRisk,
  Task,
  TaskChecklist,
  TaskComment,
  TaskReassignment,
  TaskTimeLog,
  TaskDeliverable,
  TaskTicket,
  ProjectDeliverable,
  AttendanceLog,
  AttendanceBreak,
  LeaveRequest,
  Meeting,
  MeetingDecision,
  DailyReport,
  Evaluation,
  UserSkill,
  Candidate,
  ApprovalRequest,
  WorkSession,
  MonitoringAgent,
  MonitoringScreenshot,
  SmtpConfig,
  EmailTemplate,
  EmailQueue,
  EmailDeliveryLog,
  AuditLog,
  LoginHistory,
  Notification,
} = require('../models');
const { OFFICIAL_DOC_DIR, DELIVERABLE_DIR, MONITORING_DIR, cleanupUploadedFiles } = require('../middleware/upload');
const { recordAuditEvent, formatIstTimestamp, formatHumanAuditAction } = require('../services/auditService');
const { computeTaskTrackingSummary, recalculateProjectTracking } = require('../services/projectTrackingService');
const { resolveCanonicalDesignation, createCanonicalDesignation, updateCanonicalDesignation } = require('../services/masterDataService');
const { generatePdfBuffer, generateXlsxBuffer } = require('../services/reportExportService');
const { generateEmployeeCode, generateUniqueUsername, generateTemporaryPassword, generateClientCode, generateProjectCode } = require('../services/idGenerator');
const { hashPassword } = require('../services/passwordService');
const {
  getEffectiveSmtpConfig,
  seedDefaultTemplates,
  testSmtpConnection,
  sendTestEmail,
  processEmailQueue,
  enqueueEmail,
  sendEmployeeWelcomeEmail,
  getWorkspaceBaseUrl,
  resolveInvitationStatus,
} = require('../services/mailService');

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

// ==================== PROJECT HEALTH & PROGRESS RULES ====================
const computeProjectHealth = (project, milestones = [], tasks = [], today = new Date().toISOString().slice(0, 10)) => {
  if (project.status === 'On Hold') return 'On Hold';
  if (project.status === 'Completed') return 'Completed';
  if (project.status === 'Closed') return 'Closed';
  if (project.targetDate && project.targetDate < today) return 'Delayed';

  const missedMilestone = milestones.some((m) => m.dueDate && m.dueDate < today && m.status !== 'Completed');
  const criticalOrHighOverdue = tasks.some(
    (t) => t.dueDate && t.dueDate < today && ['High', 'Critical'].includes(t.priority) && !['Approved', 'Completed'].includes(t.status)
  );
  if (missedMilestone || criticalOrHighOverdue) return 'At Risk';
  if (project.projectManagerId === null) return 'Needs PM Assignment';
  return 'On Track';
};
exports.computeProjectHealth = computeProjectHealth;

const computeProjectProgress = (_milestones = [], tasks = []) => {
  const s = computeTaskTrackingSummary(tasks);
  return {
    percent: s.percent,
    label: s.hasWork ? `${s.percent}%` : 'Not Started',
    hasWork: s.hasWork,
    completedTasks: s.completedTasks,
    totalTasks: s.totalTasks,
  };
};
exports.computeProjectProgress = computeProjectProgress;

// ==================== WORKFORCE DIRECTORY ====================
exports.workforceDirectory = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const kind = ['all', 'employee', 'intern'].includes(req.query.kind) ? req.query.kind : 'all';
    const statusFilter = ['active', 'inactive', 'pending', 'blocked'].includes(req.query.status) ? req.query.status : '';
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;

    const userWhere = {};
    if (statusFilter) userWhere.status = statusFilter;
    if (q) {
      userWhere[Op.or] = [
        { fullName: { [Op.like]: `%${q}%` } },
        { username: { [Op.like]: `%${q}%` } },
        { email: { [Op.like]: `%${q}%` } },
      ];
    }

    const empWhere = departmentId ? { departmentId } : {};
    const intWhere = departmentId ? { departmentId } : {};

    const [employees, interns, departments] = await Promise.all([
      kind !== 'intern'
        ? Employee.findAll({
          where: empWhere,
          include: [
            { model: User, as: 'user', where: userWhere, required: true, attributes: ['id', 'fullName', 'username', 'email', 'status'] },
            { model: Department, as: 'department', attributes: ['id', 'name'] },
          ],
          order: [['id', 'DESC']],
          limit: 120,
        })
        : [],
      kind !== 'employee'
        ? Intern.findAll({
          where: intWhere,
          include: [
            { model: User, as: 'user', where: userWhere, required: true, attributes: ['id', 'fullName', 'username', 'email', 'status'] },
            { model: Department, as: 'department', attributes: ['id', 'name'] },
            { model: Domain, as: 'domain', attributes: ['id', 'name'] },
            { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
          ],
          order: [['id', 'DESC']],
          limit: 120,
        })
        : [],
      Department.findAll({ order: [['name', 'ASC']] }),
    ]);

    res.render('admin/workforce', {
      title: 'Workforce Directory (360°)',
      employees,
      interns,
      departments,
      q,
      kind,
      statusFilter,
      departmentId,
    });
  } catch (error) {
    next(error);
  }
};

// ==================== LIVE WORKFORCE MONITOR & SCREEN MONITORING ====================
const buildLiveMonitorData = async () => {
  const today = new Date().toISOString().slice(0, 10);
  const [users, attendances, openBreaks, activeSessions, agents, activeTasks] = await Promise.all([
    User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 150 }),
    AttendanceLog.findAll({ where: { attendanceDate: today, isVoided: false } }),
    AttendanceBreak.findAll({ where: { breakEndAt: null } }),
    WorkSession.findAll({
      where: { endedAt: null },
      include: [
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
        { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title', 'status'] },
      ],
    }),
    MonitoringAgent.findAll(),
    Task.findAll({
      where: { status: { [Op.in]: ['To Do', 'In Progress', 'Under Review'] }, assigneeUserId: { [Op.ne]: null } },
      include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] }],
      order: [['updatedAt', 'DESC']],
    }),
  ]);

  const attMap = new Map(attendances.map((a) => [a.userId, a]));
  const breakSet = new Set(openBreaks.map((b) => b.userId));
  const sessMap = new Map(activeSessions.map((s) => [s.userId, s]));
  const agentMap = new Map(agents.map((ag) => [ag.userId, ag]));
  const taskMap = new Map();
  activeTasks.forEach((t) => { if (!taskMap.has(t.assigneeUserId)) taskMap.set(t.assigneeUserId, t); });

  return users.map((u) => {
    const att = attMap.get(u.id) || null;
    const sess = sessMap.get(u.id) || null;
    const agent = agentMap.get(u.id) || null;
    const task = sess?.task || taskMap.get(u.id) || null;
    const proj = sess?.project || task?.project || null;

    let workStatus = 'Not Checked-in';
    if (att?.status === 'On Leave') workStatus = 'On Leave';
    else if (breakSet.has(u.id)) workStatus = 'On Break';
    else if (sess && sess.status === 'Working') workStatus = 'Working';
    else if (att?.checkInAt && !att?.checkOutAt) workStatus = 'Working';

    return {
      user: u,
      workStatus,
      workMode: sess?.workMode || att?.mode || '—',
      project: proj ? `${proj.projectCode} - ${proj.name}` : '—',
      task: task ? `${task.taskCode} (${task.status})` : '—',
      monitoringStatus: agent ? agent.connectionStatus : 'Disconnected',
      consentAccepted: Boolean(sess?.consentAccepted || agent?.consentAcceptedAt),
      indicatorActive: Boolean(sess?.monitoringIndicatorActive && workStatus === 'Working'),
      intervalMinutes: agent?.screenshotIntervalMinutes || 15,
      retentionDays: agent?.retentionDays || 30,
      lastHeartbeatAt: agent?.lastHeartbeatAt || null,
    };
  });
};

exports.liveMonitorPage = async (req, res, next) => {
  try {
    const rows = await buildLiveMonitorData();
    const recentScreenshots = await MonitoringScreenshot.findAll({
      where: { isPurged: false },
      include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
      order: [['capturedAt', 'DESC']],
      limit: 20,
    });
    res.render('admin/live-monitor', {
      title: 'Live Workforce Monitor',
      rows,
      recentScreenshots,
      refreshedAtIst: formatIstTimestamp(new Date()),
    });
  } catch (error) {
    next(error);
  }
};

exports.liveMonitorJson = async (req, res, next) => {
  try {
    const rows = await buildLiveMonitorData();
    res.json({ refreshedAtIst: formatIstTimestamp(new Date()), rows });
  } catch (error) {
    next(error);
  }
};

exports.startWorkSession = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const consentAccepted = req.body.consentAccepted === '1' || req.body.consentAccepted === 'true';
  if (!consentAccepted) {
    return res.status(400).redirect(`${basePath}/dashboard?error=Explicit+monitoring+notice+and+consent+must+be+accepted+before+starting+work.`);
  }
  try {
    await WorkSession.update({ endedAt: new Date(), status: 'Checked Out', monitoringIndicatorActive: false }, { where: { userId: req.wsUser.id, endedAt: null } });
    const session = await WorkSession.create({
      userId: req.wsUser.id,
      status: 'Working',
      workMode: String(req.body.workMode || 'Office').slice(0, 40),
      projectId: req.body.projectId ? Number(req.body.projectId) : null,
      taskId: req.body.taskId ? Number(req.body.taskId) : null,
      startedAt: new Date(),
      consentAccepted: true,
      monitoringIndicatorActive: true,
    });
    await recordAuditEvent({ req, action: 'WORK_SESSION_STARTED', module: 'monitoring', targetType: 'work_session', targetId: session.id, details: { consentAccepted: true } });
    res.redirect(`${basePath}/dashboard?notice=Work+session+started+(monitoring+indicator+active).`);
  } catch (error) {
    next(error);
  }
};

exports.stopWorkSession = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    await WorkSession.update({ endedAt: new Date(), status: 'Checked Out', monitoringIndicatorActive: false }, { where: { userId: req.wsUser.id, endedAt: null } });
    await recordAuditEvent({ req, action: 'WORK_SESSION_STOPPED', module: 'monitoring', targetType: 'user', targetId: req.wsUser.id });
    res.redirect(`${basePath}/dashboard?notice=Work+session+stopped.`);
  } catch (error) {
    next(error);
  }
};

exports.agentHeartbeat = async (req, res, next) => {
  try {
    const deviceId = String(req.body.deviceId || '').trim().slice(0, 120);
    const agentVersion = String(req.body.agentVersion || '').trim().slice(0, 40);
    const [agent] = await MonitoringAgent.findOrCreate({
      where: { userId: req.wsUser.id },
      defaults: {
        userId: req.wsUser.id,
        deviceId,
        agentVersion,
        connectionStatus: 'Connected',
        lastHeartbeatAt: new Date(),
        screenshotIntervalMinutes: 15,
        retentionDays: 30,
      },
    });
    await agent.update({ deviceId: deviceId || agent.deviceId, agentVersion: agentVersion || agent.agentVersion, connectionStatus: 'Connected', lastHeartbeatAt: new Date() });
    res.json({ ok: true, connectionStatus: 'Connected', intervalMinutes: agent.screenshotIntervalMinutes, retentionDays: agent.retentionDays });
  } catch (error) {
    next(error);
  }
};

exports.viewScreenshot = async (req, res, next) => {
  try {
    const shot = await MonitoringScreenshot.findByPk(req.params.id);
    if (!shot || shot.isPurged) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Screenshot not found or purged.' });
    await recordAuditEvent({ req, action: 'SCREENSHOT_ACCESSED', module: 'monitoring', targetType: 'monitoring_screenshot', targetId: shot.id, details: { targetUserId: shot.userId } });
    const resolved = path.resolve(MONITORING_DIR, shot.storageKey);
    if (!resolved.startsWith(path.resolve(MONITORING_DIR)) || !fs.existsSync(resolved)) {
      return res.status(404).render('error', { title: 'File Missing', statusCode: 404, message: 'Screenshot file is not present on disk.' });
    }
    res.set('X-Content-Type-Options', 'nosniff');
    res.sendFile(resolved);
  } catch (error) {
    next(error);
  }
};

// ==================== CANONICAL PROJECTS PORTFOLIO & CONTROL ====================
const PROJECT_CATEGORIES = [
  'Web Development',
  'Software Development',
  'AI/ML',
  'Automation',
  'Data Analytics',
  'Mechanical / CAD',
  'Internal Operations',
  'Other',
];

exports.projectsControlPage = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const q = String(req.query.q || '').trim();
    const pmFilter = req.query.pmId ? String(req.query.pmId).trim() : '';
    const statusFilter = String(req.query.status || '').trim();
    const healthFilter = String(req.query.health || '').trim();
    const priorityFilter = String(req.query.priority || '').trim();
    const clientFilter = req.query.clientId ? Number(req.query.clientId) : null;
    const dueFrom = String(req.query.dueFrom || '').trim();
    const dueTo = String(req.query.dueTo || '').trim();
    const sort = ['newest', 'deadline_asc', 'name_asc', 'updated_desc'].includes(req.query.sort) ? req.query.sort : 'newest';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = 20;

    const [projects, milestones, tasks, pms, teamLeads, clients, allActiveUsers, departments] = await Promise.all([
      Project.findAll({
        include: [
          { model: Client, as: 'client', attributes: ['id', 'companyName'] },
          { model: Department, as: 'department', attributes: ['id', 'name', 'code'], required: false },
          { model: User, as: 'projectManager', attributes: ['id', 'fullName', 'username'] },
          { model: User, as: 'teamLead', attributes: ['id', 'fullName', 'username'] },
          { model: ProjectMember, as: 'projectMemberships', attributes: ['id', 'userId'] },
        ],
        order: [['id', 'DESC']],
      }),
      ProjectMilestone.findAll(),
      Task.findAll({ attributes: ['id', 'projectId', 'priority', 'status', 'dueDate'] }),
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'project_manager' }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName', 'username', 'email'],
        order: [['fullName', 'ASC']],
      }),
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'team_lead' }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName', 'username'],
        order: [['fullName', 'ASC']],
      }),
      Client.findAll({ order: [['companyName', 'ASC']], limit: 150 }),
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', attributes: ['slug'], through: { attributes: [] } }],
        attributes: ['id', 'fullName', 'username'],
        order: [['fullName', 'ASC']],
        limit: 250,
      }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
    ]);

    // Eligible project contributors: active Employees/Interns/TLs/Mentors/PMs (exclude Super-Admin-only or HR-only without contributor role)
    const eligibleContributors = allActiveUsers.filter((u) => {
      const slugs = (u.roles || []).map((r) => r.slug);
      return slugs.some((s) => ['employee', 'intern', 'team_lead', 'mentor', 'project_manager'].includes(s));
    });

    const enrichedAll = projects.map((p) => {
      const pMs = milestones.filter((m) => m.projectId === p.id);
      const pTasks = tasks.filter((t) => t.projectId === p.id);
      const health = computeProjectHealth(p, pMs, pTasks, today);
      const progress = computeProjectProgress(pMs, pTasks);
      const overdueTaskCount = pTasks.filter((t) => t.dueDate && t.dueDate < today && !['Approved', 'Completed'].includes(t.status)).length;
      return {
        project: p,
        health,
        progress,
        taskCount: pTasks.length,
        completedTaskCount: progress.completedTasks,
        memberCount: p.projectMemberships ? p.projectMemberships.length : 0,
        overdueTaskCount,
      };
    });

    const kpis = {
      total: enrichedAll.length,
      planning: enrichedAll.filter((i) => i.project.status === 'Planning').length,
      active: enrichedAll.filter((i) => ['In Progress', 'Under Review'].includes(i.project.status)).length,
      completed: enrichedAll.filter((i) => i.project.status === 'Completed').length,
      onHold: enrichedAll.filter((i) => i.project.status === 'On Hold').length,
      delayed: enrichedAll.filter((i) => i.health === 'Delayed').length,
      atRisk: enrichedAll.filter((i) => i.health === 'At Risk').length,
      needsPm: enrichedAll.filter((i) => !i.project.projectManagerId && !['Completed', 'Closed'].includes(i.project.status)).length,
    };

    let filtered = enrichedAll.filter((item) => {
      const p = item.project;
      if (q) {
        const ql = q.toLowerCase();
        if (!p.projectCode.toLowerCase().includes(ql) && !p.name.toLowerCase().includes(ql)) return false;
      }
      if (pmFilter === 'unassigned') {
        if (p.projectManagerId !== null) return false;
      } else if (pmFilter && Number(pmFilter) !== p.projectManagerId) {
        return false;
      }
      if (statusFilter && p.status !== statusFilter) return false;
      if (healthFilter && item.health !== healthFilter) return false;
      if (priorityFilter && p.priority !== priorityFilter) return false;
      if (clientFilter && p.clientId !== clientFilter) return false;
      if (dueFrom && (!p.targetDate || p.targetDate < dueFrom)) return false;
      if (dueTo && (!p.targetDate || p.targetDate > dueTo)) return false;
      return true;
    });

    if (sort === 'deadline_asc') {
      filtered = filtered.sort((a, b) => (a.project.targetDate || '9999-12-31').localeCompare(b.project.targetDate || '9999-12-31'));
    } else if (sort === 'name_asc') {
      filtered = filtered.sort((a, b) => a.project.name.localeCompare(b.project.name));
    } else if (sort === 'updated_desc') {
      filtered = filtered.sort((a, b) => new Date(b.project.updatedAt) - new Date(a.project.updatedAt));
    }

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const safePage = Math.min(page, totalPages);
    const pagedProjects = filtered.slice((safePage - 1) * limit, safePage * limit);

    res.render('admin/projects', {
      title: 'Projects Portfolio',
      projects: pagedProjects,
      kpis,
      pms,
      teamLeads,
      clients,
      departments,
      eligibleContributors,
      categories: PROJECT_CATEGORIES,
      totalCount,
      page: safePage,
      totalPages,
      filters: { q, pmId: pmFilter, status: statusFilter, health: healthFilter, priority: priorityFilter, clientId: clientFilter, dueFrom, dueTo, sort },
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createProjectControl = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 160);
  const category = PROJECT_CATEGORIES.includes(req.body.category) ? req.body.category : 'Web Development';
  const projectScopeInput = req.body.projectScope === 'Client' ? 'Client' : 'Internal';
  const clientName = String(req.body.clientName || '').trim().slice(0, 140);
  const clientIdInput = req.body.clientId ? Number(req.body.clientId) : null;
  const departmentId = req.body.departmentId ? Number(req.body.departmentId) : null;
  const projectManagerId = req.body.projectManagerId ? Number(req.body.projectManagerId) : null;
  const teamLeadId = req.body.teamLeadId ? Number(req.body.teamLeadId) : null;
  const priority = ['Low', 'Medium', 'High', 'Critical'].includes(req.body.priority) ? req.body.priority : 'Medium';
  let status = ['Planning', 'In Progress', 'Under Review', 'On Hold'].includes(req.body.status) ? req.body.status : 'Planning';
  const startDate = req.body.startDate ? String(req.body.startDate).trim() : null;
  const targetDate = req.body.targetDate ? String(req.body.targetDate).trim() : null;
  const description = String(req.body.description || '').trim() || null;
  const objective = String(req.body.approvedScope || '').trim().slice(0, 255) || null;
  const techStack = String(req.body.techStack || '').trim().slice(0, 255) || null;
  const githubUrlRaw = String(req.body.githubUrl || '').trim().slice(0, 255);
  const githubUrl = githubUrlRaw && /^https?:\/\//i.test(githubUrlRaw) ? githubUrlRaw : null;

  const rawExtTitles = Array.isArray(req.body.externalLinkTitles) ? req.body.externalLinkTitles : (req.body.externalLinkTitles ? [req.body.externalLinkTitles] : []);
  const rawExtUrls = Array.isArray(req.body.externalLinkUrls) ? req.body.externalLinkUrls : (req.body.externalLinkUrls ? [req.body.externalLinkUrls] : []);
  const externalLinks = [];
  for (let i = 0; i < rawExtUrls.length; i += 1) {
    const u = String(rawExtUrls[i] || '').trim();
    if (/^https?:\/\//i.test(u)) {
      externalLinks.push({ title: String(rawExtTitles[i] || u).trim().slice(0, 80), url: u.slice(0, 255) });
    }
  }

  const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
  if (!name) {
    return res.redirect(`${basePath}/admin/projects?error=Project+name+is+required.`);
  }
  if ((startDate && !isIsoDate(startDate)) || (targetDate && !isIsoDate(targetDate))) {
    return res.redirect(`${basePath}/admin/projects?error=Invalid+date+format.+Use+YYYY-MM-DD.`);
  }
  if (startDate && targetDate && targetDate < startDate) {
    cleanupUploadedFiles(req.uploadedOfficialDocs);
    return res.redirect(`${basePath}/admin/projects?error=Deadline+must+be+on+or+after+the+start+date.`);
  }
  if (req.body.projectManagerId && (!Number.isInteger(projectManagerId) || projectManagerId <= 0)) {
    cleanupUploadedFiles(req.uploadedOfficialDocs);
    return res.redirect(`${basePath}/admin/projects?error=Invalid+Project+Manager+selection.`);
  }
  if (githubUrlRaw && !githubUrl) {
    cleanupUploadedFiles(req.uploadedOfficialDocs);
    return res.redirect(`${basePath}/admin/projects?error=GitHub+Repository+URL+must+start+with+http://+or+https://.`);
  }

  // Rule: A project cannot move into active execution until an authorized Project Manager is assigned
  if (!projectManagerId && ['In Progress', 'Under Review'].includes(status)) {
    status = 'Planning';
  }

  try {
    if (departmentId) {
      const dept = await Department.findOne({ where: { id: departmentId, isActive: true } });
      if (!dept) {
        return res.redirect(`${basePath}/admin/projects?error=Selected+Department+is+invalid+or+inactive.`);
      }
    }
    // Validate PM actually possesses project_manager role if selected
    if (projectManagerId) {
      const pmUser = await User.findOne({
        where: { id: projectManagerId, status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'project_manager' }, required: true, through: { attributes: [] } }],
      });
      if (!pmUser) {
        return res.redirect(`${basePath}/admin/projects?error=Selected+Project+Manager+must+be+an+active+user+with+the+Project+Manager+role.`);
      }
    }

    const rawMembers = req.body.memberUserIds;
    const memberIds = (Array.isArray(rawMembers) ? rawMembers : (rawMembers ? [rawMembers] : []))
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);

    const uploadedDocs = Array.isArray(req.uploadedOfficialDocs) ? req.uploadedOfficialDocs : [];
    const rawDocCategory = String(req.body.documentCategory || 'Other Project Documents').trim();
    const DOC_CATEGORY_MAP = {
      'Project Brief': 'Project Brief',
      'Business Requirements': 'BRD',
      'SRS / Technical Specification': 'SRS',
      'Scope and Deliverables': 'Reference Materials',
      'Contract / Client Documents': 'Other Project Documents',
      'UI / Design References': 'UI/UX Designs',
      'Other Project Documents': 'Other Project Documents',
    };
    const dbDocCategory = DOC_CATEGORY_MAP[rawDocCategory] || 'Other Project Documents';
    const docVisibility = req.body.documentVisibility === 'ProjectTeam' ? 'ProjectTeam' : 'AdminAndPM';
    const docAudience = docVisibility === 'ProjectTeam' ? 'EntireProject' : 'OwnerShare';

    const { project, duplicate, createdDocs = [] } = await sequelize.transaction(async (transaction) => {
      let resolvedClientId = projectScopeInput === 'Client' || clientIdInput || clientName ? clientIdInput : null;
      if (!resolvedClientId && clientName) {
        let client = await Client.findOne({ where: { companyName: clientName }, transaction });
        if (!client) {
          const clientCode = await generateClientCode(sequelize, transaction);
          client = await Client.create({
            clientCode,
            companyName: clientName,
            contactName: clientName,
            status: 'active',
            createdBy: req.wsUser.id,
          }, { transaction });
        }
        resolvedClientId = client.id;
      }

      const recentDuplicate = await Project.findOne({
        where: {
          name,
          clientId: resolvedClientId || null,
          projectManagerId: projectManagerId || null,
          createdBy: req.wsUser.id,
          createdAt: { [Op.gte]: new Date(Date.now() - 30000) },
        },
        order: [['id', 'DESC']],
        transaction,
      });
      if (recentDuplicate) {
        return { project: recentDuplicate, duplicate: true };
      }

      const projectCode = await generateProjectCode(sequelize, transaction);

      const created = await Project.create({
        projectCode,
        name,
        category,
        description,
        objective,
        projectScope: resolvedClientId ? 'Client' : 'Internal',
        clientId: resolvedClientId || null,
        departmentId: departmentId || null,
        projectManagerId: projectManagerId || null,
        teamLeadId: teamLeadId || null,
        techStack,
        githubUrl,
        externalLinksJson: externalLinks.length ? externalLinks : null,
        startDate,
        targetDate,
        priority,
        status,
        createdBy: req.wsUser.id,
      }, { transaction });

      const allMembers = Array.from(new Set([
        ...(projectManagerId ? [projectManagerId] : []),
        ...(teamLeadId ? [teamLeadId] : []),
        ...memberIds,
      ]));
      for (const uid of allMembers) {
        const roleLabel = uid === projectManagerId ? 'Project Manager' : (uid === teamLeadId ? 'Team Lead' : 'Member');
        await ProjectMember.findOrCreate({
          where: { projectId: created.id, userId: uid },
          defaults: { roleInProject: roleLabel },
          transaction,
        });
      }
      const createdDocs = [];
      for (const file of uploadedDocs) {
        const ext = String(file.ext || path.extname(file.fileName || '')).toLowerCase();
        const fileType = ext.replace(/^\./, '').toUpperCase().slice(0, 16) || 'OTHER';
        const docTitle = path.basename(file.fileName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 180) || file.fileName.slice(0, 180);
        const docDesc = rawDocCategory !== dbDocCategory
          ? `[${rawDocCategory}] Uploaded during project creation`
          : 'Uploaded during project creation';
        const doc = await ProjectOfficialDocument.create({
          projectId: created.id,
          title: docTitle,
          documentCategory: dbDocCategory,
          fileType,
          description: docDesc,
          fileName: file.fileName,
          storageKey: file.storageKey,
          mimeType: file.mimeType,
          fileSize: file.fileSize,
          versionNumber: 1,
          visibility: docVisibility,
          audienceType: docAudience,
          uploadedBy: req.wsUser.id,
        }, { transaction });
        await ProjectDocumentAccessLog.create({
          documentId: doc.id,
          userId: req.wsUser.id,
          action: 'upload',
          details: `Uploaded ${file.fileName} (${rawDocCategory}) during project creation`,
        }, { transaction });
        createdDocs.push(doc);
      }
      return { project: created, duplicate: false, createdDocs };
    });

    if (!duplicate) {
      await recordAuditEvent({
        req,
        action: 'PROJECT_CREATED',
        module: 'projects',
        targetType: 'project',
        targetId: project.id,
        newValue: { projectCode: project.projectCode, name, category, projectManagerId, priority, status, officialDocsCount: createdDocs.length },
      }).catch(() => {});

      if (projectManagerId) {
        const pm = await User.findByPk(projectManagerId, { attributes: ['id', 'fullName', 'email'] });
        const pmProjectUrl = `${getWorkspaceBaseUrl()}/projects/${project.id}`;
        const allocKey = `prj_alloc_${project.id}_${projectManagerId}`;
        if (pm) {
          await Notification.findOrCreate({
            where: { userId: pm.id, dedupeKey: allocKey },
            defaults: {
              userId: pm.id,
              senderUserId: req.wsUser.id,
              notificationType: 'system',
              priority: 'Normal',
              deliveryStatus: 'InApp',
              dedupeKey: allocKey,
              title: `Project Assigned: ${project.projectCode} — ${project.name}`,
              message: `You were appointed Project Manager for ${project.name} (${project.projectCode}) by ${req.wsUser.fullName}. Client: ${clientName || 'Internal'} · Deadline: ${project.targetDate || 'TBD'}.`,
              linkPath: `/projects/${project.id}`,
              isRead: false,
              createdAt: new Date(),
            },
          }).catch(() => {});
        }
        if (pm?.email) {
          await enqueueEmail({
            recipientEmail: pm.email,
            recipientUserId: pm.id,
            templateKey: 'project_assigned',
            vars: {
              recipientName: pm.fullName,
              projectCode: project.projectCode,
              projectName: project.name,
              roleNote: `Project Manager (Assigned by ${req.wsUser.fullName})`,
              clientName: clientName || 'Internal',
              scope: project.objective || 'See project workspace',
              priority: project.priority,
              startDate: project.startDate || 'Immediate',
              targetDate: project.targetDate || 'TBD',
              projectUrl: pmProjectUrl,
            },
            relatedType: 'project',
            relatedId: project.id,
            triggeredBy: req.wsUser.id,
            idempotencyKey: allocKey,
          }).catch(() => {});
        }
      }
    }

    const noticeMsg = projectManagerId
      ? `Project ${project.projectCode} created${createdDocs.length ? ` with ${createdDocs.length} document(s)` : ''}.`
      : `Project ${project.projectCode} saved in Planning (Needs PM Assignment)${createdDocs.length ? ` with ${createdDocs.length} document(s)` : ''}.`;
    res.redirect(`${basePath}/admin/projects/${project.id}?notice=${encodeURIComponent(noticeMsg)}`);
  } catch (error) {
    cleanupUploadedFiles(req.uploadedOfficialDocs);
    next(error);
  }
};

exports.pmWorkloadPage = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [pms, projects, milestones, tasks, memberships, activeRisks, explanationRequests] = await Promise.all([
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'project_manager' }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName', 'username', 'email'],
        order: [['fullName', 'ASC']],
      }),
      Project.findAll({ order: [['updatedAt', 'DESC']] }),
      ProjectMilestone.findAll({ order: [['dueDate', 'ASC']] }),
      Task.findAll({ attributes: ['id', 'projectId', 'priority', 'status', 'dueDate', 'updatedAt'] }),
      ProjectMember.findAll({ attributes: ['projectId', 'userId'] }),
      ProjectRisk.findAll({ where: { status: { [Op.ne]: 'Closed' } }, attributes: ['id', 'projectId', 'title', 'mitigationPlan', 'status'] }),
      ApprovalRequest.findAll({ where: { requestType: 'PM Explanation' }, attributes: ['id', 'projectId', 'status', 'description', 'createdAt'], order: [['createdAt', 'DESC']] }),
    ]);

    const rows = pms.map((pm) => {
      const pmProjects = projects.filter((p) => p.projectManagerId === pm.id);
      const pmProjectIds = new Set(pmProjects.map((p) => p.id));
      const pmTasks = tasks.filter((t) => pmProjectIds.has(t.projectId));
      const uniqueMembers = new Set(memberships.filter((m) => pmProjectIds.has(m.projectId)).map((m) => m.userId));
      const pmMilestones = milestones.filter((m) => pmProjectIds.has(m.projectId) && m.status !== 'Completed' && m.dueDate && m.dueDate >= today);
      const nextMilestone = pmMilestones.length ? pmMilestones[0] : null;
      const pmRecoveryPlans = activeRisks.filter((r) => pmProjectIds.has(r.projectId) && r.mitigationPlan && r.mitigationPlan.trim().length > 0);
      const pmExplanations = explanationRequests.filter((e) => pmProjectIds.has(e.projectId) && ['Pending', 'Correction Requested'].includes(e.status));

      let activeProjects = 0;
      let planningProjects = 0;
      let atRiskProjects = 0;
      let delayedProjects = 0;
      let nextDeadline = null;
      let lastActivity = null;

      pmProjects.forEach((p) => {
        const pMs = milestones.filter((m) => m.projectId === p.id);
        const pTs = pmTasks.filter((t) => t.projectId === p.id);
        const h = computeProjectHealth(p, pMs, pTs, today);
        if (['In Progress', 'Under Review'].includes(p.status)) activeProjects += 1;
        if (p.status === 'Planning') planningProjects += 1;
        if (h === 'At Risk') atRiskProjects += 1;
        if (h === 'Delayed') delayedProjects += 1;
        if (p.targetDate && !['Completed', 'Closed'].includes(p.status)) {
          if (!nextDeadline || p.targetDate < nextDeadline) nextDeadline = p.targetDate;
        }
        if (!lastActivity || new Date(p.updatedAt) > new Date(lastActivity)) lastActivity = p.updatedAt;
      });

      const completedTasks = pmTasks.filter((t) => ['Approved', 'Completed'].includes(t.status)).length;
      const overdueTasks = pmTasks.filter((t) => t.dueDate && t.dueDate < today && !['Approved', 'Completed'].includes(t.status)).length;
      const pendingTasks = pmTasks.length - completedTasks;

      return {
        pm,
        totalProjects: pmProjects.length,
        activeProjects,
        planningProjects,
        atRiskProjects,
        delayedProjects,
        teamMemberCount: uniqueMembers.size,
        assignedTasks: pmTasks.length,
        completedTasks,
        pendingTasks,
        overdueTasks,
        nextDeadline,
        upcomingMilestonesCount: pmMilestones.length,
        nextMilestone,
        recoveryPlansCount: pmRecoveryPlans.length + pmExplanations.length,
        latestRecoveryPlan: pmRecoveryPlans[0]?.mitigationPlan || pmExplanations[0]?.description || null,
        lastActivity,
      };
    });

    res.render('admin/pm-workload', {
      title: 'Project Manager Workload',
      rows,
      formatIstTimestamp,
    });
  } catch (error) {
    next(error);
  }
};

exports.pmWorkloadDetail = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const pm = await User.findByPk(req.params.pmId, { attributes: ['id', 'fullName', 'username', 'email'] });
    if (!pm) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Project Manager not found.' });

    const pmProjects = await Project.findAll({
      where: { projectManagerId: pm.id },
      include: [
        { model: Client, as: 'client', attributes: ['id', 'companyName'] },
        { model: ProjectMember, as: 'projectMemberships', include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }] },
      ],
      order: [['updatedAt', 'DESC']],
    });
    const projectIds = pmProjects.map((p) => p.id);
    const [milestones, tasks, deliverables, risks, history] = projectIds.length
      ? await Promise.all([
        ProjectMilestone.findAll({ where: { projectId: projectIds }, order: [['dueDate', 'ASC']] }),
        Task.findAll({ where: { projectId: projectIds }, include: [{ model: User, as: 'assignee', attributes: ['id', 'fullName'] }], order: [['dueDate', 'ASC']] }),
        ProjectDeliverable.findAll({ where: { projectId: projectIds }, include: [{ model: User, as: 'submitter', attributes: ['id', 'fullName'] }], order: [['createdAt', 'DESC']], limit: 30 }),
        ProjectRisk.findAll({ where: { projectId: projectIds }, order: [['id', 'DESC']] }),
        AuditLog.findAll({ where: { targetType: 'project', targetId: projectIds.map(String) }, order: [['createdAt', 'DESC']], limit: 30 }),
      ])
      : [[], [], [], [], []];

    const projectDetails = pmProjects.map((p) => {
      const pMs = milestones.filter((m) => m.projectId === p.id);
      const pTs = tasks.filter((t) => t.projectId === p.id);
      return {
        project: p,
        health: computeProjectHealth(p, pMs, pTs, today),
        progress: computeProjectProgress(pMs, pTs),
        overdueTasks: pTs.filter((t) => t.dueDate && t.dueDate < today && !['Approved', 'Completed'].includes(t.status)),
        upcomingMilestones: pMs.filter((m) => m.status !== 'Completed'),
        risks: risks.filter((r) => r.projectId === p.id),
      };
    });

    res.render('admin/pm-workload-detail', {
      title: `PM Workload: ${pm.fullName}`,
      pm,
      projectDetails,
      tasks,
      deliverables,
      history,
      today,
      formatIstTimestamp,
    });
  } catch (error) {
    next(error);
  }
};

exports.projectControlDetail = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const project = await Project.findByPk(req.params.id, {
      include: [
        { model: Client, as: 'client' },
        { model: Department, as: 'department', attributes: ['id', 'name', 'code'], required: false },
        { model: User, as: 'projectManager', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
        { model: ProjectMember, as: 'projectMemberships', include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }] },
      ],
    });
    if (!project) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Project not found.' });

    const [milestones, tasks, risks, officialDocs, deliverables, decisions, approvalRequests, commentCount, protectedCounts, users, pms, departments, history] = await Promise.all([
      ProjectMilestone.findAll({ where: { projectId: project.id }, order: [['dueDate', 'ASC']] }),
      Task.findAll({ where: { projectId: project.id }, include: [{ model: User, as: 'assignee', attributes: ['id', 'fullName'] }], order: [['id', 'DESC']] }),
      ProjectRisk.findAll({ where: { projectId: project.id }, include: [{ model: User, as: 'owner', attributes: ['id', 'fullName'] }], order: [['id', 'DESC']] }),
      ProjectOfficialDocument.findAll({ where: { projectId: project.id }, include: [{ model: User, as: 'uploader', attributes: ['id', 'fullName'] }], order: [['createdAt', 'DESC']] }),
      ProjectDeliverable.findAll({
        where: { projectId: project.id },
        include: [
          { model: User, as: 'submitter', attributes: ['id', 'fullName'] },
          { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
          { model: Task, as: 'task', attributes: ['id', 'title'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      MeetingDecision.findAll({ where: { projectId: project.id }, include: [{ model: User, as: 'owner', attributes: ['id', 'fullName'] }], order: [['createdAt', 'DESC']] }),
      ApprovalRequest.findAll({ where: { projectId: project.id }, order: [['createdAt', 'DESC']] }),
      ProjectComment.count({ where: { projectId: project.id } }),
      Promise.all([
        ApprovalRequest.count({ where: { projectId: project.id } }),
        Meeting.count({ where: { projectId: project.id } }),
        DailyReport.count({ where: { projectId: project.id } }),
        TaskTimeLog.count({ where: { projectId: project.id } }),
      ]),
      User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 150 }),
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'project_manager' }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName'],
        order: [['fullName', 'ASC']],
      }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      AuditLog.findAll({ where: { targetType: 'project', targetId: String(project.id) }, order: [['createdAt', 'DESC']], limit: 30 }),
    ]);

    const health = computeProjectHealth(project, milestones, tasks, today);
    const progressInfo = computeProjectProgress(milestones, tasks);
    const deleteImpact = {
      members: (project.projectMemberships || []).length,
      tasks: tasks.length,
      milestones: milestones.length,
      officialDocs: officialDocs.length,
      deliverables: deliverables.length,
      risks: risks.length,
      comments: commentCount,
      protectedCount: protectedCounts.reduce((a, b) => a + b, 0),
    };

    res.render('admin/project-detail', {
      title: `Project Control: ${project.name}`,
      project,
      health,
      progressInfo,
      milestones,
      tasks,
      risks,
      officialDocs,
      deliverables,
      decisions,
      approvalRequests,
      deleteImpact,
      users,
      pms,
      departments,
      history,
      formatIstTimestamp,
      formatHumanAuditAction,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.deleteProjectPermanent = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const confirmCode = String(req.body.confirmCode || '').trim();
  try {
    const project = await Project.findByPk(req.params.id, {
      include: [
        { model: Client, as: 'client', attributes: ['id', 'companyName'] },
        { model: User, as: 'projectManager', attributes: ['id', 'fullName'] },
      ],
    });
    if (!project) return res.redirect(`${basePath}/admin/projects?error=Project+not+found.`);

    if (confirmCode !== project.projectCode) {
      return res.redirect(`${basePath}/admin/projects/${project.id}?error=${encodeURIComponent(`Confirmation failed: type exact Project Code "${project.projectCode}" to permanently delete.`)}`);
    }

    const [approvalCount, meetingCount, dailyReportCount, timeLogCount, ticketCount] = await Promise.all([
      ApprovalRequest.count({ where: { projectId: project.id } }),
      Meeting.count({ where: { projectId: project.id } }),
      DailyReport.count({ where: { projectId: project.id } }),
      TaskTimeLog.count({ where: { projectId: project.id } }),
      TaskTicket.count({ where: { projectId: project.id } }),
    ]);
    if (ticketCount > 0) {
      return res.redirect(`${basePath}/admin/projects/${project.id}?error=${encodeURIComponent('This project cannot be permanently deleted because it contains task ticket history.')}`);
    }
    const protectedCount = approvalCount + meetingCount + dailyReportCount + timeLogCount;
    if (protectedCount > 0) {
      return res.redirect(`${basePath}/admin/projects/${project.id}?error=${encodeURIComponent(`Permanent delete blocked: ${protectedCount} protected company record(s) (approvals, meetings, daily reports, or time logs) reference this project. Use Archive / Close instead.`)}`);
    }

    const [officialDocs, deliverables, taskRows, memberCount, milestoneCount, riskCount, commentCount] = await Promise.all([
      ProjectOfficialDocument.findAll({ where: { projectId: project.id }, attributes: ['id', 'storageKey'] }),
      ProjectDeliverable.findAll({ where: { projectId: project.id }, attributes: ['id', 'storageKey'] }),
      Task.findAll({ where: { projectId: project.id }, attributes: ['id'] }),
      ProjectMember.count({ where: { projectId: project.id } }),
      ProjectMilestone.count({ where: { projectId: project.id } }),
      ProjectRisk.count({ where: { projectId: project.id } }),
      ProjectComment.count({ where: { projectId: project.id } }),
    ]);

    const taskIds = taskRows.map((t) => t.id);

    await sequelize.transaction(async (transaction) => {
      if (taskIds.length) {
        await TaskChecklist.destroy({ where: { taskId: taskIds }, transaction });
        await TaskComment.destroy({ where: { taskId: taskIds }, transaction });
        await TaskReassignment.destroy({ where: { taskId: taskIds }, transaction });
        await Task.destroy({ where: { id: taskIds }, transaction });
      }
      await ProjectDeliverable.destroy({ where: { projectId: project.id }, transaction });
      await ProjectOfficialDocument.destroy({ where: { projectId: project.id }, transaction });
      await ProjectRisk.destroy({ where: { projectId: project.id }, transaction });
      await ProjectComment.destroy({ where: { projectId: project.id }, transaction });
      await ProjectMilestone.destroy({ where: { projectId: project.id }, transaction });
      await ProjectMember.destroy({ where: { projectId: project.id }, transaction });
      await MeetingDecision.update({ projectId: null }, { where: { projectId: project.id }, transaction });
      await Project.destroy({ where: { id: project.id }, transaction });
    });

    // Clean up project-only private files after verifying no other record shares the storageKey
    for (const d of officialDocs) {
      if (!d.storageKey) continue;
      const shared = await ProjectOfficialDocument.count({ where: { storageKey: d.storageKey } });
      if (shared === 0) {
        const p = path.resolve(OFFICIAL_DOC_DIR, d.storageKey);
        if (p.startsWith(path.resolve(OFFICIAL_DOC_DIR)) && fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
    for (const d of deliverables) {
      if (!d.storageKey) continue;
      const shared = await ProjectDeliverable.count({ where: { storageKey: d.storageKey } });
      if (shared === 0) {
        const p = path.resolve(DELIVERABLE_DIR, d.storageKey);
        if (p.startsWith(path.resolve(DELIVERABLE_DIR)) && fs.existsSync(p)) fs.unlinkSync(p);
      }
    }

    await recordAuditEvent({
      req,
      action: 'PROJECT_PERMANENTLY_DELETED',
      module: 'projects',
      targetType: 'project',
      targetId: project.id,
      previousValue: {
        projectCode: project.projectCode,
        name: project.name,
        client: project.client ? project.client.companyName : null,
        projectManager: project.projectManager ? project.projectManager.fullName : null,
        dependencies: {
          members: memberCount,
          tasks: taskIds.length,
          milestones: milestoneCount,
          officialDocs: officialDocs.length,
          deliverables: deliverables.length,
          risks: riskCount,
          comments: commentCount,
        },
      },
      newValue: { deletedBy: req.wsUser.id, deletedAt: new Date().toISOString() },
    });

    res.redirect(`${basePath}/admin/projects?notice=${encodeURIComponent(`Project ${project.projectCode} (${project.name}) permanently deleted. Shared clients and audit trail preserved.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.updateProjectControl = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const project = await Project.findByPk(req.params.id);
    if (!project) return res.redirect(`${basePath}/admin/projects?error=Project+not+found.`);

    const prev = {
      projectManagerId: project.projectManagerId,
      departmentId: project.departmentId,
      priority: project.priority,
      targetDate: project.targetDate,
      status: project.status,
    };

    const actionType = String(req.body.actionType || 'update');
    const updates = {};
    if (req.body.departmentId !== undefined) {
      const nextDeptId = req.body.departmentId ? Number(req.body.departmentId) : null;
      if (nextDeptId) {
        const dept = await Department.findOne({ where: { id: nextDeptId, isActive: true } });
        if (!dept) {
          return res.redirect(`${basePath}/admin/projects/${project.id}?error=Selected+Department+is+invalid+or+inactive.`);
        }
      }
      updates.departmentId = nextDeptId;
    }
    if (req.body.projectManagerId !== undefined && req.body.projectManagerId !== '') {
      const nextPmId = Number(req.body.projectManagerId);
      if (!Number.isInteger(nextPmId) || nextPmId <= 0) {
        return res.redirect(`${basePath}/admin/projects/${project.id}?error=Invalid+Project+Manager+selection.`);
      }
      if (nextPmId !== prev.projectManagerId) {
        const incomingPm = await User.findOne({
          where: { id: nextPmId, status: 'active' },
          include: [
            { model: Role, as: 'roles', where: { slug: 'project_manager' }, required: true, through: { attributes: [] } },
            { model: Employee, as: 'employeeProfile', required: false },
          ],
        });
        if (!incomingPm) {
          return res.redirect(`${basePath}/admin/projects/${project.id}?error=Selected+Project+Manager+must+be+an+active+user+with+the+Project+Manager+role.`);
        }
        if (incomingPm.employeeProfile && (incomingPm.employeeProfile.approvalStatus !== 'approved' || incomingPm.employeeProfile.employmentStatus !== 'active')) {
          return res.redirect(`${basePath}/admin/projects/${project.id}?error=Selected+Project+Manager+must+have+an+approved,+active+Employee+profile.`);
        }
      }
      updates.projectManagerId = nextPmId;
    }
    if (['Low', 'Medium', 'High', 'Critical'].includes(req.body.priority)) updates.priority = req.body.priority;
    if (req.body.targetDate) updates.targetDate = req.body.targetDate;
    if (req.body.recoveryPlan !== undefined) updates.recoveryPlan = String(req.body.recoveryPlan || '').trim() || null;
    if (req.body.delayReason !== undefined) updates.delayReason = String(req.body.delayReason || '').trim().slice(0, 255) || null;

    if (actionType === 'pause') updates.status = 'On Hold';
    else if (actionType === 'resume') updates.status = 'In Progress';
    else if (actionType === 'complete') updates.status = 'Completed';
    else if (actionType === 'close') updates.status = 'Closed';
    else if (actionType === 'request_explanation') updates.explanationRequestedAt = new Date();
    else if (['Planning', 'In Progress', 'Under Review', 'On Hold', 'Completed', 'Closed'].includes(req.body.status)) {
      updates.status = req.body.status;
    }

    const isPmHandover = Boolean(updates.projectManagerId && updates.projectManagerId !== prev.projectManagerId);
    await sequelize.transaction(async (transaction) => {
      await project.update(updates, { transaction });
      if (isPmHandover) {
        if (prev.projectManagerId) {
          // Remove outgoing PM active membership so access is revoked immediately;
          // full handover history is preserved in PROJECT_PM_HANDOVER AuditLog.
          await ProjectMember.destroy({
            where: { projectId: project.id, userId: prev.projectManagerId, roleInProject: 'Project Manager' },
            transaction,
          });
        }
        const [inPmMembership] = await ProjectMember.findOrCreate({
          where: { projectId: project.id, userId: updates.projectManagerId },
          defaults: { projectId: project.id, userId: updates.projectManagerId, roleInProject: 'Project Manager' },
          transaction,
        });
        if (inPmMembership && inPmMembership.roleInProject !== 'Project Manager') {
          await inPmMembership.update({ roleInProject: 'Project Manager' }, { transaction });
        }
        await recordAuditEvent({
          req,
          actorUserId: req.wsUser.id,
          action: 'PROJECT_PM_HANDOVER',
          module: 'projects',
          targetType: 'project',
          targetId: project.id,
          previousValue: { projectManagerId: prev.projectManagerId },
          newValue: { projectManagerId: updates.projectManagerId, projectCode: project.projectCode },
          reason: String(req.body.reason || 'Super Admin project PM handover').trim().slice(0, 255),
          transaction,
        });
      }
    });
    if (actionType === 'resume') {
      const resumed = await recalculateProjectTracking(project.id, {
        req,
        actorUserId: req.wsUser.id,
        forceResume: true,
        reason: 'Project resumed by Super Admin',
      });
      if (resumed) {
        updates.status = resumed.nextStatus;
        updates.progressPercent = resumed.nextProgress;
        await project.reload();
      }
    }

    if (req.body.addMemberUserId) {
      await ProjectMember.findOrCreate({
        where: { projectId: project.id, userId: Number(req.body.addMemberUserId) },
        defaults: { roleInProject: String(req.body.memberRole || 'Member').slice(0, 60) },
      });
    }
    if (req.body.removeMemberUserId) {
      await ProjectMember.destroy({ where: { projectId: project.id, userId: Number(req.body.removeMemberUserId) } });
    }

    const auditEntry = await recordAuditEvent({
      req,
      action: `PROJECT_CONTROL_${actionType.toUpperCase()}`,
      module: 'projects',
      targetType: 'project',
      targetId: project.id,
      previousValue: prev,
      newValue: updates,
      reason: String(req.body.reason || '').trim().slice(0, 255) || null,
    });

    const projectUrl = `${getWorkspaceBaseUrl()}/projects/${project.id}`;
    const pmListUrl = `${getWorkspaceBaseUrl()}/projects`;
    if (updates.projectManagerId && updates.projectManagerId !== prev.projectManagerId) {
      const clientRow = project.clientId ? await Client.findByPk(project.clientId, { attributes: ['companyName'] }) : null;
      const clientDisplay = clientRow ? clientRow.companyName : 'Internal';
      const pmIds = [updates.projectManagerId, ...(prev.projectManagerId ? [prev.projectManagerId] : [])];
      const pmUsers = await User.findAll({ where: { id: pmIds }, attributes: ['id', 'fullName', 'email'] });
      for (const u of pmUsers) {
        const isIncoming = u.id === updates.projectManagerId;
        const replaceKey = isIncoming
          ? `prj_pm_replace_in_${project.id}_${prev.projectManagerId || 0}_${u.id}`
          : `prj_pm_replace_out_${project.id}_${u.id}_${updates.projectManagerId}`;

        await Notification.findOrCreate({
          where: { userId: u.id, dedupeKey: replaceKey },
          defaults: {
            userId: u.id,
            senderUserId: req.wsUser.id,
            notificationType: 'system',
            priority: 'Normal',
            deliveryStatus: 'InApp',
            dedupeKey: replaceKey,
            title: isIncoming ? `Project Assigned: ${project.projectCode} — ${project.name}` : `Project Handover: ${project.projectCode}`,
            message: isIncoming
              ? `You were appointed Project Manager for ${project.name} (${project.projectCode}) by ${req.wsUser.fullName}.`
              : `Project Manager responsibility for ${project.name} (${project.projectCode}) has been transferred.`,
            linkPath: isIncoming ? `/projects/${project.id}` : '/projects',
            isRead: false,
            createdAt: new Date(),
          },
        }).catch(() => {});

        if (!u.email) continue;
        await enqueueEmail({
          recipientEmail: u.email,
          recipientUserId: u.id,
          templateKey: isIncoming ? 'project_assigned' : 'project_update',
          vars: {
            recipientName: u.fullName,
            projectCode: project.projectCode,
            projectName: project.name,
            roleNote: `Project Manager (Assigned by ${req.wsUser.fullName})`,
            clientName: clientDisplay,
            scope: project.objective || 'See project workspace',
            priority: updates.priority || project.priority,
            startDate: project.startDate || '—',
            status: updates.status || project.status,
            targetDate: updates.targetDate || project.targetDate || 'TBD',
            updateNote: isIncoming ? 'You have been assigned as the new Project Manager.' : 'Project Manager ownership has been handed over.',
            projectUrl: isIncoming ? projectUrl : pmListUrl,
          },
          relatedType: 'project',
          relatedId: project.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: replaceKey,
        }).catch(() => {});
      }
    } else if (project.projectManagerId) {
      const changedParts = [];
      const dedupeParts = [];
      if (updates.targetDate !== undefined && String(updates.targetDate || '') !== String(prev.targetDate || '')) {
        changedParts.push(`Target Date: ${updates.targetDate || 'TBD'}`);
        dedupeParts.push(`td:${updates.targetDate || 'none'}`);
      }
      if (updates.status !== undefined && updates.status !== prev.status) {
        const stateLabel = actionType === 'pause'
          ? `Hold (${updates.status})`
          : (actionType === 'resume' ? `Resumed (${updates.status})` : updates.status);
        changedParts.push(`Status: ${stateLabel}`);
        dedupeParts.push(`st:${updates.status}`);
      }
      if (changedParts.length) {
        const assignedPmId = Number(project.projectManagerId);
        const dedupeKey = auditEntry && auditEntry.id
          ? `prj_sa_upd_evt_${auditEntry.id}`
          : `prj_sa_upd_${project.id}_${assignedPmId}_${Date.now()}`;
        const changedAtIst = formatIstTimestamp(new Date());
        await Notification.findOrCreate({
          where: { userId: assignedPmId, dedupeKey },
          defaults: {
            userId: assignedPmId,
            senderUserId: req.wsUser.id,
            notificationType: 'system',
            priority: 'Normal',
            deliveryStatus: 'InApp',
            dedupeKey,
            title: `Project Updated: ${project.projectCode} — ${project.name}`,
            message: `${project.name} (${project.projectCode}) updated by ${req.wsUser.fullName}: ${changedParts.join(', ')} at ${changedAtIst}.`,
            linkPath: `/projects/${project.id}`,
            isRead: false,
            createdAt: new Date(),
          },
        }).catch(() => {});
      }
    }

    if (req.body.addMemberUserId) {
      const addedU = await User.findByPk(Number(req.body.addMemberUserId), { attributes: ['id', 'fullName', 'email'] });
      if (addedU?.email) {
        await enqueueEmail({
          recipientEmail: addedU.email,
          recipientUserId: addedU.id,
          templateKey: 'project_assigned',
          vars: {
            recipientName: addedU.fullName,
            projectCode: project.projectCode,
            projectName: project.name,
            roleNote: String(req.body.memberRole || 'Member'),
            clientName: 'See workspace',
            scope: project.objective || 'See project workspace',
            priority: project.priority,
            startDate: project.startDate || '—',
            targetDate: project.targetDate || 'TBD',
            projectUrl,
          },
          relatedType: 'project',
          relatedId: project.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }
    if (req.body.removeMemberUserId) {
      const remU = await User.findByPk(Number(req.body.removeMemberUserId), { attributes: ['id', 'fullName', 'email'] });
      if (remU?.email) {
        await enqueueEmail({
          recipientEmail: remU.email,
          recipientUserId: remU.id,
          templateKey: 'project_update',
          vars: {
            projectCode: project.projectCode,
            status: project.status,
            targetDate: project.targetDate || 'TBD',
            updateNote: `You have been removed from project ${project.name}.`,
            projectUrl,
          },
          relatedType: 'project',
          relatedId: project.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/admin/projects/${project.id}?notice=Project+updated+and+audited.`);
  } catch (error) {
    next(error);
  }
};

exports.uploadOfficialDoc = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const file = req.uploadedOfficialDoc;
  if (!file) return res.redirect(`${basePath}/admin/projects/${req.params.id}?error=Please+upload+a+PDF,+DOC,+or+DOCX+file.`);

  try {
    const project = await Project.findByPk(req.params.id);
    if (!project) return res.redirect(`${basePath}/admin/projects?error=Project+not+found.`);

    const title = String(req.body.title || file.fileName).trim().slice(0, 180);
    const ext = path.extname(file.fileName).toLowerCase();
    const fileType = ext === '.pdf' ? 'PDF' : (ext === '.doc' ? 'DOC' : 'DOCX');
    const prevCount = await ProjectOfficialDocument.count({ where: { projectId: project.id, title } });

    const doc = await ProjectOfficialDocument.create({
      projectId: project.id,
      title,
      fileType,
      description: String(req.body.description || '').trim().slice(0, 500) || null,
      fileName: file.fileName,
      storageKey: file.storageKey,
      mimeType: file.mimeType,
      fileSize: file.fileSize,
      versionNumber: prevCount + 1,
      visibility: req.body.visibility === 'AdminAndPM' ? 'AdminAndPM' : 'ProjectTeam',
      uploadedBy: req.wsUser.id,
    });

    await recordAuditEvent({ req, action: 'OFFICIAL_PROJECT_DOC_UPLOADED', module: 'documents', targetType: 'project_official_document', targetId: doc.id, details: { projectId: project.id, version: doc.versionNumber } });
    res.redirect(`${basePath}/admin/projects/${project.id}?notice=Official+project+document+uploaded+(v${doc.versionNumber}).`);
  } catch (error) {
    next(error);
  }
};

exports.downloadOfficialDoc = async (req, res, next) => {
  try {
    const doc = await ProjectOfficialDocument.findByPk(req.params.docId);
    if (!doc) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Official document not found.' });

    const isSA = hasAnyRole(req, 'super_admin');
    const proj = await Project.findByPk(doc.projectId);
    const isPM = proj && proj.projectManagerId === req.wsUser.id;
    const isMember = doc.visibility === 'ProjectTeam' && await ProjectMember.findOne({ where: { projectId: doc.projectId, userId: req.wsUser.id } });
    if (!isSA && !isPM && !isMember) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to download this official project document.' });
    }

    const resolved = path.resolve(OFFICIAL_DOC_DIR, doc.storageKey);
    if (!resolved.startsWith(path.resolve(OFFICIAL_DOC_DIR)) || !fs.existsSync(resolved)) {
      return res.status(404).render('error', { title: 'File Missing', statusCode: 404, message: 'Official document file unavailable.' });
    }
    res.set('X-Content-Type-Options', 'nosniff');
    res.download(resolved, doc.fileName);
  } catch (error) {
    next(error);
  }
};

// ==================== HR PERFORMANCE & ACCOUNTABILITY ====================
exports.hrAccountabilityPage = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const hrUsers = await User.findAll({
      include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
      attributes: ['id', 'fullName', 'username', 'email', 'status'],
    });

    const rows = [];
    for (const u of hrUsers) {
      const [assignedTasks, completedTasks, overdueTasks, candidatesCreated, selectedCandidates, leavesHandled, auditsCount] = await Promise.all([
        Task.count({ where: { assigneeUserId: u.id } }),
        Task.count({ where: { assigneeUserId: u.id, status: ['Approved', 'Completed'] } }),
        Task.count({ where: { assigneeUserId: u.id, dueDate: { [Op.lt]: today }, status: { [Op.notIn]: ['Approved', 'Completed'] } } }),
        Candidate.count({ where: { createdBy: u.id } }),
        Candidate.count({ where: { createdBy: u.id, status: ['Selected', 'Joining Confirmed'] } }),
        LeaveRequest.count({ where: { reviewedBy: u.id } }),
        AuditLog.count({ where: { actorUserId: u.id } }),
      ]);
      rows.push({
        user: u,
        assignedTasks,
        completedTasks,
        pendingTasks: Math.max(0, assignedTasks - completedTasks),
        overdueTasks,
        candidatesCreated,
        selectedCandidates,
        leavesHandled,
        auditsCount,
      });
    }

    const [pendingInternApprovals, pendingEmployeeApprovals] = await Promise.all([
      Intern.count({ where: { approvalStatus: 'pending_approval' } }),
      Employee.count({ where: { approvalStatus: 'pending_approval' } }),
    ]);

    res.render('admin/hr-accountability', {
      title: 'HR Performance & Accountability',
      rows,
      pendingInternApprovals,
      pendingEmployeeApprovals,
    });
  } catch (error) {
    next(error);
  }
};

// ==================== CENTRAL SMTP & EMAIL AUTOMATION CENTER ====================
exports.smtpCenterPage = async (req, res, next) => {
  try {
    await seedDefaultTemplates();
    const [cfg, templates, queueItems, logs] = await Promise.all([
      getEffectiveSmtpConfig(),
      EmailTemplate.findAll({ order: [['category', 'ASC'], ['templateKey', 'ASC']] }),
      EmailQueue.findAll({ order: [['id', 'DESC']], limit: 40 }),
      EmailDeliveryLog.findAll({ order: [['id', 'DESC']], limit: 40 }),
    ]);

    res.render('admin/smtp', {
      title: 'SMTP & Central Email Automation',
      cfg: { ...cfg, pass: cfg.pass ? '•••••••• (Configured in Environment)' : 'Not Set in Environment' },
      templates,
      queueItems,
      logs,
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.saveSmtpConfig = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    let row = await SmtpConfig.findOne({ order: [['id', 'ASC']] });
    const prev = row ? { host: row.host, port: row.port, encryption: row.encryption, isEnabled: row.isEnabled } : null;
    const payload = {
      providerName: String(req.body.providerName || 'Custom SMTP').trim().slice(0, 80),
      host: String(req.body.host || '').trim().slice(0, 180) || null,
      port: Math.max(1, Math.min(65535, Number(req.body.port) || 587)),
      encryption: ['TLS', 'SSL', 'None'].includes(req.body.encryption) ? req.body.encryption : 'TLS',
      senderEmail: String(req.body.senderEmail || '').trim().slice(0, 254) || null,
      senderName: String(req.body.senderName || 'JD WorkSpace').trim().slice(0, 120),
      username: String(req.body.username || '').trim().slice(0, 180) || null,
      isEnabled: req.body.isEnabled === '1',
      updatedBy: req.wsUser.id,
    };
    if (row) await row.update(payload);
    else row = await SmtpConfig.create(payload);

    await recordAuditEvent({ req, action: 'SMTP_CONFIG_UPDATED', module: 'smtp', targetType: 'smtp_config', targetId: row.id, previousValue: prev, newValue: payload });
    res.redirect(`${basePath}/admin/smtp?notice=SMTP+configuration+saved+(password+remains+protected+in+environment).`);
  } catch (error) {
    next(error);
  }
};

exports.testSmtpAction = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const result = await testSmtpConnection();
    const row = await SmtpConfig.findOne({ order: [['id', 'ASC']] });
    if (row) {
      await row.update({ lastTestStatus: result.status, lastTestMessage: String(result.message || '').slice(0, 255), lastTestedAt: new Date() });
    }
    await recordAuditEvent({ req, action: 'SMTP_CONNECTION_TESTED', module: 'smtp', details: result });
    if (result.ok) return res.redirect(`${basePath}/admin/smtp?notice=${encodeURIComponent(result.message)}`);
    return res.redirect(`${basePath}/admin/smtp?error=${encodeURIComponent(result.message)}`);
  } catch (error) {
    next(error);
  }
};

exports.sendSmtpTestEmailAction = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const to = String(req.body.to || '').trim();
  if (!to || !to.includes('@')) return res.redirect(`${basePath}/admin/smtp?error=Valid+recipient+email+is+required.`);
  try {
    const result = await sendTestEmail({ to, actorUserId: req.wsUser.id });
    if (result.sent) return res.redirect(`${basePath}/admin/smtp?notice=${encodeURIComponent(`Test email accepted by SMTP for ${to}.`)}`);
    return res.redirect(`${basePath}/admin/smtp?error=${encodeURIComponent(`Test email ${result.status}: ${result.reason}`)}`);
  } catch (error) {
    next(error);
  }
};

exports.toggleEmailTemplate = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const tpl = await EmailTemplate.findByPk(req.params.id);
    if (!tpl) return res.redirect(`${basePath}/admin/smtp?error=Template+not+found.`);
    await tpl.update({ isEnabled: !tpl.isEnabled, updatedBy: req.wsUser.id });
    await recordAuditEvent({ req, action: 'EMAIL_TEMPLATE_TOGGLED', module: 'smtp', targetType: 'email_template', targetId: tpl.id, details: { isEnabled: tpl.isEnabled } });
    res.redirect(`${basePath}/admin/smtp?notice=Template+${tpl.templateKey}+${tpl.isEnabled ? 'enabled' : 'disabled'}.`);
  } catch (error) {
    next(error);
  }
};

exports.processEmailQueueNow = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const results = await processEmailQueue({ limit: 25 });
    res.redirect(`${basePath}/admin/smtp?notice=${encodeURIComponent(`Processed ${results.length} queued email(s).`)}`);
  } catch (error) {
    next(error);
  }
};

// ==================== COMPANY SETTINGS & DESIGNATIONS ====================
exports.settingsSecurityPage = async (req, res, next) => {
  try {
    const [departments, designations, roles] = await Promise.all([
      Department.findAll({ order: [['name', 'ASC']] }),
      Designation.findAll({ include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }], order: [['name', 'ASC']] }),
      Role.findAll({ order: [['hierarchyLevel', 'DESC']] }),
    ]);
    res.render('admin/settings', {
      title: 'Company Settings & Security',
      departments,
      designations,
      roles,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createDesignation = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 120);
  if (!name) return res.redirect(`${basePath}/admin/settings?error=Designation+name+is+required.`);
  try {
    const des = await createCanonicalDesignation({
      name,
      departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
      description: req.body.description,
      actorUserId: req.wsUser.id,
    });
    await recordAuditEvent({ req, action: 'DESIGNATION_CREATED', module: 'settings', targetType: 'designation', targetId: des.id, newValue: { name: des.name } });
    res.redirect(`${basePath}/admin/settings?notice=Designation+created.`);
  } catch (error) {
    if (error.status === 409 || error.status === 400 || error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${basePath}/admin/settings?error=${encodeURIComponent(error.message || 'Designation already exists.')}`);
    }
    next(error);
  }
};

exports.toggleDesignation = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const des = await Designation.findByPk(req.params.id);
    if (!des) return res.redirect(`${basePath}/admin/settings?error=Designation+not+found.`);
    await des.update({ isActive: !des.isActive });
    await recordAuditEvent({ req, action: 'DESIGNATION_TOGGLED', module: 'settings', targetType: 'designation', targetId: des.id, newValue: { isActive: des.isActive } });
    res.redirect(`${basePath}/admin/settings?notice=Designation+status+updated.`);
  } catch (error) {
    next(error);
  }
};

// ==================== REPORTS & ANALYTICS (PDF + XLSX) ====================
const REPORT_TYPES = [
  { key: 'company_performance', label: 'Company Performance Report' },
  { key: 'employee_performance', label: 'Employee Performance Report' },
  { key: 'intern_performance', label: 'Intern Performance Report' },
  { key: 'hr_performance', label: 'HR Performance Report' },
  { key: 'project_progress', label: 'Project Progress Report' },
  { key: 'attendance', label: 'Attendance Report' },
  { key: 'leave', label: 'Leave Report' },
  { key: 'meetings_decisions', label: 'Meetings & Decisions Report' },
  { key: 'security_activity', label: 'Security & Activity Report' },
];

exports.reportsCenterPage = async (req, res, next) => {
  try {
    const [departments, projects, users] = await Promise.all([
      Department.findAll({ order: [['name', 'ASC']] }),
      Project.findAll({ order: [['name', 'ASC']], limit: 80 }),
      User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 150 }),
    ]);
    res.render('admin/reports', {
      title: 'Reports & Analytics (PDF & Excel)',
      reportTypes: REPORT_TYPES,
      departments,
      projects,
      users,
    });
  } catch (error) {
    next(error);
  }
};

exports.exportReport = async (req, res, next) => {
  const type = String(req.query.type || 'company_performance');
  const format = req.query.format === 'pdf' ? 'pdf' : 'xlsx';
  const startDate = String(req.query.startDate || '').trim();
  const endDate = String(req.query.endDate || '').trim();
  const userIdFilter = req.query.userId ? Number(req.query.userId) : null;
  const projectIdFilter = req.query.projectId ? Number(req.query.projectId) : null;
  const departmentIdFilter = req.query.departmentId ? Number(req.query.departmentId) : null;
  const statusFilter = String(req.query.status || '').trim();

  const isSA = hasAnyRole(req, 'super_admin');
  const isHR = hasAnyRole(req, 'hr');
  const isPM = hasAnyRole(req, 'project_manager');

  // Server-side report access check
  if (!isSA) {
    if (['security_activity', 'company_performance', 'hr_performance'].includes(type)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only Super Admin can export this company governance report.' });
    }
    if (!isHR && !isPM && userIdFilter && userIdFilter !== req.wsUser.id) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You can only export your own performance report.' });
    }
    if (!isHR && !isPM && !['employee_performance', 'intern_performance', 'attendance', 'leave'].includes(type)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to export this report.' });
    }
  }

  try {
    let headers = ['Metric', 'Value'];
    let rows = [];
    const title = REPORT_TYPES.find((r) => r.key === type)?.label || 'JD WorkSpace Report';

    let deptUserIds = null;
    if (departmentIdFilter) {
      const [empRows, intRows] = await Promise.all([
        Employee.findAll({ where: { departmentId: departmentIdFilter }, attributes: ['userId'] }),
        Intern.findAll({ where: { departmentId: departmentIdFilter }, attributes: ['userId'] }),
      ]);
      deptUserIds = Array.from(new Set([...empRows.map((e) => e.userId), ...intRows.map((i) => i.userId)]));
    }

    if (type === 'project_progress') {
      headers = ['Project Code', 'Name', 'Status', 'Priority', 'Progress', 'Target Date'];
      const where = projectIdFilter ? { id: projectIdFilter } : (isPM && !isSA ? { projectManagerId: req.wsUser.id } : {});
      if (statusFilter) where.status = statusFilter;
      if (deptUserIds) where.projectManagerId = { [Op.in]: deptUserIds.length ? deptUserIds : [0] };
      const [list, msList, tList] = await Promise.all([
        Project.findAll({ where, order: [['id', 'DESC']], limit: 200 }),
        ProjectMilestone.findAll({ attributes: ['id', 'projectId', 'status'] }),
        Task.findAll({ attributes: ['id', 'projectId', 'status'] }),
      ]);
      rows = list.map((p) => {
        const prog = computeProjectProgress(msList.filter((m) => m.projectId === p.id), tList.filter((t) => t.projectId === p.id));
        return [p.projectCode, p.name, p.status, p.priority || 'Medium', prog.label, p.targetDate || '—'];
      });
    } else if (type === 'attendance') {
      headers = ['Date', 'User', 'Mode', 'Status', 'Hours'];
      const where = { isVoided: false };
      if (!isSA && !isHR) where.userId = req.wsUser.id;
      else if (userIdFilter) where.userId = userIdFilter;
      else if (deptUserIds) where.userId = { [Op.in]: deptUserIds.length ? deptUserIds : [0] };
      if (statusFilter) where.status = statusFilter;
      if (startDate && endDate) where.attendanceDate = { [Op.between]: [startDate, endDate] };
      const list = await AttendanceLog.findAll({ where, include: [{ model: User, as: 'user', attributes: ['fullName'] }], order: [['attendanceDate', 'DESC']], limit: 300 });
      rows = list.map((a) => [a.attendanceDate, a.user?.fullName || a.userId, a.mode, a.status, a.netWorkingHours ?? a.workingHours ?? '—']);
    } else if (type === 'leave') {
      headers = ['User', 'Type', 'Start', 'End', 'Days', 'Status'];
      const where = {};
      if (!isSA && !isHR) where.userId = req.wsUser.id;
      else if (userIdFilter) where.userId = userIdFilter;
      else if (deptUserIds) where.userId = { [Op.in]: deptUserIds.length ? deptUserIds : [0] };
      if (statusFilter) where.status = statusFilter;
      if (startDate && endDate) where.startDate = { [Op.between]: [startDate, endDate] };
      const list = await LeaveRequest.findAll({ where, include: [{ model: User, as: 'user', attributes: ['fullName'] }], order: [['createdAt', 'DESC']], limit: 200 });
      rows = list.map((l) => [l.user?.fullName || l.userId, l.leaveType, l.startDate, l.endDate, l.totalDays, l.status]);
    } else if (type === 'employee_performance') {
      headers = ['Employee ID', 'Name', 'Department', 'Designation', 'Tasks Assigned', 'Tasks Completed', 'Avg Eval Score'];
      const empWhere = {};
      if (departmentIdFilter) empWhere.departmentId = departmentIdFilter;
      if (userIdFilter) empWhere.userId = userIdFilter;
      else if (!isSA && !isHR && !isPM) empWhere.userId = req.wsUser.id;
      if (statusFilter) empWhere.employmentStatus = statusFilter.toLowerCase();
      const [emps, allTasks, evals] = await Promise.all([
        Employee.findAll({ where: empWhere, include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }], limit: 200 }),
        Task.findAll({ attributes: ['assigneeUserId', 'status'] }),
        Evaluation.findAll({ attributes: ['evaluateeUserId', 'weightedTotal'] }),
      ]);
      rows = emps.map((e) => {
        const myT = allTasks.filter((t) => t.assigneeUserId === e.userId);
        const done = myT.filter((t) => ['Approved', 'Completed'].includes(t.status)).length;
        const myE = evals.filter((ev) => ev.evaluateeUserId === e.userId && ev.weightedTotal !== null);
        const avg = myE.length ? (myE.reduce((s, x) => s + Number(x.weightedTotal), 0) / myE.length).toFixed(1) : '—';
        return [e.employeeCode, e.user?.fullName || '—', e.departmentName || '—', e.designation || '—', myT.length, done, avg];
      });
    } else if (type === 'intern_performance') {
      headers = ['Intern ID', 'Name', 'Status', 'Tasks Assigned', 'Tasks Completed', 'Avg Eval Score'];
      const intWhere = {};
      if (departmentIdFilter) intWhere.departmentId = departmentIdFilter;
      if (userIdFilter) intWhere.userId = userIdFilter;
      else if (!isSA && !isHR && !isPM) intWhere.userId = req.wsUser.id;
      const [ints, allTasks, evals] = await Promise.all([
        Intern.findAll({ where: intWhere, include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }], limit: 200 }),
        Task.findAll({ attributes: ['assigneeUserId', 'status'] }),
        Evaluation.findAll({ attributes: ['evaluateeUserId', 'weightedTotal'] }),
      ]);
      rows = ints.map((i) => {
        const myT = allTasks.filter((t) => t.assigneeUserId === i.userId);
        const done = myT.filter((t) => ['Approved', 'Completed'].includes(t.status)).length;
        const myE = evals.filter((ev) => ev.evaluateeUserId === i.userId && ev.weightedTotal !== null);
        const avg = myE.length ? (myE.reduce((s, x) => s + Number(x.weightedTotal), 0) / myE.length).toFixed(1) : '—';
        return [i.internCode, i.user?.fullName || '—', i.completionStatus, myT.length, done, avg];
      });
    } else if (type === 'hr_performance') {
      headers = ['HR Member', 'Candidates Reviewed', 'Interns Onboarded', 'Leaves Decided'];
      const hrUsers = await User.findAll({
        include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName'],
      });
      const [candCount, intCount, leaveLogs] = await Promise.all([
        Candidate.count(),
        Intern.count(),
        LeaveRequest.findAll({ where: { reviewedBy: { [Op.ne]: null } }, attributes: ['reviewedBy'] }),
      ]);
      rows = hrUsers.map((h) => [
        h.fullName,
        candCount,
        intCount,
        leaveLogs.filter((l) => l.reviewedBy === h.id).length,
      ]);
    } else if (type === 'meetings_decisions') {
      headers = ['Code', 'Title', 'Status', 'Meeting'];
      const where = {};
      if (statusFilter) where.status = statusFilter;
      if (projectIdFilter) where.projectId = projectIdFilter;
      if (departmentIdFilter) where.departmentId = departmentIdFilter;
      const list = await MeetingDecision.findAll({ where, include: [{ model: Meeting, as: 'meeting', attributes: ['title'] }], order: [['createdAt', 'DESC']], limit: 200 });
      rows = list.map((d) => [d.decisionCode, d.title, d.status, d.meeting?.title || '—']);
    } else if (type === 'security_activity') {
      headers = ['Timestamp (IST)', 'Actor', 'Action', 'Module', 'Target'];
      const where = {};
      if (userIdFilter) where.actorUserId = userIdFilter;
      if (startDate && endDate) where.createdAt = { [Op.between]: [new Date(`${startDate}T00:00:00Z`), new Date(`${endDate}T23:59:59Z`)] };
      const list = await AuditLog.findAll({ where, order: [['createdAt', 'DESC']], limit: 200 });
      rows = list.map((a) => [formatIstTimestamp(a.createdAt), a.actorName || a.actorUserId || 'System', a.action, a.module || a.targetType || '—', a.targetId || '—']);
    } else {
      headers = ['Company Metric', 'Value'];
      const [empCount, intCount, projCount, taskCount, doneTasks, openLeaves] = await Promise.all([
        Employee.count(departmentIdFilter ? { where: { departmentId: departmentIdFilter } } : undefined),
        Intern.count(departmentIdFilter ? { where: { departmentId: departmentIdFilter } } : undefined),
        Project.count(statusFilter ? { where: { status: statusFilter } } : undefined),
        Task.count(),
        Task.count({ where: { status: ['Approved', 'Completed'] } }),
        LeaveRequest.count({ where: { status: 'Pending' } }),
      ]);
      rows = [
        ['Total Employees', empCount],
        ['Total Interns', intCount],
        ['Total Projects', projCount],
        ['Total Tasks (Completed)', `${taskCount} (${doneTasks})`],
        ['Pending Leave Requests', openLeaves],
      ];
    }

    await recordAuditEvent({ req, action: 'REPORT_EXPORTED', module: 'reports', details: { type, format, rowCount: rows.length } });

    if (format === 'pdf') {
      const buf = generatePdfBuffer({ title, headers, rows });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${type}.pdf"`);
      return res.send(buf);
    }

    const buf = generateXlsxBuffer({ sheetName: type, headers, rows });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${type}.xlsx"`);
    return res.send(buf);
  } catch (error) {
    next(error);
  }
};

// ==================== PEOPLE & ROLES (ADD HR, ASSIGN PM, ROLE MANAGEMENT) ====================
exports.peopleAndRolesPage = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const roleFilter = String(req.query.role || '').trim();
    const statusFilter = ['active', 'inactive', 'pending', 'blocked', 'pending_activation'].includes(req.query.status) ? req.query.status : '';
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const designationFilter = String(req.query.designation || '').trim();
    const sort = ['name_asc', 'status', 'newest'].includes(req.query.sort) ? req.query.sort : 'newest';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = 25;
    const offset = (page - 1) * limit;

    const userWhere = {};
    if (statusFilter === 'pending_activation') {
      userWhere.status = 'active';
      userWhere.mustChangePassword = true;
    } else if (statusFilter) {
      userWhere.status = statusFilter;
    }
    if (q) {
      userWhere[Op.or] = [
        { fullName: { [Op.like]: `%${q}%` } },
        { username: { [Op.like]: `%${q}%` } },
        { email: { [Op.like]: `%${q}%` } },
      ];
    }

    const order = sort === 'name_asc'
      ? [['fullName', 'ASC']]
      : (sort === 'status' ? [['status', 'ASC'], ['fullName', 'ASC']] : [['createdAt', 'DESC']]);

    const roleInclude = roleFilter
      ? [{ model: Role, as: 'roles', where: { slug: roleFilter }, required: true, through: { attributes: [] } }]
      : [{ model: Role, as: 'roles', through: { attributes: [] } }];

    const [allMatchedUsers, roles, departments, designations, allEmployees, projectMemberships, allProjects] = await Promise.all([
      User.findAll({
        where: userWhere,
        include: [
          ...roleInclude,
          { model: Employee, as: 'employeeProfile', include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }, { model: User, as: 'reportingManager', attributes: ['id', 'fullName'] }] },
          { model: Intern, as: 'internProfile', include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }, { model: User, as: 'mentor', attributes: ['id', 'fullName'] }] },
        ],
        order,
      }),
      Role.findAll({ order: [['hierarchyLevel', 'DESC']] }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Designation.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Employee.findAll({
        include: [{
          model: User,
          as: 'user',
          attributes: ['id', 'fullName', 'username', 'email', 'status'],
          include: [{ model: Role, as: 'roles', attributes: ['slug', 'name'], through: { attributes: [] } }],
        }],
        order: [['id', 'DESC']],
        limit: 200,
      }),
      ProjectMember.findAll({ attributes: ['userId', 'projectId'] }),
      Project.findAll({ attributes: ['id', 'projectCode'] }),
    ]);

    const projCodeMap = new Map(allProjects.map((p) => [p.id, p.projectCode]));
    const projByUser = new Map();
    projectMemberships.forEach((pm) => {
      if (!projByUser.has(pm.userId)) projByUser.set(pm.userId, []);
      const code = projCodeMap.get(pm.projectId);
      if (code) projByUser.get(pm.userId).push(code);
    });

    const filteredAll = allMatchedUsers.filter((u) => {
      if (departmentId && u.employeeProfile?.departmentId !== departmentId && u.internProfile?.departmentId !== departmentId) {
        return false;
      }
      if (designationFilter) {
        const des = String(u.employeeProfile?.designation || '').toLowerCase();
        if (!des.includes(designationFilter.toLowerCase())) return false;
      }
      return true;
    });

    const totalCount = filteredAll.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const safePage = Math.min(page, totalPages);
    const pagedUsers = filteredAll.slice((safePage - 1) * limit, safePage * limit);
    const pagedUserIds = pagedUsers.map((u) => u.id);
    const [queueRows, deliveryRows] = pagedUserIds.length
      ? await Promise.all([
          EmailQueue.findAll({
            where: { recipientUserId: { [Op.in]: pagedUserIds } },
            order: [['id', 'DESC']],
          }),
          EmailDeliveryLog.findAll({
            where: { recipientUserId: { [Op.in]: pagedUserIds } },
            order: [['id', 'DESC']],
          }),
        ])
      : [[], []];
    const latestQueueByUser = new Map();
    queueRows.forEach((qRow) => {
      if (!latestQueueByUser.has(qRow.recipientUserId)) latestQueueByUser.set(qRow.recipientUserId, qRow);
    });
    const latestLogByUser = new Map();
    deliveryRows.forEach((dRow) => {
      if (!latestLogByUser.has(dRow.recipientUserId)) latestLogByUser.set(dRow.recipientUserId, dRow);
    });
    const invitationStatusMap = {};
    pagedUsers.forEach((u) => {
      invitationStatusMap[u.id] = resolveInvitationStatus(u, latestQueueByUser.get(u.id) || null, latestLogByUser.get(u.id) || null);
    });

    res.render('users', {
      title: 'People & Roles Directory',
      users: pagedUsers,
      invitationStatusMap,
      totalCount,
      page: safePage,
      totalPages,
      roles,
      departments,
      designations,
      allEmployees,
      projByUser,
      q,
      roleFilter,
      statusFilter,
      departmentId,
      designationFilter,
      sort,
      formatIstTimestamp,
      isSuperAdmin: hasAnyRole(req, 'super_admin'),
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.addHrUser = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const fullName = String(req.body.fullName || '').trim().slice(0, 120);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 180);
  const phone = String(req.body.phone || '').trim().slice(0, 32) || null;
  const requestedUsername = String(req.body.username || '').trim().toLowerCase().slice(0, 60);
  const departmentId = req.body.departmentId ? Number(req.body.departmentId) : null;
  const initialRoleSlug = ['hr', 'employee', 'project_manager', 'team_lead', 'mentor'].includes(req.body.initialRole)
    ? req.body.initialRole
    : 'hr';
  const defaultDesig = initialRoleSlug === 'hr' ? 'HR Executive' : 'Associate';
  const designation = String(req.body.designation || defaultDesig).trim().slice(0, 120);
  const accountStatus = initialRoleSlug === 'hr'
    ? 'active'
    : (['active', 'inactive'].includes(req.body.accountStatus) ? req.body.accountStatus : 'active');
  const rawJoiningDate = String(req.body.joiningDate || '').trim();
  const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
  if (rawJoiningDate && !isIsoDate(rawJoiningDate)) {
    return res.redirect(`${basePath}/admin/users?error=Invalid+joining+date+format.+Use+YYYY-MM-DD.`);
  }
  const joiningDate = rawJoiningDate || null;
  const linkExisting = req.body.linkExisting === '1';

  if (!fullName || !email || !email.includes('@')) {
    return res.redirect(`${basePath}/admin/users?error=Full+name+and+a+valid+email+are+required.`);
  }

  try {
    const [targetRole, empRole, dept] = await Promise.all([
      Role.findOne({ where: { slug: initialRoleSlug } }),
      Role.findOne({ where: { slug: 'employee' } }),
      departmentId ? Department.findByPk(departmentId) : null,
    ]);
    if (!targetRole || !empRole) return res.redirect(`${basePath}/admin/users?error=Required+roles+are+missing.`);

    const existingUser = await User.findOne({
      where: requestedUsername ? { [Op.or]: [{ email }, { username: requestedUsername }] } : { email },
      include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
    });

    if (existingUser) {
      if (!linkExisting) {
        return res.redirect(`${basePath}/admin/users?error=${encodeURIComponent(`User "${existingUser.email}" already exists (ID ${existingUser.id}). Use Manage Existing Roles to add roles without creating a duplicate account.`)}`);
      }
      await sequelize.transaction(async (transaction) => {
        await UserRole.findOrCreate({ where: { userId: existingUser.id, roleId: empRole.id }, defaults: { assignedBy: req.wsUser.id }, transaction });
        await UserRole.findOrCreate({ where: { userId: existingUser.id, roleId: targetRole.id }, defaults: { assignedBy: req.wsUser.id }, transaction });
      });
      await recordAuditEvent({ req, action: 'ROLE_GRANTED_EXISTING', module: 'people', targetType: 'user', targetId: existingUser.id, newValue: { role: initialRoleSlug, email: existingUser.email } });
      return res.redirect(`${basePath}/admin/users?notice=${encodeURIComponent(`Granted ${targetRole.name} role to existing user ${existingUser.fullName}.`)}`);
    }

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const ttlHours = Number(process.env.TEMP_PASSWORD_TTL_HOURS) || 24;
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
    const now = new Date();

    const { user, employee } = await sequelize.transaction(async (transaction) => {
      const username = requestedUsername || await generateUniqueUsername(fullName, transaction);
      const createdUser = await User.create({
        username,
        email,
        fullName,
        phone,
        passwordHash,
        status: accountStatus,
        mustChangePassword: true,
        tempPasswordExpiresAt: expiresAt,
        invitationSentAt: now,
      }, { transaction });

      const roleRows = [{ userId: createdUser.id, roleId: empRole.id, assignedBy: req.wsUser.id }];
      if (targetRole.id !== empRole.id) {
        roleRows.push({ userId: createdUser.id, roleId: targetRole.id, assignedBy: req.wsUser.id });
      }
      await UserRole.bulkCreate(roleRows, { transaction });

      const canonicalDesig = await resolveCanonicalDesignation({
        designationId: req.body.designationId,
        positionTitle: designation,
        fallbackTitle: designation,
        transaction,
      });
      const employeeCode = await generateEmployeeCode(sequelize, transaction);
      const createdEmp = await Employee.create({
        userId: createdUser.id,
        employeeCode,
        departmentId: dept ? dept.id : null,
        departmentName: dept ? dept.name : (initialRoleSlug === 'hr' ? 'Human Resources' : 'General'),
        designationId: canonicalDesig.designationId,
        positionTitle: canonicalDesig.positionTitle || designation,
        designation: canonicalDesig.positionTitle || designation,
        employmentType: 'Full-Time',
        phone,
        joiningDate,
        employmentStatus: 'active',
        approvalStatus: 'approved',
        approvedBy: req.wsUser.id,
        approvedAt: now,
      }, { transaction });

      return { user: createdUser, employee: createdEmp };
    });

    const assignedRoleSlugs = initialRoleSlug === 'employee' ? ['employee'] : ['employee', initialRoleSlug];
    await recordAuditEvent({
      req,
      action: initialRoleSlug === 'hr' ? 'HR_USER_CREATED' : 'PERSON_CREATED',
      module: 'people',
      targetType: 'user',
      targetId: user.id,
      newValue: { username: user.username, email: user.email, employeeCode: employee.employeeCode, roles: assignedRoleSlugs, status: accountStatus, joiningDate },
    });

    const mailRes = await sendEmployeeWelcomeEmail({ user, employee, tempPassword, createdBy: req.wsUser.id, ttlHours, roleLabel: targetRole.name });
    res.redirect(`${basePath}/admin/users?notice=${encodeURIComponent(`${targetRole.name} user ${user.fullName} (${employee.employeeCode}) created (email: ${mailRes.status}).`)}`);
  } catch (error) {
    next(error);
  }
};

exports.assignRoleToUser = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const userId = Number(req.body.userId);
  const roleSlug = String(req.body.roleSlug || '').trim();
  const allowedSlugs = ['employee', 'hr', 'project_manager', 'team_lead', 'mentor', 'intern', 'super_admin'];
  if (!userId || !allowedSlugs.includes(roleSlug)) {
    return res.redirect(`${basePath}/admin/users?error=Valid+user+and+role+are+required.`);
  }

  try {
    const [user, role] = await Promise.all([
      User.findByPk(userId, { include: [{ model: Role, as: 'roles', through: { attributes: [] } }] }),
      Role.findOne({ where: { slug: roleSlug } }),
    ]);
    if (!user || !role) return res.redirect(`${basePath}/admin/users?error=User+or+role+not+found.`);

    const prevRoles = user.roles.map((r) => r.slug);
    await sequelize.transaction(async (transaction) => {
      await UserRole.findOrCreate({ where: { userId: user.id, roleId: role.id }, defaults: { assignedBy: req.wsUser.id }, transaction });
      const empUpdates = {};
      if (req.body.departmentId) {
        const d = await Department.findByPk(Number(req.body.departmentId), { transaction });
        if (d) { empUpdates.departmentId = d.id; empUpdates.departmentName = d.name; }
      }
      if (req.body.designation) empUpdates.designation = String(req.body.designation).trim().slice(0, 120);
      if (Object.keys(empUpdates).length) {
        await Employee.update(empUpdates, { where: { userId: user.id }, transaction });
      }
    });

    await recordAuditEvent({
      req,
      action: 'USER_ROLE_ASSIGNED',
      module: 'people',
      targetType: 'user',
      targetId: user.id,
      previousValue: { roles: prevRoles },
      newValue: { addedRole: roleSlug },
    });

    if (user.email) {
      const emp = await Employee.findOne({ where: { userId: user.id }, attributes: ['employeeCode', 'departmentName'] });
      await enqueueEmail({
        recipientEmail: user.email,
        recipientUserId: user.id,
        templateKey: 'role_assigned',
        vars: {
          fullName: user.fullName,
          employeeCode: emp?.employeeCode || `USR-${user.id}`,
          roleName: role.name,
          effectiveDate: new Date().toISOString().slice(0, 10),
          department: emp?.departmentName || 'General',
          accessImpact: `You now have ${role.name} workspace permissions.`,
        },
        relatedType: 'user',
        relatedId: user.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    res.redirect(`${basePath}/admin/users?notice=${encodeURIComponent(`Assigned role "${role.name}" to ${user.fullName} (joining date & account status preserved).`)}`);
  } catch (error) {
    next(error);
  }
};

exports.removeRoleFromUser = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const userId = Number(req.params.id);
  const roleSlug = String(req.body.roleSlug || '').trim();
  if (userId === req.wsUser.id && roleSlug === 'super_admin') {
    return res.redirect(`${basePath}/admin/users?error=Cannot+remove+your+own+Super+Admin+role.`);
  }
  try {
    const [role, user, emp] = await Promise.all([
      Role.findOne({ where: { slug: roleSlug } }),
      User.findByPk(userId, { attributes: ['id', 'fullName', 'email'] }),
      Employee.findOne({ where: { userId }, attributes: ['employeeCode'] }),
    ]);
    if (!role) return res.redirect(`${basePath}/admin/users?error=Role+not+found.`);
    await UserRole.destroy({ where: { userId, roleId: role.id } });
    await recordAuditEvent({ req, action: 'USER_ROLE_REMOVED', module: 'people', targetType: 'user', targetId: userId, previousValue: { role: roleSlug } });
    if (user?.email) {
      await enqueueEmail({
        recipientEmail: user.email,
        recipientUserId: user.id,
        templateKey: 'role_removed',
        vars: {
          fullName: user.fullName,
          employeeCode: emp?.employeeCode || `USR-${user.id}`,
          roleName: role.name,
          effectiveDate: new Date().toISOString().slice(0, 10),
        },
        relatedType: 'user',
        relatedId: user.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }
    res.redirect(`${basePath}/admin/users?notice=${encodeURIComponent(`Removed role "${role.name}".`)}`);
  } catch (error) {
    next(error);
  }
};

exports.toggleUserStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const userId = Number(req.params.id);
  if (userId === req.wsUser.id) return res.redirect(`${basePath}/admin/users?error=Cannot+deactivate+your+own+account.`);
  try {
    const user = await User.findByPk(userId);
    if (!user) return res.redirect(`${basePath}/admin/users?error=User+not+found.`);
    const prevStatus = user.status;
    const nextStatus = user.status === 'active' ? 'inactive' : 'active';
    await user.update({ status: nextStatus });
    if (nextStatus !== 'active') {
      await sequelize.query('DELETE FROM workspace_sessions WHERE user_id = :id', { replacements: { id: user.id } });
    }
    await recordAuditEvent({ req, action: 'USER_STATUS_CHANGED', module: 'people', targetType: 'user', targetId: user.id, previousValue: { status: prevStatus }, newValue: { status: nextStatus } });
    if (user.email) {
      await enqueueEmail({
        recipientEmail: user.email,
        recipientUserId: user.id,
        templateKey: 'security_alert',
        vars: {
          title: nextStatus === 'active' ? 'Account Activated' : 'Account Deactivated',
          message: `Hello ${user.fullName}, your JD WorkSpace account status changed from ${prevStatus} to ${nextStatus}.`,
        },
        relatedType: 'user',
        relatedId: user.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }
    res.redirect(`${basePath}/admin/users?notice=${encodeURIComponent(`${user.fullName} is now ${nextStatus}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.resendUserInvite = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const user = await User.findByPk(req.params.id, { include: [{ model: Employee, as: 'employeeProfile' }] });
    if (!user) return res.redirect(`${basePath}/admin/users?error=User+not+found.`);
    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const ttlHours = Number(process.env.TEMP_PASSWORD_TTL_HOURS) || 24;
    await user.update({
      passwordHash,
      mustChangePassword: true,
      tempPasswordExpiresAt: new Date(Date.now() + ttlHours * 60 * 60 * 1000),
      invitationSentAt: new Date(),
    });

    const emp = user.employeeProfile || { employeeCode: `USR-${user.id}`, designation: 'Workspace Member', departmentName: 'General', joiningDate: new Date().toISOString().slice(0, 10) };
    const mailRes = await sendEmployeeWelcomeEmail({ user, employee: emp, tempPassword, createdBy: req.wsUser.id, ttlHours });
    await recordAuditEvent({ req, action: 'USER_INVITATION_RESENT', module: 'people', targetType: 'user', targetId: user.id, details: { mailStatus: mailRes.status } });
    res.redirect(`${basePath}/admin/users?notice=${encodeURIComponent(`Invitation resent to ${user.email} (email: ${mailRes.status}).`)}`);
  } catch (error) {
    next(error);
  }
};

exports.updateDesignation = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 120);
  if (!name) return res.redirect(`${basePath}/admin/settings?error=Designation+name+is+required.`);
  try {
    const outcome = await sequelize.transaction((transaction) => updateCanonicalDesignation({
      designationId: req.params.id,
      name,
      departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
      description: req.body.description,
      transaction,
    }));
    if (!outcome) return res.redirect(`${basePath}/admin/settings?error=Designation+not+found.`);
    await recordAuditEvent({
      req,
      action: 'DESIGNATION_UPDATED',
      module: 'settings',
      targetType: 'designation',
      targetId: outcome.designation.id,
      previousValue: outcome.prev,
      newValue: { name: outcome.designation.name, departmentId: outcome.designation.departmentId },
    });
    res.redirect(`${basePath}/admin/settings?notice=Designation+updated.`);
  } catch (error) {
    if (error.status === 409) return res.redirect(`${basePath}/admin/settings?error=${encodeURIComponent(error.message)}`);
    next(error);
  }
};

exports.toggleDepartment = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const dept = await Department.findByPk(req.params.id);
    if (!dept) return res.redirect(`${basePath}/admin/settings?error=Department+not+found.`);
    await dept.update({ isActive: !dept.isActive });
    await recordAuditEvent({ req, action: 'DEPARTMENT_TOGGLED', module: 'settings', targetType: 'department', targetId: dept.id, newValue: { isActive: dept.isActive } });
    res.redirect(`${basePath}/admin/settings?notice=Department+${dept.name}+${dept.isActive ? 'activated' : 'deactivated'}.`);
  } catch (error) {
    next(error);
  }
};
