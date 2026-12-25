const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Project,
  Team,
  TeamMember,
  ProjectMember,
  Sprint,
  Task,
  TaskChecklist,
  TaskComment,
  TaskReassignment,
  ProjectDeliverable,
  TaskTicket,
  Notification,
} = require('../models');
const { generateSprintCode, generateTaskCode } = require('../services/idGenerator');
const { recordAuditEvent, formatIstTimestamp } = require('../services/auditService');
const { enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');
const { getUserProjectScope, getPmAuthorizedProjectAndMemberIds, resolveContextualProjectRoleLabel } = require('../services/projectScopeService');
const { recalculateProjectTracking } = require('../services/projectTrackingService');

const TASK_STATUSES = [
  'Backlog',
  'To Do',
  'In Progress',
  'Under Review',
  'Revision Required',
  'Approved',
  'Completed',
  'Blocked',
  'Cancelled',
];

const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const REVIEWER_ONLY_STATUSES = ['Approved', 'Completed', 'Revision Required', 'Cancelled'];

const isUserAssignedToProject = async (project, userId) => {
  if (!userId) return true;
  if (Number(project.projectManagerId) === Number(userId) || Number(project.teamLeadId) === Number(userId)) return true;
  const pm = await ProjectMember.findOne({ where: { projectId: project.id, userId } });
  if (pm) return true;
  if (project.teamId) {
    const tm = await TeamMember.findOne({ where: { teamId: project.teamId, userId } });
    if (tm) return true;
  }
  const projectTeams = await Team.findAll({ where: { projectId: project.id, status: 'active' }, attributes: ['id', 'teamLeadId'] });
  if (projectTeams.some((t) => Number(t.teamLeadId) === Number(userId))) return true;
  const pTeamIds = projectTeams.map((t) => t.id);
  if (pTeamIds.length) {
    const tm2 = await TeamMember.findOne({ where: { teamId: { [Op.in]: pTeamIds }, userId } });
    if (tm2) return true;
  }
  return false;
};

const notifyTaskInApp = async ({ userId, senderUserId, title, message, taskId, dedupeKey = null }) => {
  if (!userId) return;
  const payload = {
    userId,
    senderUserId,
    title: String(title).slice(0, 180),
    message: String(message).slice(0, 500),
    linkPath: `/work/tasks/${taskId}`,
    notificationType: 'system',
    priority: 'Normal',
    deliveryStatus: 'InApp',
    isRead: false,
    createdAt: new Date(),
  };
  if (dedupeKey) {
    await Notification.findOrCreate({
      where: { userId, dedupeKey },
      defaults: { ...payload, dedupeKey },
    }).catch(() => {});
    return;
  }
  await Notification.create(payload).catch(() => {});
};

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

const resolveIndependentSuperAdminId = async (excludeUserId, preferredId = null) => {
  const admins = await User.findAll({
    where: { status: 'active' },
    include: [{
      model: Role,
      as: 'roles',
      where: { slug: 'super_admin' },
      required: true,
      through: { attributes: [] },
    }],
    attributes: ['id'],
    order: [['id', 'ASC']],
  });
  const eligible = admins.map((a) => Number(a.id)).filter((id) => id !== Number(excludeUserId));
  if (preferredId && eligible.includes(Number(preferredId))) return Number(preferredId);
  return eligible[0] || null;
};

const getAccessibleProjectIds = async (req) => {
  if (hasAnyRole(req, 'super_admin')) return null; // all
  const [memberRows, teamRows, ledTeams, ownedProjects] = await Promise.all([
    ProjectMember.findAll({ where: { userId: req.wsUser.id }, attributes: ['projectId'] }),
    TeamMember.findAll({ where: { userId: req.wsUser.id }, attributes: ['teamId'] }),
    Team.findAll({ where: { teamLeadId: req.wsUser.id, status: 'active' }, attributes: ['id', 'projectId'] }),
    Project.findAll({
      where: { [Op.or]: [{ projectManagerId: req.wsUser.id }, { teamLeadId: req.wsUser.id }] },
      attributes: ['id'],
    }),
  ]);
  const ids = new Set(ownedProjects.map((p) => p.id));
  memberRows.forEach((r) => ids.add(r.projectId));
  ledTeams.forEach((t) => { if (t.projectId) ids.add(t.projectId); });
  const teamIds = teamRows.map((r) => r.teamId);
  if (teamIds.length) {
    const [legacyTeamProjects, scopedTeams] = await Promise.all([
      Project.findAll({ where: { teamId: { [Op.in]: teamIds } }, attributes: ['id'] }),
      Team.findAll({ where: { id: { [Op.in]: teamIds }, projectId: { [Op.ne]: null } }, attributes: ['projectId'] }),
    ]);
    legacyTeamProjects.forEach((p) => ids.add(p.id));
    scopedTeams.forEach((t) => { if (t.projectId) ids.add(t.projectId); });
  }
  return Array.from(ids);
};

// ==================== SPRINTS ====================
exports.listSprints = async (req, res, next) => {
  try {
    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    const isPmRole = hasAnyRole(req, 'project_manager');
    const accessibleProjectIds = await getAccessibleProjectIds(req);
    const projectWhere = accessibleProjectIds ? { id: { [Op.in]: accessibleProjectIds.length ? accessibleProjectIds : [-1] } } : {};
    const sprintWhere = accessibleProjectIds ? { projectId: { [Op.in]: accessibleProjectIds.length ? accessibleProjectIds : [-1] } } : {};
    const creatableProjectWhere = isSuperAdmin
      ? {}
      : (isPmRole ? { projectManagerId: req.wsUser.id } : { id: -1 });

    const [sprints, projects, creatableProjects] = await Promise.all([
      Sprint.findAll({
        where: sprintWhere,
        include: [
          { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode', 'projectManagerId'] },
          { model: Task, as: 'tasks', attributes: ['id', 'status'] },
        ],
        order: [['startDate', 'DESC']],
      }),
      Project.findAll({ where: projectWhere, attributes: ['id', 'name', 'projectCode', 'projectManagerId'], order: [['name', 'ASC']] }),
      Project.findAll({ where: creatableProjectWhere, attributes: ['id', 'name', 'projectCode'], order: [['name', 'ASC']] }),
    ]);
    const canManageSprints = isSuperAdmin || (isPmRole && creatableProjects.length > 0);
    const manageableProjectIdSet = new Set(creatableProjects.map((p) => Number(p.id)));
    const sprintsWithPerms = sprints.map((s) => {
      s.canManageRow = Boolean(isSuperAdmin || (isPmRole && s.projectId && manageableProjectIdSet.has(Number(s.projectId))));
      return s;
    });

    res.render('work/sprints', {
      title: 'Sprints',
      sprints: sprintsWithPerms,
      projects,
      creatableProjects,
      canManageSprints,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createSprint = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 120);
  const startDate = String(req.body.startDate || '').trim();
  const endDate = String(req.body.endDate || '').trim();
  if (!name || !startDate || !endDate) {
    return res.redirect(`${basePath}/work/sprints?error=Sprint+name,+start+date,+and+end+date+are+required.`);
  }

  try {
    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    const sprintProjectId = req.body.projectId ? Number(req.body.projectId) : null;
    if (!isSuperAdmin) {
      if (!sprintProjectId) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Select a project explicitly assigned to you to create a sprint.' });
      }
      const scope = await getUserProjectScope(req.wsUser.id, sprintProjectId, req.wsUser.roles);
      if (!scope || !scope.isAssignedPm) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager or Super Admin may create sprints for this project.' });
      }
    }
    const sprint = await sequelize.transaction(async (transaction) => {
      const sprintCode = await generateSprintCode(sequelize, transaction);
      return Sprint.create({
        sprintCode,
        projectId: sprintProjectId,
        name,
        goal: String(req.body.goal || '').trim().slice(0, 500) || null,
        startDate,
        endDate,
        status: ['Planned', 'Active', 'Completed'].includes(req.body.status) ? req.body.status : 'Planned',
        createdBy: req.wsUser.id,
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'SPRINT_CREATED',
      targetType: 'sprint',
      targetId: sprint.id,
      details: { sprintCode: sprint.sprintCode },
    });

    res.redirect(`${basePath}/work/sprints?notice=${encodeURIComponent(`Sprint ${sprint.sprintCode} created.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.updateSprintStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const sprint = await Sprint.findByPk(req.params.id);
    if (!sprint) return res.redirect(`${basePath}/work/sprints?error=Sprint+not+found.`);
    if (!hasAnyRole(req, 'super_admin')) {
      if (!sprint.projectId) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only Super Admin may update cross-project sprints.' });
      }
      const scope = await getUserProjectScope(req.wsUser.id, sprint.projectId, req.wsUser.roles);
      if (!scope || !scope.isAssignedPm) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager or Super Admin may update sprints for this project.' });
      }
    }

    const status = ['Planned', 'Active', 'Completed'].includes(req.body.status) ? req.body.status : sprint.status;
    await sprint.update({
      status,
      retrospectiveNotes: req.body.retrospectiveNotes !== undefined
        ? String(req.body.retrospectiveNotes).trim().slice(0, 2000) || null
        : sprint.retrospectiveNotes,
    });

    res.redirect(`${basePath}/work/sprints?notice=Sprint+updated.`);
  } catch (error) {
    next(error);
  }
};

// ==================== TASKS (KANBAN & LIST) ====================
exports.listTasks = async (req, res, next) => {
  try {
    const isSuperAdminRole = hasAnyRole(req, 'super_admin');
    const isPmRole = hasAnyRole(req, 'project_manager');
    const creatableProjectWhere = isSuperAdminRole
      ? {}
      : (isPmRole ? { projectManagerId: req.wsUser.id } : { id: -1 });
    const creatableProjects = await Project.findAll({
      where: creatableProjectWhere,
      attributes: ['id', 'name', 'projectCode'],
      order: [['name', 'ASC']],
    });
    const canCreateTasks = isSuperAdminRole || (isPmRole && creatableProjects.length > 0);
    const isHrPersonalOnly = hasAnyRole(req, 'hr') && !hasAnyRole(req, 'super_admin', 'project_manager');
    const accessibleProjectIds = await getAccessibleProjectIds(req);
    const viewMode = req.query.view === 'list' ? 'list' : 'board';
    const projectIdFilter = req.query.projectId ? Number(req.query.projectId) : null;
    const sprintIdFilter = req.query.sprintId ? Number(req.query.sprintId) : null;
    const assigneeFilter = req.query.assigneeUserId ? Number(req.query.assigneeUserId) : null;
    const teamIdFilter = req.query.teamId ? Number(req.query.teamId) : null;
    const priorityFilter = TASK_PRIORITIES.includes(req.query.priority) ? req.query.priority : '';
    const statusFilter = TASK_STATUSES.includes(req.query.status) ? req.query.status : '';
    const searchQuery = String(req.query.q || '').trim().slice(0, 120);

    const where = {};
    if (isHrPersonalOnly) {
      where[Op.or] = [
        { assigneeUserId: req.wsUser.id },
        { reviewerUserId: req.wsUser.id },
      ];
    } else if (accessibleProjectIds) {
      const [pmProjects, ledTeams, memberTeams] = await Promise.all([
        Project.findAll({ where: { projectManagerId: req.wsUser.id }, attributes: ['id'] }),
        Team.findAll({ where: { teamLeadId: req.wsUser.id, status: 'active' }, attributes: ['id'] }),
        TeamMember.findAll({ where: { userId: req.wsUser.id }, attributes: ['teamId'] }),
      ]);
      const pmProjIds = pmProjects.map((p) => p.id);
      const userTeamIds = Array.from(new Set([
        ...ledTeams.map((t) => t.id),
        ...memberTeams.map((m) => m.teamId),
      ]));
      where[Op.or] = [
        { assigneeUserId: req.wsUser.id },
        { reviewerUserId: req.wsUser.id },
        ...(pmProjIds.length ? [{ projectId: { [Op.in]: pmProjIds } }] : []),
        ...(userTeamIds.length ? [{ teamId: { [Op.in]: userTeamIds } }] : []),
      ];
    }
    if (projectIdFilter) where.projectId = projectIdFilter;
    if (sprintIdFilter) where.sprintId = sprintIdFilter;
    if (assigneeFilter) where.assigneeUserId = assigneeFilter;
    if (teamIdFilter) where.teamId = teamIdFilter;
    if (priorityFilter) where.priority = priorityFilter;
    if (statusFilter) where.status = statusFilter;
    if (searchQuery) {
      where[Op.and] = [
        ...(where[Op.and] || []),
        {
          [Op.or]: [
            { title: { [Op.like]: `%${searchQuery}%` } },
            { taskCode: { [Op.like]: `%${searchQuery}%` } },
          ],
        },
      ];
    }

    const projectWhere = accessibleProjectIds ? { id: { [Op.in]: accessibleProjectIds.length ? accessibleProjectIds : [-1] } } : {};
    const sprintWhere = { status: { [Op.in]: ['Planned', 'Active'] } };
    if (accessibleProjectIds) {
      sprintWhere.projectId = { [Op.in]: accessibleProjectIds.length ? accessibleProjectIds : [-1] };
    }
    let eligibleUsers = [];
    let eligibleReviewers = [];
    const { Employee, Intern, Department } = require('../models');
    const userIdentityInclude = [
      { model: Role, as: 'roles', attributes: ['slug'], through: { attributes: [] }, required: false },
      { model: Employee, as: 'employeeProfile', attributes: ['employeeCode', 'designation'], include: [{ model: Department, as: 'department', attributes: ['name'], required: false }], required: false },
      { model: Intern, as: 'internProfile', attributes: ['internCode', 'positionTitle'], include: [{ model: Department, as: 'department', attributes: ['name'], required: false }], required: false },
    ];
    if (canCreateTasks) {
      if (accessibleProjectIds) {
        const { memberIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
        eligibleUsers = await User.findAll({
          where: { status: 'active', id: { [Op.in]: memberIds.length ? memberIds : [req.wsUser.id] } },
          attributes: ['id', 'fullName', 'username'],
          include: userIdentityInclude,
          order: [['fullName', 'ASC']],
        });
        eligibleReviewers = await User.findAll({
          where: { status: 'active' },
          attributes: ['id', 'fullName', 'username'],
          include: [{ model: Role, as: 'roles', where: { slug: { [Op.in]: ['project_manager', 'super_admin'] } }, attributes: ['slug'], through: { attributes: [] } }],
          order: [['fullName', 'ASC']],
        });
      } else {
        eligibleUsers = await User.findAll({
          where: { status: 'active' },
          attributes: ['id', 'fullName', 'username'],
          include: userIdentityInclude,
          order: [['fullName', 'ASC']],
        });
        eligibleReviewers = await User.findAll({
          where: { status: 'active' },
          attributes: ['id', 'fullName', 'username'],
          include: [{ model: Role, as: 'roles', where: { slug: { [Op.in]: ['project_manager', 'super_admin'] } }, attributes: ['slug'], through: { attributes: [] } }],
          order: [['fullName', 'ASC']],
        });
      }
      eligibleUsers = eligibleUsers.filter((u) => !/^m[12]_[a-z_]+_93313$/i.test(String(u.username || '')));
      eligibleReviewers = eligibleReviewers.filter((u) => !/^m[12]_[a-z_]+_93313$/i.test(String(u.username || '')));
    }

    const [tasks, projects, sprints, teams, projectMembers, users] = await Promise.all([
      Task.findAll({
        where,
        include: [
          { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
          { model: Team, as: 'team', attributes: ['id', 'teamCode', 'name', 'teamLeadId'], required: false },
          { model: Sprint, as: 'sprint', attributes: ['id', 'name', 'sprintCode'] },
          { model: User, as: 'assignee', attributes: ['id', 'fullName', 'username'] },
          { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
          { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
        ],
        order: [['dueDate', 'ASC'], ['createdAt', 'DESC']],
      }),
      Project.findAll({ where: projectWhere, attributes: ['id', 'name', 'projectCode'], order: [['name', 'ASC']] }),
      Sprint.findAll({ where: sprintWhere, order: [['startDate', 'DESC']] }),
      canCreateTasks
        ? Team.findAll({
          where: { status: 'active', ...(accessibleProjectIds ? { projectId: { [Op.in]: accessibleProjectIds.length ? accessibleProjectIds : [-1] } } : {}) },
          include: [
            { model: TeamMember, as: 'teamMemberships', attributes: ['userId'] },
            { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
          ],
          order: [['name', 'ASC']],
        })
        : [],
      canCreateTasks
        ? ProjectMember.findAll({
          where: accessibleProjectIds ? { projectId: { [Op.in]: accessibleProjectIds.length ? accessibleProjectIds : [-1] } } : {},
          attributes: ['projectId', 'userId'],
        })
        : [],
      Promise.resolve(eligibleUsers),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const boardColumns = TASK_STATUSES.map((status) => ({
      status,
      tasks: tasks.filter((t) => t.status === status),
    }));

    res.render('work/tasks', {
      title: 'Tasks & Kanban Board',
      tasks,
      boardColumns,
      projects,
      creatableProjects,
      sprints,
      teams,
      projectMembers,
      users,
      reviewers: eligibleReviewers,
      statuses: TASK_STATUSES,
      priorities: TASK_PRIORITIES,
      viewMode,
      projectIdFilter,
      sprintIdFilter,
      assigneeFilter,
      teamIdFilter,
      priorityFilter,
      statusFilter,
      searchQuery,
      today,
      canCreateTasks,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createTask = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 180);
  const projectId = Number(req.body.projectId);
  if (!title || !projectId) {
    return res.redirect(`${basePath}/work/tasks?error=Task+title+and+project+are+required.`);
  }

  try {
    const scope = await getUserProjectScope(req.wsUser.id, projectId, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/work/tasks?error=Project+not+found.`);
    if (!scope.canCreateTasks) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the assigned Project Manager may create and assign tasks in this project.',
      });
    }
    const { project } = scope;

    const assigneeUserId = req.body.assigneeUserId ? Number(req.body.assigneeUserId) : null;
    if (assigneeUserId && !(await isUserAssignedToProject(project, assigneeUserId))) {
      return res.redirect(`${basePath}/work/tasks?error=Selected+assignee+must+be+a+member+of+the+selected+project.`);
    }

    const selectedTeamId = req.body.teamId ? Number(req.body.teamId) : (project.teamId || null);
    const selectedTeam = selectedTeamId ? await Team.findOne({ where: { id: selectedTeamId, projectId: project.id } }) : null;
    if (req.body.teamId && !selectedTeam) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Selected team does not belong to this project.' });
    }
    if (selectedTeam && assigneeUserId) {
      const isTeamLead = Number(selectedTeam.teamLeadId) === Number(assigneeUserId);
      const isTeamMember = await TeamMember.findOne({ where: { teamId: selectedTeam.id, userId: assigneeUserId } });
      if (!isTeamLead && !isTeamMember) {
        return res.status(400).render('error', { title: 'Invalid Assignee', statusCode: 400, message: 'Selected assignee is not a member or Primary Team Lead of the selected team.' });
      }
    }
    const resolvedTeamLeadId = req.body.teamLeadUserId
      ? Number(req.body.teamLeadUserId)
      : (selectedTeam?.teamLeadId || project.teamLeadId || null);

    const isPmAssignee = Boolean(assigneeUserId && project.projectManagerId && Number(assigneeUserId) === Number(project.projectManagerId));
    let resolvedReviewerId = req.body.reviewerUserId ? Number(req.body.reviewerUserId) : null;
    if (isPmAssignee) {
      resolvedReviewerId = await resolveIndependentSuperAdminId(
        assigneeUserId,
        resolvedReviewerId || (req.wsUser.roles.includes('super_admin') ? req.wsUser.id : null)
      );
      if (!resolvedReviewerId) {
        return res.status(400).render('error', {
          title: 'Independent Reviewer Required',
          statusCode: 400,
          message: 'An independent Super Admin reviewer is required for tasks assigned to a Project Manager.',
        });
      }
    } else {
      if (resolvedReviewerId && assigneeUserId && Number(resolvedReviewerId) === Number(assigneeUserId)) {
        return res.status(400).render('error', {
          title: 'Invalid Reviewer',
          statusCode: 400,
          message: 'Task assignee and final reviewer cannot be the same user.',
        });
      }
      if (!resolvedReviewerId) {
        resolvedReviewerId = (project.projectManagerId && Number(project.projectManagerId) !== Number(assigneeUserId))
          ? project.projectManagerId
          : await resolveIndependentSuperAdminId(assigneeUserId, req.wsUser.id);
      }
    }

    const task = await sequelize.transaction(async (transaction) => {
      const taskCode = await generateTaskCode(sequelize, transaction);
      const created = await Task.create({
        taskCode,
        title,
        description: String(req.body.description || '').trim().slice(0, 4000) || null,
        instructions: String(req.body.instructions || '').trim().slice(0, 4000) || null,
        acceptanceCriteria: String(req.body.acceptanceCriteria || '').trim().slice(0, 2000) || null,
        dependencies: String(req.body.dependencies || '').trim().slice(0, 500) || null,
        projectId: project.id,
        teamId: selectedTeam ? selectedTeam.id : (project.teamId || null),
        teamLeadUserId: resolvedTeamLeadId,
        sprintId: req.body.sprintId ? Number(req.body.sprintId) : null,
        assigneeUserId,
        reviewerUserId: resolvedReviewerId,
        priority: TASK_PRIORITIES.includes(req.body.priority) ? req.body.priority : 'Medium',
        status: assigneeUserId ? 'To Do' : 'Backlog',
        startDate: req.body.startDate || null,
        dueDate: req.body.dueDate || null,
        estimatedHours: req.body.estimatedHours ? Number(req.body.estimatedHours) : null,
        createdBy: req.wsUser.id,
      }, { transaction });
      await recalculateProjectTracking(project.id, {
        req,
        actorUserId: req.wsUser.id,
        reason: `Task ${taskCode} created`,
        transaction,
      });
      return created;
    });

    const auditEvt = await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TASK_CREATED',
      module: 'tasks',
      targetType: 'task',
      targetId: task.id,
      newValue: { taskCode: task.taskCode, projectId: project.id, teamId: task.teamId, assigneeUserId },
    });
    const evtKey = auditEvt?.id || `${task.id}_${Date.now()}`;

    if (assigneeUserId) {
      const [assignee, pmUser] = await Promise.all([
        User.findByPk(assigneeUserId, { attributes: ['id', 'fullName', 'email'] }),
        project.projectManagerId
          ? User.findByPk(project.projectManagerId, { attributes: ['id', 'fullName', 'email'] })
          : null,
      ]);
      if (assignee?.email) {
        await enqueueEmail({
          recipientEmail: assignee.email,
          recipientUserId: assignee.id,
          templateKey: 'task_assigned',
          vars: {
            recipientName: assignee.fullName,
            taskCode: task.taskCode,
            title: task.title,
            projectName: project.name,
            projectCode: project.projectCode,
            teamName: selectedTeam ? selectedTeam.name : 'Project Team',
            assignedBy: req.wsUser.fullName,
            pmName: pmUser ? pmUser.fullName : req.wsUser.fullName,
            pmEmail: pmUser?.email || req.wsUser.email || '',
            priority: task.priority,
            startDate: task.startDate || 'Immediate',
            dueDate: task.dueDate || 'TBD',
            description: task.description || 'See task workspace for details.',
            instructions: task.instructions || 'Follow project standards.',
            acceptanceCriteria: task.acceptanceCriteria || 'Meet deliverable checklist.',
            taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
            timestampIst: formatIstTimestamp(new Date()),
          },
          relatedType: 'task',
          relatedId: task.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `task_assigned_${evtKey}_${assignee.id}`,
        }).catch(() => {});
      }
      await notifyTaskInApp({
        userId: assigneeUserId,
        senderUserId: req.wsUser.id,
        title: `New Task Assigned: ${task.taskCode}`,
        message: `${task.title} (${project.projectCode}) — Priority: ${task.priority}, Due: ${task.dueDate || 'TBD'}.`,
        taskId: task.id,
        dedupeKey: `task_assigned_${task.id}_${assigneeUserId}`,
      });
    }
    if (
      resolvedTeamLeadId
      && Number(resolvedTeamLeadId) !== Number(req.wsUser.id)
      && Number(resolvedTeamLeadId) !== Number(assigneeUserId)
      && ((selectedTeam && Number(selectedTeam.teamLeadId) === Number(resolvedTeamLeadId)) || Number(project.teamLeadId) === Number(resolvedTeamLeadId))
    ) {
      await notifyTaskInApp({
        userId: resolvedTeamLeadId,
        senderUserId: req.wsUser.id,
        title: `Team Task Heads-Up: ${task.taskCode}`,
        message: `${task.title} (${project.projectCode} • ${selectedTeam ? selectedTeam.name : 'Project Team'}) was created and assigned.`,
        taskId: task.id,
        dedupeKey: `task_tl_heads_up_${task.id}_${resolvedTeamLeadId}`,
      });
    }
    if (project.projectManagerId && project.projectManagerId !== req.wsUser.id && project.projectManagerId !== assigneeUserId) {
      await notifyTaskInApp({
        userId: project.projectManagerId,
        senderUserId: req.wsUser.id,
        title: `Project Task Created: ${task.taskCode}`,
        message: `${req.wsUser.fullName} created "${task.title}" in ${project.projectCode}.`,
        taskId: task.id,
      });
    }

    res.redirect(`${basePath}/work/tasks/${task.id}?notice=${encodeURIComponent(`Task ${task.taskCode} created.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.taskDetail = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const task = await Task.findByPk(req.params.id, {
      include: [
        { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode', 'projectManagerId', 'teamLeadId'] },
        { model: Team, as: 'team', attributes: ['id', 'teamCode', 'name', 'teamLeadId'], required: false },
        { model: Sprint, as: 'sprint', attributes: ['id', 'name', 'sprintCode'] },
        { model: User, as: 'assignee', attributes: ['id', 'fullName', 'username'] },
        { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
        { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
        { model: User, as: 'approver', attributes: ['id', 'fullName'] },
        { model: TaskChecklist, as: 'checklists' },
        {
          model: TaskComment,
          as: 'comments',
          include: [{ model: User, as: 'author', attributes: ['id', 'fullName'] }],
        },
      ],
      order: [
        [{ model: TaskChecklist, as: 'checklists' }, 'id', 'ASC'],
        [{ model: TaskComment, as: 'comments' }, 'createdAt', 'DESC'],
      ],
    });

    if (!task) return res.redirect(`${basePath}/work/tasks?error=Task+not+found.`);

    const scope = await getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles);
    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    const isHrPersonalOnly = hasAnyRole(req, 'hr') && !hasAnyRole(req, 'super_admin', 'project_manager');
    const isAssignee = Number(task.assigneeUserId) === Number(req.wsUser.id);
    const isExplicitReviewer = Number(task.reviewerUserId) === Number(req.wsUser.id);
    const isTeamLeadForTask = Boolean(scope && scope.isTeamLeadInProject && (
      (task.teamId && scope.ledTeamIds.includes(Number(task.teamId)))
      || (task.teamLeadUserId && Number(task.teamLeadUserId) === Number(req.wsUser.id))
      || Number(scope.project.teamLeadId) === Number(req.wsUser.id)
    ));
    const isTeamMemberForTask = Boolean(scope && task.teamId && scope.memberTeamIds.includes(Number(task.teamId)));
    const canViewTask = isHrPersonalOnly
      ? (isAssignee || isExplicitReviewer)
      : (isSuperAdmin || Boolean(scope && scope.isAssignedPm) || isTeamLeadForTask || isTeamMemberForTask || isAssignee || isExplicitReviewer);

    if (!canViewTask) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You do not have access to this task.' });
    }

    const isPmTask = Boolean(task.project?.projectManagerId && Number(task.assigneeUserId) === Number(task.project.projectManagerId));
    const isReviewer = !isAssignee && (
      isPmTask
        ? isSuperAdmin
        : (isSuperAdmin || Boolean(scope && scope.isAssignedPm) || isExplicitReviewer)
    );
    const today = new Date().toISOString().slice(0, 10);
    const isOverdue = Boolean(task.dueDate && task.dueDate < today && !['Approved', 'Completed', 'Cancelled'].includes(task.status));
    const canManageTask = Boolean(scope && (scope.isSuperAdmin || (scope.isAssignedPm && !isPmTask)));
    const pmRows = canManageTask
      ? await ProjectMember.findAll({
        where: { projectId: task.projectId },
        include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
      })
      : [];
    const projectMembers = pmRows.map((m) => m.user).filter(Boolean);
    const { TaskReferenceMaterial } = require('../models');
    const [deliverables, referenceMaterials] = await Promise.all([
      ProjectDeliverable.findAll({
        where: { taskId: task.id },
        include: [
          { model: User, as: 'submitter', attributes: ['id', 'fullName'] },
          { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      TaskReferenceMaterial.findAll({
        where: { taskId: task.id, projectId: task.projectId },
        order: [['createdAt', 'DESC']],
      }).catch(() => []),
    ]);
    const canFinalApprove = !isAssignee && (
      isPmTask
        ? isSuperAdmin
        : (isSuperAdmin || Boolean(scope && scope.isAssignedPm) || (isExplicitReviewer && !isTeamLeadForTask))
    );
    const taskCaps = {
      canSubmit: isAssignee && ['In Progress', 'Revision Required'].includes(task.status),
      isAwaitingReviewAssignee: isAssignee && task.status === 'Under Review',
      canReview: isReviewer && !isAssignee,
      canApprove: canFinalApprove && !isAssignee,
      canRequestRevision: isReviewer && !isAssignee,
      teamScopeLabel: task.team ? `${task.team.teamCode} — ${task.team.name}` : 'Project-Wide · PM Review',
      teamLeadLabel: task.team ? (task.teamLead ? task.teamLead.fullName : 'Unassigned Lead') : 'Project-Wide · PM Review',
    };

    const userRoleSet = new Set((req.wsUser?.roles || []).map((r) => String(r).toLowerCase()));
    const isInternUser = userRoleSet.has('intern');
    const canRaiseTicket = isInternUser && isAssignee;
    const assignedPmInfo = task.project?.projectManagerId
      ? await User.findByPk(task.project.projectManagerId, { attributes: ['id', 'fullName', 'email'] }).catch(() => null)
      : null;
    const taskTickets = (canRaiseTicket || isSuperAdmin || Boolean(scope && scope.isAssignedPm))
      ? await TaskTicket.findAll({
        where: isSuperAdmin || Boolean(scope && scope.isAssignedPm)
          ? { taskId: task.id }
          : { taskId: task.id, raisedByUserId: req.wsUser.id },
        include: [{ model: User, as: 'raiser', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
      }).catch(() => [])
      : [];
    const ticketCategories = [
      'Task Requirement Clarification',
      'Technical Error',
      'Blocked / Dependency',
      'Access or Permission Issue',
      'Reference Material Issue',
      'Other Task-Related Problem',
    ];

    res.render('work/task-detail', {
      title: `${task.taskCode} — ${task.title}`,
      task,
      deliverables,
      referenceMaterials,
      canRaiseTicket,
      assignedPmInfo,
      taskTickets,
      ticketCategories,
      isReviewer,
      canFinalApprove,
      isAssignee,
      canManageTask,
      taskCaps,
      contextualRoleLabel: resolveContextualProjectRoleLabel(scope, req.wsUser.roles),
      projectMembers,
      priorities: TASK_PRIORITIES,
      isOverdue,
      statuses: TASK_STATUSES,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

const isValidEvidenceHttpUrl = (val) => {
  if (!val || typeof val !== 'string') return false;
  try {
    const u = new URL(val.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname) && u.hostname.includes('.');
  } catch (_) {
    return false;
  }
};

const hasValidTaskSubmissionEvidence = (task, deliverables = []) => {
  if (!task) return false;
  const hasDeliverableEvidence = (deliverables || []).some((d) => {
    if (!d) return false;
    if (Number(d.taskId) !== Number(task.id)) return false;
    if (Number(d.projectId) !== Number(task.projectId)) return false;
    const hasFile = Boolean(d.fileName && d.storageKey);
    const hasValidUrl = isValidEvidenceHttpUrl(d.externalUrl);
    return hasFile || hasValidUrl;
  });
  if (hasDeliverableEvidence) return true;
  return isValidEvidenceHttpUrl(task.prUrl)
    || isValidEvidenceHttpUrl(task.githubRepoUrl)
    || isValidEvidenceHttpUrl(task.submissionUrl);
};

exports.isValidEvidenceHttpUrl = isValidEvidenceHttpUrl;
exports.hasValidTaskSubmissionEvidence = hasValidTaskSubmissionEvidence;

exports.updateTaskStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.redirect(`${basePath}/work/tasks?error=Task+not+found.`);

    const nextStatus = String(req.body.status || '').trim();
    if (!TASK_STATUSES.includes(nextStatus)) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=Invalid+task+status.`);
    }

    const scope = await getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles);
    if (!scope) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Task project scope not found.' });
    }
    const isAssignee = Number(task.assigneeUserId) === Number(req.wsUser.id);
    const isPmTask = Boolean(scope.project.projectManagerId && Number(task.assigneeUserId) === Number(scope.project.projectManagerId));
    const isTeamLeadForTask = scope.isTeamLeadInProject && (
      (task.teamId && scope.ledTeamIds.includes(Number(task.teamId)))
      || (task.teamLeadUserId && Number(task.teamLeadUserId) === Number(req.wsUser.id))
      || Number(scope.project.teamLeadId) === Number(req.wsUser.id)
    );
    const isExplicitReviewer = Number(task.reviewerUserId) === Number(req.wsUser.id);
    const hasIndependentReviewer = Boolean(task.reviewerUserId && Number(task.reviewerUserId) !== Number(task.assigneeUserId));
    const isOnlyTeamLeadReviewer = isTeamLeadForTask && !scope.isSuperAdmin && !scope.isAssignedPm && !isExplicitReviewer;

    // Absolute self-approval prevention: no user (including PM and Super Admin) may approve/finalize their own assigned task.
    // For PM-assigned tasks, only an independent Super Admin may approve, request revision, or finalize.
    // Team Leads may request Revision Required with feedback, but cannot perform final Approved/Completed approval.
    const canReviewerApprove = !isAssignee && (
      isPmTask
        ? (scope.isSuperAdmin && (hasIndependentReviewer || req.wsUser.roles.includes('super_admin')))
        : (scope.isSuperAdmin || scope.isAssignedPm || isExplicitReviewer)
    );
    const canFinalApprove = !isAssignee && (
      isPmTask
        ? (scope.isSuperAdmin && (hasIndependentReviewer || req.wsUser.roles.includes('super_admin')))
        : (scope.isSuperAdmin || scope.isAssignedPm || (isExplicitReviewer && !isOnlyTeamLeadReviewer))
    );
    const isAuthorizedReviewer = canReviewerApprove;

    if (REVIEWER_ONLY_STATUSES.includes(nextStatus) && (!canReviewerApprove || (isPmTask && !hasIndependentReviewer && Number(task.reviewerUserId) === Number(task.assigneeUserId)))) {
      return res.status(403).render('error', {
        title: 'Approval Restricted',
        statusCode: 403,
        message: isAssignee
          ? 'Self-approval is prohibited. Only an independent authorized reviewer may approve or finalize this task.'
          : (isPmTask
            ? 'Project Manager tasks require an independent Super Admin reviewer for final approval.'
            : 'Only authorized independent reviewers may approve, complete, or request revision on this task.'),
      });
    }

    if (['Approved', 'Completed'].includes(nextStatus) && !canFinalApprove) {
      return res.status(403).render('error', {
        title: 'Final Approval Restricted',
        statusCode: 403,
        message: 'Team Leads may request revisions, but only the Project Manager or Super Admin may perform final approval.',
      });
    }

    if (['Approved', 'Completed'].includes(nextStatus)) {
      const taskDeliverables = await ProjectDeliverable.findAll({
        where: { taskId: task.id, projectId: task.projectId },
        attributes: ['id', 'taskId', 'projectId', 'fileName', 'storageKey', 'fileSize', 'externalUrl', 'deliverableType', 'status'],
      });
      if (!hasValidTaskSubmissionEvidence(task, taskDeliverables)) {
        return res.status(400).render('error', {
          title: 'Submission Evidence Required for Approval',
          statusCode: 400,
          message: 'Cannot approve or complete this task without valid submission evidence (a persisted deliverable or valid repository/PR/demo URL linked to this task). Use Request Revision so the assignee provides evidence.',
        });
      }
    }

    if (!isAuthorizedReviewer && !isAssignee) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to update this task.' });
    }

    if (isAssignee && !isAuthorizedReviewer) {
      const allowedAssigneeTransitions = {
        'To Do': ['In Progress'],
        'In Progress': ['In Progress', 'Blocked'],
        'Blocked': ['In Progress'],
      };
      const allowedNext = allowedAssigneeTransitions[task.status] || [];
      if (!allowedNext.includes(nextStatus)) {
        return res.status(403).render('error', {
          title: 'Invalid Workflow Transition',
          statusCode: 403,
          message: `Assignees cannot transition a task from "${task.status}" to "${nextStatus}". Use Start Task, Submit for Review, Report Blocker, or Resume Task.`,
        });
      }
    }

    const reviewFeedbackText = req.body.reviewFeedback !== undefined
      ? String(req.body.reviewFeedback).trim().slice(0, 2000)
      : '';
    if (nextStatus === 'Revision Required' && !reviewFeedbackText) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=Mandatory+reviewer+feedback+is+required+when+requesting+a+revision.`);
    }

    const updatePayload = { status: nextStatus };
    if (req.body.reviewFeedback !== undefined && isAuthorizedReviewer) {
      updatePayload.reviewFeedback = reviewFeedbackText || null;
    }
    if (nextStatus === 'Blocked') {
      const blockedText = String(req.body.blockedReason || req.body.reviewFeedback || '').trim().slice(0, 500);
      if (!blockedText) {
        return res.redirect(`${basePath}/work/tasks/${task.id}?error=Mandatory+blocker+reason+is+required+when+reporting+a+blocker.`);
      }
      updatePayload.blockedReason = blockedText;
    } else if (task.status === 'Blocked' && nextStatus === 'In Progress') {
      updatePayload.blockedReason = null;
    }
    if (['Approved', 'Completed'].includes(nextStatus)) {
      updatePayload.approvedBy = req.wsUser.id;
      updatePayload.approvedAt = new Date();
    }

    await sequelize.transaction(async (transaction) => {
      await task.update(updatePayload, { transaction });
      if (['Approved', 'Completed'].includes(nextStatus)) {
        const delivUpdate = {
          status: 'Approved',
          reviewedBy: req.wsUser.id,
          reviewedAt: new Date(),
        };
        if (reviewFeedbackText) {
          delivUpdate.reviewNote = reviewFeedbackText.slice(0, 500);
        }
        await ProjectDeliverable.update(delivUpdate, {
          where: {
            taskId: task.id,
            projectId: task.projectId,
            status: { [Op.in]: ['Submitted', 'Under Review', 'Revision Required'] },
          },
          transaction,
        });
      } else if (nextStatus === 'Revision Required') {
        const delivUpdate = {
          status: 'Revision Required',
          reviewedBy: req.wsUser.id,
          reviewedAt: new Date(),
        };
        if (reviewFeedbackText) {
          delivUpdate.reviewNote = reviewFeedbackText.slice(0, 500);
        }
        await ProjectDeliverable.update(delivUpdate, {
          where: {
            taskId: task.id,
            projectId: task.projectId,
            status: { [Op.in]: ['Submitted', 'Under Review'] },
          },
          transaction,
        });
      }
      await recalculateProjectTracking(task.projectId, {
        req,
        actorUserId: req.wsUser.id,
        reason: `Task ${task.taskCode} status -> ${nextStatus}`,
        transaction,
      });
    });
    const auditEvt = await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TASK_STATUS_UPDATED',
      module: 'tasks',
      targetType: 'task',
      targetId: task.id,
      newValue: { taskCode: task.taskCode, status: nextStatus },
    });
    const statusEvtKey = auditEvt?.id || `${task.id}_${nextStatus}_${Date.now()}`;

    if (task.assigneeUserId && ['Revision Required', 'Approved', 'Completed', 'Cancelled'].includes(nextStatus)) {
      const assignee = await User.findByPk(task.assigneeUserId, { attributes: ['id', 'fullName', 'email'] });
      const cancelReason = updatePayload.reviewFeedback || String(req.body.reason || req.body.blockedReason || '').trim().slice(0, 500) || 'Cancelled by reviewer/PM';
      if (assignee?.email) {
        const tplKey = nextStatus === 'Cancelled' ? 'task_updated' : 'task_submission';
        await enqueueEmail({
          recipientEmail: assignee.email,
          recipientUserId: assignee.id,
          templateKey: tplKey,
          vars: nextStatus === 'Cancelled'
            ? {
              recipientName: assignee.fullName,
              taskCode: task.taskCode,
              title: task.title,
              status: `Cancelled (Reason: ${cancelReason})`,
              priority: task.priority,
              dueDate: task.dueDate || 'TBD',
              taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
              timestampIst: formatIstTimestamp(new Date()),
            }
            : {
              recipientName: assignee.fullName,
              taskCode: task.taskCode,
              title: task.title,
              status: nextStatus,
              feedback: updatePayload.reviewFeedback || '',
              taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
              timestampIst: formatIstTimestamp(new Date()),
            },
          relatedType: 'task',
          relatedId: task.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `task_status_${statusEvtKey}_${assignee.id}`,
        }).catch(() => {});
      }
      await notifyTaskInApp({
        userId: task.assigneeUserId,
        senderUserId: req.wsUser.id,
        title: `Task ${task.taskCode}: ${nextStatus}`,
        message: nextStatus === 'Cancelled'
          ? `${task.title} was Cancelled. Reason: ${cancelReason}`
          : `${task.title} moved to ${nextStatus}.${updatePayload.reviewFeedback ? ` Feedback: ${updatePayload.reviewFeedback}` : ''}`,
        taskId: task.id,
        dedupeKey: `task_status_${statusEvtKey}_${task.assigneeUserId}`,
      });
    }

    // Notify PM when a Team Lead or non-PM reviewer requests Revision Required
    if (nextStatus === 'Revision Required' && scope.project?.projectManagerId && Number(scope.project.projectManagerId) !== Number(req.wsUser.id) && Number(scope.project.projectManagerId) !== Number(task.assigneeUserId)) {
      const pmUser = await User.findByPk(scope.project.projectManagerId, { attributes: ['id', 'fullName', 'email'] });
      if (pmUser?.email) {
        await enqueueEmail({
          recipientEmail: pmUser.email,
          recipientUserId: pmUser.id,
          templateKey: 'task_submission',
          vars: {
            recipientName: pmUser.fullName,
            taskCode: task.taskCode,
            title: task.title,
            status: 'Revision Required',
            feedback: `${req.wsUser.fullName} requested revision: ${updatePayload.reviewFeedback || ''}`,
            taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
            timestampIst: formatIstTimestamp(new Date()),
          },
          relatedType: 'task',
          relatedId: task.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `task_rev_pm_${statusEvtKey}_${pmUser.id}`,
        }).catch(() => {});
      }
      await notifyTaskInApp({
        userId: scope.project.projectManagerId,
        senderUserId: req.wsUser.id,
        title: `Revision Requested (${task.taskCode})`,
        message: `${req.wsUser.fullName} requested revision on "${task.title}": ${updatePayload.reviewFeedback || ''}`,
        taskId: task.id,
        dedupeKey: `task_rev_pm_${statusEvtKey}_${scope.project.projectManagerId}`,
      });
    }

    // Notify PM and Team Lead when task is marked Blocked
    if (nextStatus === 'Blocked') {
      const teamRow = task.teamId ? await Team.findByPk(task.teamId, { attributes: ['teamLeadId'] }) : null;
      const notifyIds = Array.from(new Set([
        scope.project?.projectManagerId,
        task.teamLeadUserId,
        teamRow?.teamLeadId,
      ].map((v) => Number(v)).filter((v) => v && v !== Number(req.wsUser.id))));
      if (notifyIds.length) {
        const recipients = await User.findAll({ where: { id: notifyIds }, attributes: ['id', 'fullName', 'email'] });
        for (const r of recipients) {
          if (r.email) {
            await enqueueEmail({
              recipientEmail: r.email,
              recipientUserId: r.id,
              templateKey: 'task_updated',
              vars: {
                recipientName: r.fullName,
                taskCode: task.taskCode,
                title: task.title,
                status: 'Blocked',
                priority: task.priority,
                dueDate: task.dueDate || 'TBD',
                taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
                timestampIst: formatIstTimestamp(new Date()),
              },
              relatedType: 'task',
              relatedId: task.id,
              triggeredBy: req.wsUser.id,
              idempotencyKey: `task_blk_${statusEvtKey}_${r.id}`,
            }).catch(() => {});
          }
          await notifyTaskInApp({
            userId: r.id,
            senderUserId: req.wsUser.id,
            title: `Task Blocked: ${task.taskCode}`,
            message: `${task.title} was marked Blocked by ${req.wsUser.fullName}.${updatePayload.blockedReason ? ` Reason: ${updatePayload.blockedReason}` : ''}`,
            taskId: task.id,
            dedupeKey: `task_blk_${statusEvtKey}_${r.id}`,
          });
        }
      }
    }

    res.redirect(`${basePath}/work/tasks/${task.id}?notice=${encodeURIComponent(`Task moved to ${nextStatus}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.editTask = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.redirect(`${basePath}/work/tasks?error=Task+not+found.`);
    const scope = await getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles);
    if (!scope || !scope.canAssignTasks) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the assigned Project Manager or Super Admin may edit task priority, deadline, or instructions.',
      });
    }
    if (Number(task.assigneeUserId) === Number(req.wsUser.id) && !scope.isSuperAdmin) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You cannot modify priority, deadline, or reviewer on a task personally assigned to you.',
      });
    }
    if (req.body.reviewerUserId !== undefined) {
      const requestedRev = Number(req.body.reviewerUserId);
      if (requestedRev && Number(requestedRev) === Number(task.assigneeUserId)) {
        return res.status(403).render('error', {
          title: 'Invalid Reviewer',
          statusCode: 403,
          message: 'Assignee cannot set themselves as the final reviewer.',
        });
      }
      if (requestedRev && scope.project.projectManagerId && Number(task.assigneeUserId) === Number(scope.project.projectManagerId) && !scope.isSuperAdmin) {
        return res.status(403).render('error', {
          title: 'Access Denied',
          statusCode: 403,
          message: 'Only Super Admin may change the reviewer on a Project Manager task.',
        });
      }
    }

    const prev = { priority: task.priority, dueDate: task.dueDate, description: task.description };
    const updates = {};
    if (TASK_PRIORITIES.includes(req.body.priority)) updates.priority = req.body.priority;
    if (req.body.dueDate !== undefined) {
      const nextDue = req.body.dueDate ? String(req.body.dueDate).trim() : null;
      if (nextDue !== task.dueDate) {
        updates.dueDate = nextDue;
        updates.reminder24hSentAt = null;
        updates.overdueAlertSentAt = null;
      }
    }
    if (req.body.description !== undefined) {
      updates.description = String(req.body.description || '').trim().slice(0, 4000) || null;
    }
    if (req.body.instructions !== undefined) {
      updates.instructions = String(req.body.instructions || '').trim().slice(0, 4000) || null;
    }
    if (req.body.acceptanceCriteria !== undefined) {
      updates.acceptanceCriteria = String(req.body.acceptanceCriteria || '').trim().slice(0, 2000) || null;
    }
    if (req.body.teamId !== undefined) {
      const nextTeamId = req.body.teamId ? Number(req.body.teamId) : null;
      if (nextTeamId) {
        const selectedTeam = await Team.findOne({ where: { id: nextTeamId, projectId: task.projectId, status: 'active' } });
        if (!selectedTeam) {
          return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Selected team does not belong to this project.' });
        }
        updates.teamId = selectedTeam.id;
        updates.teamLeadUserId = selectedTeam.teamLeadId || null;
      } else {
        updates.teamId = null;
        updates.teamLeadUserId = scope.project.teamLeadId || null;
      }
    }
    if (req.body.dependencies !== undefined) {
      updates.dependencies = String(req.body.dependencies || '').trim().slice(0, 500) || null;
    }
    if (req.body.blockedReason !== undefined) {
      updates.blockedReason = String(req.body.blockedReason || '').trim().slice(0, 500) || null;
    }

    const changedFields = [];
    for (const [k, v] of Object.entries(updates)) {
      if (k === 'reminder24hSentAt' || k === 'overdueAlertSentAt') continue;
      if ((task[k] || null) !== (v || null)) {
        changedFields.push(k);
      }
    }

    await task.update(updates);
    const editAudit = await recordAuditEvent({
      req,
      action: 'TASK_UPDATED',
      module: 'tasks',
      targetType: 'task',
      targetId: task.id,
      previousValue: prev,
      newValue: updates,
    }).catch(() => null);
    const editEvtKey = editAudit?.id || `${task.id}_${Date.now()}`;

    if (changedFields.length && task.assigneeUserId) {
      const assignee = await User.findByPk(task.assigneeUserId, { attributes: ['id', 'fullName', 'email'] });
      if (assignee?.email) {
        await enqueueEmail({
          recipientEmail: assignee.email,
          recipientUserId: assignee.id,
          templateKey: 'task_updated',
          vars: {
            recipientName: assignee.fullName,
            taskCode: task.taskCode,
            title: task.title,
            status: task.status,
            priority: task.priority,
            dueDate: task.dueDate || 'TBD',
            taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
            timestampIst: formatIstTimestamp(new Date()),
          },
          relatedType: 'task',
          relatedId: task.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `task_edit_${editEvtKey}_${assignee.id}`,
        }).catch(() => {});
      }
      await notifyTaskInApp({
        userId: task.assigneeUserId,
        senderUserId: req.wsUser.id,
        title: `Task Updated: ${task.taskCode}`,
        message: `${task.title} (${scope.project.projectCode}) updated (${changedFields.join(', ')}). Priority: ${task.priority}, Due: ${task.dueDate || 'TBD'}.`,
        taskId: task.id,
        dedupeKey: `task_edit_${editEvtKey}_${task.assigneeUserId}`,
      });
    }

    res.redirect(`${basePath}/work/tasks/${task.id}?notice=Task+details+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.reassignTask = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const toUserId = Number(req.body.toUserId);
  const reason = String(req.body.reason || '').trim().slice(0, 255) || 'Task reassigned';
  if (!toUserId) return res.redirect(`${basePath}/work/tasks/${req.params.id}?error=Select+a+valid+assignee.`);

  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.redirect(`${basePath}/work/tasks?error=Task+not+found.`);
    const scope = await getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles);
    if (!scope || !scope.canAssignTasks) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the assigned Project Manager or Super Admin may reassign tasks.',
      });
    }
    if (Number(task.assigneeUserId) === Number(req.wsUser.id) && !scope.isSuperAdmin) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You cannot reassign a task personally assigned to you.',
      });
    }
    const { project } = scope;
    if (!(await isUserAssignedToProject(project, toUserId))) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=Target+user+must+be+assigned+to+this+project.`);
    }

    const fromUserId = task.assigneeUserId;
    let reassignmentRow = null;
    await sequelize.transaction(async (transaction) => {
      // Cancel obsolete reminders for previous assignee by resetting reminder flags
      await task.update({ assigneeUserId: toUserId, reminder24hSentAt: null, overdueAlertSentAt: null }, { transaction });
      reassignmentRow = await TaskReassignment.create({
        taskId: task.id,
        fromUserId: fromUserId || null,
        toUserId,
        reassignedBy: req.wsUser.id,
        reason,
      }, { transaction });
      await recalculateProjectTracking(task.projectId, {
        req,
        actorUserId: req.wsUser.id,
        reason: `Task ${task.taskCode} reassigned`,
        transaction,
      });
    });

    await recordAuditEvent({
      req,
      action: 'TASK_REASSIGNED',
      module: 'tasks',
      targetType: 'task',
      targetId: task.id,
      previousValue: { assigneeUserId: fromUserId },
      newValue: { assigneeUserId: toUserId },
      reason,
    }).catch(() => {});

    const notifyIds = Array.from(new Set([toUserId, ...(fromUserId && fromUserId !== toUserId ? [fromUserId] : [])]));
    const users = await User.findAll({ where: { id: notifyIds }, attributes: ['id', 'fullName', 'email'] });
    for (const u of users) {
      if (u.email) {
        await enqueueEmail({
          recipientEmail: u.email,
          recipientUserId: u.id,
          templateKey: 'task_reassigned',
          vars: {
            recipientName: u.fullName,
            taskCode: task.taskCode,
            title: task.title,
            roleNote: u.id === toUserId ? 'You are the new assignee.' : 'This task has been reassigned from you.',
            reason,
            taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
            timestampIst: formatIstTimestamp(new Date()),
          },
          relatedType: 'task',
          relatedId: task.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `task_reassigned_${reassignmentRow?.id || Date.now()}_${u.id}`,
        }).catch(() => {});
      }
      await notifyTaskInApp({
        userId: u.id,
        senderUserId: req.wsUser.id,
        title: `Task Reassigned: ${task.taskCode}`,
        message: `${task.title} — ${u.id === toUserId ? 'Assigned to you' : 'Reassigned'}. Reason: ${reason}`,
        taskId: task.id,
        dedupeKey: `task_reassigned_${reassignmentRow?.id || Date.now()}_${u.id}`,
      });
    }

    res.redirect(`${basePath}/work/tasks/${task.id}?notice=Task+reassigned+and+audited.`);
  } catch (error) {
    next(error);
  }
};

exports.submitTaskWork = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.redirect(`${basePath}/work/tasks?error=Task+not+found.`);

    const canSubmit = Boolean(task.assigneeUserId && Number(task.assigneeUserId) === Number(req.wsUser.id));
    if (!canSubmit) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the assigned task owner may submit deliverables for review. Reviewers and managers cannot submit work on behalf of an assignee.',
      });
    }

    const taskProj = await Project.findByPk(task.projectId, { attributes: ['id', 'projectManagerId', 'category'] });
    const isPmTask = Boolean(taskProj?.projectManagerId && Number(task.assigneeUserId) === Number(taskProj.projectManagerId));
    let effectiveReviewerId = task.reviewerUserId;
    if (isPmTask && (!effectiveReviewerId || Number(effectiveReviewerId) === Number(task.assigneeUserId))) {
      effectiveReviewerId = await resolveIndependentSuperAdminId(task.assigneeUserId);
      if (!effectiveReviewerId) {
        return res.status(400).render('error', {
          title: 'Independent Reviewer Missing',
          statusCode: 400,
          message: 'No independent Super Admin reviewer is available for this PM task.',
        });
      }
    }

    if (['Approved', 'Completed', 'Cancelled'].includes(task.status)) {
      return res.status(400).render('error', {
        title: 'Submission Not Allowed',
        statusCode: 400,
        message: `Cannot submit work for a task with status "${task.status}".`,
      });
    }

    const wasRevision = task.status === 'Revision Required';
    const submissionUrl = String(req.body.submissionUrl || '').trim().slice(0, 500) || null;
    const githubRepoUrl = String(req.body.githubRepoUrl || '').trim().slice(0, 500) || null;
    const prUrl = String(req.body.prUrl || '').trim().slice(0, 500) || null;
    const submissionNotes = String(req.body.submissionNotes || '').trim().slice(0, 500) || null;
    const uploadedFile = req.uploadedDeliverable || null;

    const isValidHttpUrl = (val) => {
      try {
        const u = new URL(val);
        return (u.protocol === 'http:' || u.protocol === 'https:') && Boolean(u.hostname) && u.hostname.includes('.');
      } catch (_) {
        return false;
      }
    };
    const renderValidationError = (msg) => res.status(400).render('error', {
      title: 'Submission Evidence Required',
      statusCode: 400,
      message: msg,
    });

    if (githubRepoUrl && !isValidHttpUrl(githubRepoUrl)) {
      return renderValidationError('Invalid GitHub Repository URL. Provide a complete http:// or https:// URL.');
    }
    if (prUrl && !isValidHttpUrl(prUrl)) {
      return renderValidationError('Invalid Pull Request URL. Provide a complete http:// or https:// URL.');
    }
    if (submissionUrl && !isValidHttpUrl(submissionUrl)) {
      return renderValidationError('Invalid Feature Branch / Demo URL. Provide a complete http:// or https:// URL.');
    }

    const hasEvidence = Boolean(uploadedFile || prUrl || githubRepoUrl || submissionUrl);
    if (!hasEvidence) {
      return renderValidationError(
        'Deliverable evidence is required before submitting for review. Attach a permitted file or provide a valid GitHub/PR/Demo URL (submission notes alone are not accepted).'
      );
    }

    const softwareCategories = ['Software Development', 'Web Development', 'AI/ML', 'Mobile App', 'API / Backend'];
    const isCodeTask = softwareCategories.includes(taskProj?.category || '');
    const explicitlyRequiresPr = /\bpull request\b|\bpr url\b|\bgithub pr\b/i.test(`${task.title || ''} ${task.instructions || ''} ${task.acceptanceCriteria || ''}`);
    if (explicitlyRequiresPr && !prUrl) {
      return renderValidationError('This task requires a valid Pull Request URL (prUrl) as submission evidence.');
    }
    if (isCodeTask && !uploadedFile && !prUrl && !githubRepoUrl) {
      return renderValidationError('Software/code tasks require a valid GitHub Repository URL, Pull Request URL, or permitted file attachment.');
    }
    const docCategories = ['Documentation', 'Research', 'Content', 'Report', 'Compliance'];
    const isDocTask = docCategories.includes(taskProj?.category || '')
      || (!isCodeTask && /\b(document|documentation|report|srs|brd|proposal|whitepaper|pdf|docx|ppt|presentation)\b/i.test(task.title || ''));
    if (isDocTask && !uploadedFile) {
      return renderValidationError('Document and report tasks require a permitted file attachment (PDF, DOC/DOCX, PPT/PPTX, etc.). Links alone are not accepted.');
    }

    await task.update({
      submissionUrl: submissionUrl || task.submissionUrl,
      githubRepoUrl: githubRepoUrl || task.githubRepoUrl,
      prUrl: prUrl || task.prUrl,
      status: 'Under Review',
      ...(effectiveReviewerId && effectiveReviewerId !== task.reviewerUserId ? { reviewerUserId: effectiveReviewerId } : {}),
    });

    if (uploadedFile || prUrl || githubRepoUrl || submissionUrl) {
      const ext = uploadedFile ? (uploadedFile.fileName.split('.').pop() || '').toLowerCase() : '';
      let deliverableType = 'GitHub Link';
      if (uploadedFile) {
        if (ext === 'pdf') deliverableType = 'PDF';
        else if (ext === 'ppt' || ext === 'pptx') deliverableType = 'PPT';
        else if (ext === 'zip') deliverableType = 'ZIP';
        else deliverableType = 'Project Report';
      } else if (!prUrl && !githubRepoUrl && submissionUrl) {
        deliverableType = 'Deployment Link';
      }
      await ProjectDeliverable.create({
        projectId: task.projectId,
        taskId: task.id,
        submittedBy: req.wsUser.id,
        title: `${task.taskCode}${wasRevision ? ' (Resubmission)' : ''}: ${task.title}`.slice(0, 180),
        deliverableType,
        externalUrl: prUrl || githubRepoUrl || submissionUrl || null,
        fileName: uploadedFile ? uploadedFile.fileName : null,
        storageKey: uploadedFile ? uploadedFile.storageKey : null,
        mimeType: uploadedFile ? uploadedFile.mimeType : null,
        fileSize: uploadedFile ? uploadedFile.fileSize : null,
        status: 'Submitted',
        reviewNote: submissionNotes,
      });
    }

    await recalculateProjectTracking(task.projectId, {
      req,
      actorUserId: req.wsUser.id,
      reason: `Task ${task.taskCode} ${wasRevision ? 'resubmitted' : 'submitted'} for review`,
    });

    const subAudit = await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: wasRevision ? 'TASK_RESUBMITTED_FOR_REVIEW' : 'TASK_SUBMITTED_FOR_REVIEW',
      module: 'tasks',
      targetType: 'task',
      targetId: task.id,
      newValue: { taskCode: task.taskCode, status: 'Under Review', hasFile: Boolean(uploadedFile), prUrl },
    });
    const subEvtKey = subAudit?.id || `${task.id}_${Date.now()}`;

    // Notify PM + Designated Reviewer + Submitter Confirmation
    const reviewerAndPmIds = Array.from(new Set([
      effectiveReviewerId,
      taskProj?.projectManagerId,
    ].map((v) => Number(v)).filter((v) => v && v !== Number(req.wsUser.id))));
    const recipientIds = Array.from(new Set([req.wsUser.id, ...reviewerAndPmIds]));
    const users = await User.findAll({ where: { id: recipientIds }, attributes: ['id', 'fullName', 'email'] });
    for (const u of users) {
      const isSubmitterSelf = Number(u.id) === Number(req.wsUser.id);
      if (u.email) {
        await enqueueEmail({
          recipientEmail: u.email,
          recipientUserId: u.id,
          templateKey: 'task_submission',
          vars: {
            recipientName: u.fullName,
            taskCode: task.taskCode,
            title: task.title,
            status: wasRevision ? 'Resubmitted (Under Review)' : 'Under Review',
            feedback: !isSubmitterSelf
              ? `${wasRevision ? 'Resubmitted' : 'Submitted'} by ${req.wsUser.fullName} for review.${submissionNotes ? ` Notes: ${submissionNotes}` : ''}`
              : 'Your submission has been received and queued for review.',
            taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
            timestampIst: formatIstTimestamp(new Date()),
          },
          relatedType: 'task',
          relatedId: task.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `task_sub_${subEvtKey}_${u.id}`,
        }).catch(() => {});
      }
      if (!isSubmitterSelf) {
        const notifTitle = `${wasRevision ? 'Task Resubmitted' : 'Review Requested'}: ${task.taskCode}`;
        const existingUnread = await Notification.findOne({
          where: {
            userId: u.id,
            linkPath: `/work/tasks/${task.id}`,
            title: notifTitle,
            isRead: false,
          },
        });
        if (!existingUnread) {
          await notifyTaskInApp({
            userId: u.id,
            senderUserId: req.wsUser.id,
            title: notifTitle,
            message: `${req.wsUser.fullName} ${wasRevision ? 'resubmitted' : 'submitted'} "${task.title}" for review.`,
            taskId: task.id,
          });
        }
      }
    }

    res.redirect(`${basePath}/work/tasks/${task.id}?notice=Work+submitted+for+review.`);
  } catch (error) {
    next(error);
  }
};

const canUserAccessTask = async (req, task) => {
  if (!task) return false;
  const scope = await getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles);
  const isSuperAdmin = hasAnyRole(req, 'super_admin');
  const isHrPersonalOnly = hasAnyRole(req, 'hr') && !hasAnyRole(req, 'super_admin', 'project_manager');
  const isAssignee = Number(task.assigneeUserId) === Number(req.wsUser.id);
  const isExplicitReviewer = Number(task.reviewerUserId) === Number(req.wsUser.id);
  if (isHrPersonalOnly) {
    return isAssignee || isExplicitReviewer;
  }
  const isTeamLeadForTask = Boolean(scope && scope.isTeamLeadInProject && (
    (task.teamId && scope.ledTeamIds.includes(Number(task.teamId)))
    || (task.teamLeadUserId && Number(task.teamLeadUserId) === Number(req.wsUser.id))
    || Number(scope.project.teamLeadId) === Number(req.wsUser.id)
  ));
  const isTeamMemberForTask = Boolean(scope && task.teamId && scope.memberTeamIds.includes(Number(task.teamId)));
  return isSuperAdmin
    || Boolean(scope && scope.isAssignedPm)
    || isTeamLeadForTask
    || isTeamMemberForTask
    || isAssignee
    || isExplicitReviewer;
};

exports.addChecklistItem = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const label = String(req.body.label || '').trim().slice(0, 200);
  if (!label) return res.redirect(`${basePath}/work/tasks/${req.params.id}?error=Checklist+label+required.`);
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Task not found.' });
    if (!(await canUserAccessTask(req, task))) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to modify this task checklist.' });
    }
    await TaskChecklist.create({ taskId: task.id, label, isCompleted: false });
    res.redirect(`${basePath}/work/tasks/${task.id}`);
  } catch (error) {
    next(error);
  }
};

exports.toggleChecklistItem = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Task not found.' });
    if (!(await canUserAccessTask(req, task))) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to toggle this task checklist.' });
    }
    const item = await TaskChecklist.findByPk(req.params.itemId);
    if (item && String(item.taskId) === String(task.id)) {
      await item.update({ isCompleted: !item.isCompleted });
    }
    res.redirect(`${basePath}/work/tasks/${task.id}`);
  } catch (error) {
    next(error);
  }
};

exports.addTaskComment = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) return res.redirect(`${basePath}/work/tasks/${req.params.id}?error=Comment+cannot+be+empty.`);
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Task not found.' });
    if (!(await canUserAccessTask(req, task))) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to comment on this task.' });
    }
    const comment = await TaskComment.create({
      taskId: task.id,
      authorUserId: req.wsUser.id,
      body,
      createdAt: new Date(),
    });
    const taskProj = await Project.findByPk(task.projectId, { attributes: ['id', 'projectManagerId', 'teamLeadId', 'teamId'] });
    const participantIds = new Set([
      task.assigneeUserId,
      task.reviewerUserId,
      task.teamLeadUserId,
      taskProj?.projectManagerId,
    ].map((v) => Number(v)).filter((v) => v && v !== Number(req.wsUser.id)));

    const mentionMatches = Array.from(body.matchAll(/@([a-zA-Z0-9._-]{2,64})/g)).map((m) => m[1].toLowerCase());
    const mentionedSet = new Set();
    if (mentionMatches.length && taskProj) {
      const candidateUsers = await User.findAll({
        where: { username: { [Op.in]: mentionMatches }, status: 'active' },
        attributes: ['id', 'username'],
      });
      for (const cu of candidateUsers) {
        if (Number(cu.id) === Number(req.wsUser.id)) continue;
        if (participantIds.has(Number(cu.id)) || (await isUserAssignedToProject(taskProj, cu.id))) {
          mentionedSet.add(Number(cu.id));
          participantIds.add(Number(cu.id));
        }
      }
    }

    const notifyList = Array.from(participantIds);
    if (notifyList.length) {
      const participants = await User.findAll({ where: { id: notifyList }, attributes: ['id', 'fullName', 'email'] });
      for (const p of participants) {
        const isMentioned = mentionedSet.has(Number(p.id));
        if (p.email) {
          await enqueueEmail({
            recipientEmail: p.email,
            recipientUserId: p.id,
            templateKey: 'task_updated',
            vars: {
              recipientName: p.fullName,
              taskCode: task.taskCode,
              title: task.title,
              status: isMentioned ? `Mentioned by ${req.wsUser.fullName}` : `New Comment by ${req.wsUser.fullName}`,
              priority: task.priority,
              dueDate: task.dueDate || 'TBD',
              taskUrl: `${getWorkspaceBaseUrl()}/work/tasks/${task.id}`,
              timestampIst: formatIstTimestamp(new Date()),
            },
            relatedType: 'task',
            relatedId: task.id,
            triggeredBy: req.wsUser.id,
            idempotencyKey: `task_cmt_${comment.id}_${p.id}`,
          }).catch(() => {});
        }
        await notifyTaskInApp({
          userId: p.id,
          senderUserId: req.wsUser.id,
          title: isMentioned ? `Mentioned in ${task.taskCode}` : `New Comment on ${task.taskCode}`,
          message: `${req.wsUser.fullName} on "${task.title}": ${body.slice(0, 140)}`,
          taskId: task.id,
          dedupeKey: `task_cmt_${comment.id}_${p.id}`,
        });
      }
    }
    res.redirect(`${basePath}/work/tasks/${task.id}?notice=Comment+added.`);
  } catch (error) {
    next(error);
  }
};

// ==================== PHASE 3: TASK REFERENCE MATERIALS (SEPARATE FROM DELIVERABLES) ====================
exports.addTaskReferenceMaterial = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const task = await Task.findByPk(req.params.id);
    if (!task) return res.redirect(`${basePath}/work/tasks?error=Task+not+found.`);
    const scope = await getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles);
    if (!scope || (!scope.isSuperAdmin && !scope.isAssignedPm)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager or Super Admin may attach task reference materials.' });
    }
    const { TaskReferenceMaterial } = require('../models');
    const title = String(req.body.title || '').trim().slice(0, 180);
    const allowedTypes = ['file', 'github_link', 'api_doc', 'figma_link', 'reference_url'];
    const materialType = allowedTypes.includes(req.body.materialType) ? req.body.materialType : 'reference_url';
    const externalUrl = String(req.body.externalUrl || '').trim().slice(0, 500) || null;
    const uploaded = req.uploadedDeliverable || null;

    if (!title) return res.redirect(`${basePath}/work/tasks/${task.id}?error=Reference+title+is+required.`);
    if (materialType === 'file' && !uploaded) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=Attach+a+valid+reference+file.`);
    }
    if (materialType !== 'file' && (!externalUrl || !isValidEvidenceHttpUrl(externalUrl))) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=Provide+a+valid+http(s)+reference+URL.`);
    }

    const ref = await TaskReferenceMaterial.create({
      taskId: task.id,
      projectId: task.projectId,
      title,
      materialType,
      externalUrl: materialType === 'file' ? null : externalUrl,
      fileName: uploaded ? uploaded.fileName : null,
      storageKey: uploaded ? uploaded.storageKey : null,
      mimeType: uploaded ? uploaded.mimeType : null,
      fileSize: uploaded ? uploaded.fileSize : null,
      uploadedBy: req.wsUser.id,
      createdAt: new Date(),
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TASK_REFERENCE_ADDED',
      module: 'tasks',
      targetType: 'task',
      targetId: task.id,
      newValue: { refId: ref.id, materialType, title },
    });

    res.redirect(`${basePath}/work/tasks/${task.id}?notice=Reference+material+attached.`);
  } catch (error) {
    next(error);
  }
};

exports.downloadTaskReferenceMaterial = async (req, res, next) => {
  try {
    const path = require('path');
    const fs = require('fs');
    const { TaskReferenceMaterial } = require('../models');
    const { DELIVERABLE_DIR } = require('../middleware/upload');
    const ref = await TaskReferenceMaterial.findByPk(req.params.refId);
    if (!ref || !ref.storageKey) return res.status(404).send('Reference file not found.');
    const task = await Task.findByPk(ref.taskId);
    if (!task) return res.status(404).send('Task not found.');
    const allowed = await canUserAccessTask(req, task);
    if (!allowed) return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to download this reference file.' });
    const filePath = path.join(DELIVERABLE_DIR, path.basename(ref.storageKey));
    if (!fs.existsSync(filePath)) return res.status(404).send('Reference file missing on storage.');
    return res.download(filePath, ref.fileName || 'reference');
  } catch (error) {
    next(error);
  }
};
