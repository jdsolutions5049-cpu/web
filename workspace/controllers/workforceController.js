const path = require('path');
const fs = require('fs');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  Task,
  AttendanceLog,
  AttendanceBreak,
  DailyReport,
  TaskTimeLog,
  ProjectDeliverable,
  Notification,
} = require('../models');
const { DELIVERABLE_DIR } = require('../middleware/upload');
const { recordAuditEvent } = require('../services/auditService');
const { getPmAuthorizedProjectAndMemberIds, getUserProjectScope } = require('../services/projectScopeService');
const { recalculateProjectTracking } = require('../services/projectTrackingService');

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

const DELIVERABLE_TYPES = [
  'PDF',
  'PPT',
  'ZIP',
  'Source Archive',
  'Screenshot',
  'Project Report',
  'GitHub Link',
  'Figma Link',
  'Demo Video',
  'Deployment Link',
];

// ==================== TASK TIME LOGS ====================
exports.timeLogsPage = async (req, res, next) => {
  try {
    const canApprove = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const isGlobal = hasAnyRole(req, 'super_admin', 'hr');
    let scopeFilter = {};
    if (!isGlobal) {
      const { projectIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      scopeFilter = { projectId: { [Op.in]: projectIds.length ? projectIds : [-1] } };
    }
    const [myLogs, allLogs, tasks] = await Promise.all([
      TaskTimeLog.findAll({
        where: { userId: req.wsUser.id },
        include: [
          { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title'] },
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
        ],
        order: [['logDate', 'DESC'], ['id', 'DESC']],
        limit: 50,
      }),
      canApprove
        ? TaskTimeLog.findAll({
          where: scopeFilter,
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName'] },
            { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title'] },
            { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
          ],
          order: [['logDate', 'DESC'], ['id', 'DESC']],
          limit: 80,
        })
        : [],
      Task.findAll({
        where: isGlobal ? {} : scopeFilter,
        include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] }],
        order: [['id', 'DESC']],
        limit: 80,
      }),
    ]);

    res.render('work/time-logs', {
      title: 'Task Time Logs',
      myLogs,
      allLogs,
      tasks,
      canApprove,
      today: new Date().toISOString().slice(0, 10),
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createTimeLog = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const taskId = Number(req.body.taskId);
  const logDate = String(req.body.logDate || new Date().toISOString().slice(0, 10)).trim();
  const durationMinutes = Math.max(1, Math.min(1440, Number(req.body.durationMinutes) || 0));
  const workNote = String(req.body.workNote || '').trim().slice(0, 500);

  if (!taskId || !durationMinutes || !workNote) {
    return res.redirect(`${basePath}/work/time-logs?error=Task,+duration,+and+work+note+are+required.`);
  }

  try {
    const task = await Task.findByPk(taskId);
    if (!task) return res.redirect(`${basePath}/work/time-logs?error=Task+not+found.`);

    await TaskTimeLog.create({
      userId: req.wsUser.id,
      taskId: task.id,
      projectId: task.projectId,
      logDate,
      durationMinutes,
      workNote,
      status: 'Logged',
    });

    res.redirect(`${basePath}/work/time-logs?notice=Time+log+recorded.`);
  } catch (error) {
    next(error);
  }
};

exports.updateTimeLog = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const durationMinutes = Math.max(1, Math.min(1440, Number(req.body.durationMinutes) || 0));
  const workNote = String(req.body.workNote || '').trim().slice(0, 500);
  if (!durationMinutes || !workNote) {
    return res.redirect(`${basePath}/work/time-logs?error=Duration+and+work+note+are+required.`);
  }

  try {
    const log = await TaskTimeLog.findByPk(req.params.id);
    if (!log) return res.redirect(`${basePath}/work/time-logs?error=Time+log+not+found.`);
    if (log.userId !== req.wsUser.id && !hasAnyRole(req, 'super_admin', 'hr')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Cannot edit another user time log.' });
    }
    if (log.status === 'Approved') {
      return res.status(409).render('error', {
        title: 'Locked Record',
        statusCode: 409,
        message: 'Approved time logs cannot be silently modified. Request an authorized correction.',
      });
    }

    await log.update({ durationMinutes, workNote });
    res.redirect(`${basePath}/work/time-logs?notice=Time+log+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.decideTimeLog = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const status = ['Approved', 'Revision Required', 'Corrected'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.redirect(`${basePath}/work/time-logs?error=Invalid+status.`);

  try {
    const log = await TaskTimeLog.findByPk(req.params.id);
    if (!log) return res.redirect(`${basePath}/work/time-logs?error=Time+log+not+found.`);
    const correctionNote = String(req.body.correctionNote || '').trim().slice(0, 255) || null;
    if (status === 'Corrected' && !correctionNote) {
      return res.redirect(`${basePath}/work/time-logs?error=Correction+note+is+required.`);
    }

    await log.update({
      status,
      approvedBy: req.wsUser.id,
      approvedAt: new Date(),
      correctionNote: correctionNote || log.correctionNote,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: `TIME_LOG_${status.toUpperCase().replace(/\s+/g, '_')}`,
      targetType: 'task_time_log',
      targetId: log.id,
      details: { correctionNote },
    });

    res.redirect(`${basePath}/work/time-logs?notice=Time+log+marked+${encodeURIComponent(status)}.`);
  } catch (error) {
    next(error);
  }
};

// ==================== TEAM AVAILABILITY BOARD ====================
exports.teamAvailabilityBoard = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const isGlobal = hasAnyRole(req, 'super_admin', 'hr');
    let userWhere = { status: 'active' };
    if (!isGlobal) {
      const { memberIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      userWhere = { status: 'active', id: { [Op.in]: memberIds.length ? memberIds : [req.wsUser.id] } };
    }
    const [users, attendances, openBreaks, reports] = await Promise.all([
      User.findAll({ where: userWhere, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 100 }),
      AttendanceLog.findAll({ where: { attendanceDate: today, isVoided: false } }),
      AttendanceBreak.findAll({ where: { breakEndAt: null } }),
      DailyReport.findAll({ where: { reportDate: today } }),
    ]);

    const attMap = new Map(attendances.map((a) => [a.userId, a]));
    const breakSet = new Set(openBreaks.map((b) => b.userId));
    const repMap = new Map(reports.map((r) => [r.userId, r]));

    const board = users.map((u) => {
      const att = attMap.get(u.id) || null;
      const rep = repMap.get(u.id) || null;
      const onBreak = breakSet.has(u.id);
      return {
        user: u,
        workMode: rep?.workMode || att?.mode || '—',
        attendanceStatus: att ? att.status : 'Not Checked In',
        availability: onBreak ? 'On Break' : (rep?.availabilityStatus || (att?.checkInAt && !att?.checkOutAt ? 'Available' : 'Offline')),
        morningPlan: rep?.morningPlan || rep?.workingToday || '—',
        blockers: rep?.blockers || null,
      };
    });

    res.render('work/availability', {
      title: 'Team Availability Board',
      today,
      board,
    });
  } catch (error) {
    next(error);
  }
};

// ==================== PROJECT DELIVERABLES (STREAMING 25 MB) ====================
const resolveDeliverableScope = async (req) => {
  const userId = Number(req.wsUser.id);
  const isSuperAdmin = hasAnyRole(req, 'super_admin');
  if (isSuperAdmin) {
    return { isSuperAdmin: true, denied: false, canReview: true, deliverableWhere: {}, projectWhere: {}, taskWhere: {} };
  }

  const isPureHr = hasAnyRole(req, 'hr') && !hasAnyRole(req, 'project_manager', 'team_lead', 'employee', 'intern');
  if (isPureHr) {
    return { isSuperAdmin: false, denied: true, canReview: false };
  }

  const [pmProjects, pmMemberships, teamMemberships, ledTeams, assignedTasks] = await Promise.all([
    Project.findAll({ where: { projectManagerId: userId }, attributes: ['id'] }),
    ProjectMember.findAll({ where: { userId }, attributes: ['projectId'] }),
    TeamMember.findAll({
      where: { userId },
      include: [{ model: Team, as: 'team', where: { status: 'active' }, attributes: ['id', 'projectId'], required: true }],
    }),
    Team.findAll({ where: { teamLeadId: userId, status: 'active' }, attributes: ['id', 'projectId'] }),
    Task.findAll({ where: { [Op.or]: [{ assigneeUserId: userId }, { reviewerUserId: userId }] }, attributes: ['id', 'projectId'] }),
  ]);

  const pmProjectIdSet = new Set(pmProjects.map((p) => Number(p.id)));
  const pmMemberProjIdSet = new Set(pmMemberships.map((m) => Number(m.projectId)));
  const ledTeamIdSet = new Set(ledTeams.map((t) => Number(t.id)));
  const memberTeamIdSet = new Set(teamMemberships.map((m) => Number(m.teamId)));
  const authorizedTeamIdSet = new Set([...ledTeamIdSet, ...memberTeamIdSet]);
  const assignedTaskIdSet = new Set(assignedTasks.map((t) => Number(t.id)));

  // Map projectId -> Set of teamIds where user has an active Team Lead or TeamMember role
  const projectTeamMap = new Map();
  for (const t of ledTeams) {
    if (!t.projectId) continue;
    const pid = Number(t.projectId);
    if (!projectTeamMap.has(pid)) projectTeamMap.set(pid, new Set());
    projectTeamMap.get(pid).add(Number(t.id));
  }
  for (const m of teamMemberships) {
    const pid = m.team && m.team.projectId ? Number(m.team.projectId) : null;
    if (!pid) continue;
    if (!projectTeamMap.has(pid)) projectTeamMap.set(pid, new Set());
    projectTeamMap.get(pid).add(Number(m.teamId));
  }

  const userTeamIds = Array.from(memberTeamIdSet);
  let legacyTeamProjIds = [];
  if (userTeamIds.length) {
    const legacyProjs = await Project.findAll({ where: { teamId: { [Op.in]: userTeamIds } }, attributes: ['id'] });
    legacyTeamProjIds = legacyProjs.map((p) => Number(p.id));
  }

  const authorizedProjectIds = Array.from(new Set([
    ...pmProjectIdSet,
    ...pmMemberProjIdSet,
    ...projectTeamMap.keys(),
    ...legacyTeamProjIds,
    ...assignedTasks.map((t) => Number(t.projectId)).filter(Boolean),
  ]));

  const isProjectManagerRole = hasAnyRole(req, 'project_manager');
  const canReview = isProjectManagerRole && pmProjectIdSet.size > 0;
  const deliverableWhere = authorizedProjectIds.length
    ? { [Op.or]: [{ submittedBy: userId }, { projectId: { [Op.in]: authorizedProjectIds } }] }
    : { submittedBy: userId };
  const projectWhere = authorizedProjectIds.length ? { id: { [Op.in]: authorizedProjectIds } } : { id: -1 };
  const taskWhere = authorizedProjectIds.length
    ? { [Op.or]: [{ assigneeUserId: userId }, { projectId: { [Op.in]: authorizedProjectIds } }] }
    : { assigneeUserId: userId };

  return {
    userId,
    isSuperAdmin: false,
    denied: false,
    canReview,
    pmProjectIdSet,
    pmMemberProjIdSet,
    authorizedTeamIdSet,
    projectTeamMap,
    assignedTaskIdSet,
    deliverableWhere,
    projectWhere,
    taskWhere,
    authorizedProjectIds,
  };
};

const canAccessDeliverableItem = (scopeInfo, item) => {
  if (!scopeInfo || scopeInfo.denied || !item) return false;
  if (scopeInfo.isSuperAdmin) return true;

  const userId = scopeInfo.userId;
  if (Number(item.submittedBy) === userId) return true;

  const pid = Number(item.projectId);
  if (scopeInfo.pmProjectIdSet.has(pid)) return true;

  const task = item.task || null;
  if (task) {
    if (
      Number(task.assigneeUserId) === userId
      || Number(task.reviewerUserId) === userId
      || Number(task.teamLeadUserId) === userId
    ) {
      return true;
    }
    if (scopeInfo.assignedTaskIdSet.has(Number(task.id))) return true;
  }

  // If the user has team-level appointments/memberships on this project, enforce team-level isolation
  const teamsOnProject = scopeInfo.projectTeamMap.get(pid);
  if (teamsOnProject && teamsOnProject.size > 0) {
    if (task && task.teamId) {
      return teamsOnProject.has(Number(task.teamId));
    }
    // Project-level deliverable without a task: allow only if user also holds ProjectMember
    return !task && scopeInfo.pmMemberProjIdSet.has(pid);
  }

  // Ordinary ProjectMember without team-scoped restriction on this project
  if (scopeInfo.pmMemberProjIdSet.has(pid)) {
    return true;
  }

  return false;
};

exports.deliverablesPage = async (req, res, next) => {
  try {
    const scopeInfo = await resolveDeliverableScope(req);
    if (scopeInfo.denied) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'HR does not have general access to project deliverables.',
      });
    }

    const [rawDeliverables, projects, rawTasks] = await Promise.all([
      ProjectDeliverable.findAll({
        where: scopeInfo.deliverableWhere,
        include: [
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
          { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title', 'teamId', 'teamLeadUserId', 'assigneeUserId', 'reviewerUserId'] },
          { model: User, as: 'submitter', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 120,
      }),
      Project.findAll({ where: scopeInfo.projectWhere, order: [['name', 'ASC']], limit: 80 }),
      Task.findAll({ where: scopeInfo.taskWhere, order: [['id', 'DESC']], limit: 80 }),
    ]);

    const deliverables = (scopeInfo.isSuperAdmin
      ? rawDeliverables
      : rawDeliverables.filter((d) => canAccessDeliverableItem(scopeInfo, d)).slice(0, 80))
      .map((d) => {
        const isOwnSub = Number(d.submittedBy) === Number(req.wsUser.id);
        const isPmSub = Boolean(d.project && d.project.projectManagerId && Number(d.submittedBy) === Number(d.project.projectManagerId));
        d.canReviewRow = Boolean(
          scopeInfo.canReview
          && !isOwnSub
          && (scopeInfo.isSuperAdmin || (scopeInfo.pmProjectIdSet && scopeInfo.pmProjectIdSet.has(Number(d.projectId)) && !isPmSub))
        );
        return d;
      });
    const showReviewColumn = Boolean(scopeInfo.canReview && deliverables.some((d) => d.canReviewRow));

    const tasks = scopeInfo.isSuperAdmin
      ? rawTasks
      : rawTasks.filter((t) => {
        const pid = Number(t.projectId);
        if (scopeInfo.pmProjectIdSet.has(pid)) return true;
        if (Number(t.assigneeUserId) === scopeInfo.userId || Number(t.reviewerUserId) === scopeInfo.userId || Number(t.teamLeadUserId) === scopeInfo.userId) return true;
        const teamsOnProject = scopeInfo.projectTeamMap.get(pid);
        if (teamsOnProject && teamsOnProject.size > 0) {
          return t.teamId ? teamsOnProject.has(Number(t.teamId)) : false;
        }
        return scopeInfo.pmMemberProjIdSet.has(pid);
      });

    res.render('work/deliverables', {
      title: 'Project Deliverables',
      deliverables,
      projects,
      tasks,
      deliverableTypes: DELIVERABLE_TYPES,
      canReview: showReviewColumn,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createDeliverable = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const projectId = Number(req.body.projectId);
  const taskId = req.body.taskId ? Number(req.body.taskId) : null;
  const title = String(req.body.title || '').trim().slice(0, 180);
  const deliverableType = DELIVERABLE_TYPES.includes(req.body.deliverableType) ? req.body.deliverableType : 'PDF';
  const externalUrl = String(req.body.externalUrl || '').trim().slice(0, 500) || null;
  const file = req.uploadedDeliverable || null;

  if (!projectId || !title || (!file && !externalUrl)) {
    return res.redirect(`${basePath}/work/deliverables?error=Project,+title,+and+either+a+file+or+external+link+are+required.`);
  }

  try {
    const scope = await getUserProjectScope(req.wsUser.id, projectId, req.wsUser.roles);
    const isPureHr = hasAnyRole(req, 'hr') && !hasAnyRole(req, 'super_admin', 'project_manager', 'team_lead', 'employee', 'intern');
    if (isPureHr || !scope || (!scope.isSuperAdmin && !scope.isProjectMember)) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You are not authorized to submit deliverables to this project.',
      });
    }

    const deliverable = await ProjectDeliverable.create({
      projectId,
      taskId,
      submittedBy: req.wsUser.id,
      title,
      deliverableType,
      externalUrl,
      fileName: file ? file.fileName : null,
      storageKey: file ? file.storageKey : null,
      mimeType: file ? file.mimeType : null,
      fileSize: file ? file.fileSize : null,
      status: 'Submitted',
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'DELIVERABLE_SUBMITTED',
      targetType: 'project_deliverable',
      targetId: deliverable.id,
      details: { projectId, deliverableType, hasFile: Boolean(file) },
    });
    await recalculateProjectTracking(projectId, {
      req,
      actorUserId: req.wsUser.id,
      reason: 'Project deliverable submitted',
    });

    res.redirect(`${basePath}/work/deliverables?notice=Project+deliverable+submitted+securely.`);
  } catch (error) {
    next(error);
  }
};

exports.downloadDeliverable = async (req, res, next) => {
  try {
    const item = await ProjectDeliverable.findByPk(req.params.id, {
      include: [{ model: Task, as: 'task', attributes: ['id', 'assigneeUserId', 'reviewerUserId', 'teamId', 'teamLeadUserId'], required: false }],
    });
    if (!item || !item.storageKey) {
      return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Deliverable file not found.' });
    }

    const scopeInfo = await resolveDeliverableScope(req);
    if (scopeInfo.denied || !canAccessDeliverableItem(scopeInfo, item)) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You are not authorized to download this project deliverable.',
      });
    }

    const resolvedPath = path.resolve(DELIVERABLE_DIR, item.storageKey);
    if (!resolvedPath.startsWith(path.resolve(DELIVERABLE_DIR)) || !fs.existsSync(resolvedPath)) {
      return res.status(404).render('error', { title: 'File Missing', statusCode: 404, message: 'Deliverable file is unavailable.' });
    }

    res.set('X-Content-Type-Options', 'nosniff');
    res.download(resolvedPath, item.fileName || 'deliverable');
  } catch (error) {
    next(error);
  }
};

exports.reviewDeliverable = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const status = ['Under Review', 'Approved', 'Revision Required'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.redirect(`${basePath}/work/deliverables?error=Invalid+review+status.`);

  try {
    const item = await ProjectDeliverable.findByPk(req.params.id);
    if (!item) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Deliverable not found.' });

    const scope = await getUserProjectScope(req.wsUser.id, item.projectId, req.wsUser.roles);
    // Strict authorization: ONLY Super Admin or the project's assigned PM may review deliverables.
    // Team Leads are Visibility & Communication Only and must never review/approve submissions.
    const isAuthorized = Boolean(scope && (scope.isSuperAdmin || scope.isAssignedPm));
    if (!isAuthorized) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You are not authorized to review deliverables for this project.',
      });
    }
    if (Number(item.submittedBy) === Number(req.wsUser.id)) {
      return res.status(403).render('error', {
        title: 'Approval Restricted',
        statusCode: 403,
        message: 'Self-approval is prohibited. You cannot approve or review your own submitted deliverable.',
      });
    }
    const isPmDeliverable = Boolean(scope.project.projectManagerId && Number(item.submittedBy) === Number(scope.project.projectManagerId));
    if (isPmDeliverable && !scope.isSuperAdmin) {
      return res.status(403).render('error', {
        title: 'Approval Restricted',
        statusCode: 403,
        message: 'Only an independent Super Admin may review a deliverable submitted by the Project Manager.',
      });
    }

    const prevStatus = item.status;
    const reviewNote = String(req.body.reviewNote || '').trim().slice(0, 500) || null;
    await item.update({
      status,
      reviewedBy: req.wsUser.id,
      reviewedAt: new Date(),
      reviewNote,
    });
    await recalculateProjectTracking(item.projectId, {
      req,
      actorUserId: req.wsUser.id,
      reason: `Deliverable ${item.deliverableCode || item.id} reviewed: ${status}`,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'DELIVERABLE_REVIEWED',
      module: 'projects',
      targetType: 'project_deliverable',
      targetId: item.id,
      previousValue: { status: prevStatus },
      newValue: { status, projectId: item.projectId, reviewNote },
    }).catch(() => {});

    if (item.submittedBy && ['Approved', 'Revision Required'].includes(status)) {
      const dedupeKey = `deliv_rev_${item.id}_${status}_${prevStatus}`;
      await Notification.findOrCreate({
        where: { userId: item.submittedBy, dedupeKey },
        defaults: {
          userId: item.submittedBy,
          senderUserId: req.wsUser.id,
          notificationType: 'system',
          priority: 'Normal',
          deliveryStatus: 'InApp',
          dedupeKey,
          title: `Deliverable ${status}: ${item.title}`,
          message: `Your deliverable "${item.title}" was marked ${status}.${reviewNote ? ` Note: ${reviewNote}` : ''}`,
          linkPath: '/work/deliverables',
          isRead: false,
          createdAt: new Date(),
        },
      }).catch(() => {});
    }

    res.redirect(`${basePath}/work/deliverables?notice=Deliverable+marked+${encodeURIComponent(status)}.`);
  } catch (error) {
    next(error);
  }
};
