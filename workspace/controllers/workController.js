const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Employee,
  Department,
  Client,
  Team,
  TeamMember,
  Project,
  ProjectMember,
  ProjectMilestone,
  ProjectComment,
  ProjectRisk,
  ProjectOfficialDocument,
  ProjectDocumentGrant,
  ProjectDeliverable,
  ProjectConversation,
  ProjectConversationParticipant,
  Task,
  ApprovalRequest,
  Notification,
} = require('../models');
const {
  generateClientCode,
  generateTeamCode,
  generateProjectCode,
} = require('../services/idGenerator');
const { recordAuditEvent } = require('../services/auditService');
const { enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');
const {
  getUserProjectScope,
  canAccessOfficialDocument,
  getPmAuthorizedProjectAndMemberIds,
  getEligibleProjectStaffUsers,
  validateProjectStaffEligibility,
  isEligiblePrimaryTeamLeadRecord,
  validatePrimaryTeamLeadEligibility,
  resolveContextualProjectRoleLabel,
} = require('../services/projectScopeService');
const { computeTaskTrackingSummary, recalculateProjectTracking } = require('../services/projectTrackingService');
const { computeProjectHealth } = require('./superAdminController');

const PROJECT_CATEGORIES = [
  'Web Development',
  'Software Development',
  'AI/ML',
  'Data Analysis',
  'Data Science',
  'Cloud',
  'Mechanical Design',
  'CAD',
  'Research',
  'Client Work',
  'Internal Company Projects',
];

const PROJECT_STATUSES = [
  'Planning',
  'Not Started',
  'In Progress',
  'On Hold',
  'Under Review',
  'Completed',
  'Cancelled',
];

const MILESTONE_STATUSES = ['Pending', 'In Progress', 'Completed', 'Delayed'];

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

const getStaffByRole = async (roleSlugs) => User.findAll({
  where: { status: 'active' },
  include: [{
    model: Role,
    as: 'roles',
    where: { slug: { [Op.in]: roleSlugs } },
    required: true,
    through: { attributes: [] },
  }],
  attributes: ['id', 'fullName', 'username'],
  order: [['fullName', 'ASC']],
});

// ==================== CLIENTS ====================
exports.listClients = async (req, res, next) => {
  try {
    const isAdminOrHr = hasAnyRole(req, 'super_admin', 'hr');
    let clients = [];
    if (isAdminOrHr) {
      clients = await Client.findAll({ order: [['createdAt', 'DESC']] });
    } else {
      const { clientIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      clients = clientIds.length
        ? await Client.findAll({ where: { id: { [Op.in]: clientIds } }, order: [['createdAt', 'DESC']] })
        : [];
    }
    res.render('work/clients', {
      title: 'Client Management',
      clients,
      canCreateClient: isAdminOrHr,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createClient = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const companyName = String(req.body.companyName || '').trim().slice(0, 160);
  const contactName = String(req.body.contactName || '').trim().slice(0, 120);

  if (!companyName || !contactName) {
    return res.redirect(`${basePath}/work/clients?error=Company+name+and+contact+name+are+required.`);
  }

  try {
    const client = await sequelize.transaction(async (transaction) => {
      const clientCode = await generateClientCode(sequelize, transaction);
      return Client.create({
        clientCode,
        companyName,
        contactName,
        contactEmail: String(req.body.contactEmail || '').trim().toLowerCase().slice(0, 254) || null,
        contactPhone: String(req.body.contactPhone || '').trim().slice(0, 32) || null,
        industry: String(req.body.industry || '').trim().slice(0, 100) || null,
        notes: String(req.body.notes || '').trim().slice(0, 2000) || null,
        status: 'active',
        createdBy: req.wsUser.id,
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CLIENT_CREATED',
      targetType: 'client',
      targetId: client.id,
      details: { clientCode: client.clientCode },
    });

    res.redirect(`${basePath}/work/clients?notice=${encodeURIComponent(`Client ${client.clientCode} created.`)}`);
  } catch (error) {
    next(error);
  }
};

// ==================== TEAMS ====================
exports.listTeams = async (req, res, next) => {
  try {
    const canManageTeams = hasAnyRole(req, 'super_admin', 'hr', 'project_manager');
    const [teams, departments, managers, leads, mentors] = await Promise.all([
      Team.findAll({
        include: [
          { model: Department, as: 'department', attributes: ['id', 'name', 'code'] },
          { model: User, as: 'projectManager', attributes: ['id', 'fullName'] },
          { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
          { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
          { model: TeamMember, as: 'teamMemberships', attributes: ['id'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      canManageTeams ? getStaffByRole(['super_admin', 'project_manager']) : [],
      canManageTeams
        ? User.findAll({
            where: { status: 'active' },
            attributes: ['id', 'fullName', 'username'],
            include: [
              { model: Role, as: 'roles', attributes: ['slug'], through: { attributes: [] }, required: false },
              { model: Employee, as: 'employeeProfile', attributes: ['employeeCode', 'employmentStatus', 'approvalStatus'], required: true },
            ],
            order: [['fullName', 'ASC']],
          }).then((rows) => rows.filter((u) => isEligiblePrimaryTeamLeadRecord(u)))
        : [],
      canManageTeams ? getStaffByRole(['mentor']) : [],
    ]);

    res.render('work/teams', {
      title: 'Team Management',
      teams,
      departments,
      managers,
      leads,
      mentors,
      canManageTeams,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createTeam = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 120);
  if (!name) return res.redirect(`${basePath}/work/teams?error=Team+name+is+required.`);

  try {
    const requestedLeadId = req.body.teamLeadId ? Number(req.body.teamLeadId) : null;
    if (requestedLeadId) {
      const leadCheck = await validatePrimaryTeamLeadEligibility(requestedLeadId, { disallowProjectManager: false });
      if (!leadCheck.ok) {
        return res.status(leadCheck.statusCode).render('error', {
          title: leadCheck.statusCode === 403 ? 'Access Denied' : 'Invalid Team Lead',
          statusCode: leadCheck.statusCode,
          message: leadCheck.message,
        });
      }
    }
    const team = await sequelize.transaction(async (transaction) => {
      const teamCode = await generateTeamCode(sequelize, transaction);
      return Team.create({
        teamCode,
        name,
        departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
        projectManagerId: req.body.projectManagerId ? Number(req.body.projectManagerId) : null,
        teamLeadId: req.body.teamLeadId ? Number(req.body.teamLeadId) : null,
        mentorId: req.body.mentorId ? Number(req.body.mentorId) : null,
        capacity: Math.max(1, Math.min(200, Number(req.body.capacity) || 10)),
        status: 'active',
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TEAM_CREATED',
      targetType: 'team',
      targetId: team.id,
      details: { teamCode: team.teamCode },
    });

    res.redirect(`${basePath}/work/teams?notice=${encodeURIComponent(`Team ${team.teamCode} created.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.teamDetail = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const team = await Team.findByPk(req.params.id, {
      include: [
        { model: Department, as: 'department', attributes: ['id', 'name', 'code'] },
        { model: User, as: 'projectManager', attributes: ['id', 'fullName'] },
        { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
        { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
        {
          model: TeamMember,
          as: 'teamMemberships',
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'email', 'username'] }],
        },
      ],
    });
    if (!team) return res.redirect(`${basePath}/work/teams?error=Team+not+found.`);

    const canEditTeam = hasAnyRole(req, 'super_admin', 'hr', 'project_manager') || team.teamLeadId === req.wsUser.id;
    const allUsers = canEditTeam
      ? await User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] })
      : [];

    res.render('work/team-detail', {
      title: `${team.name} — Team`,
      team,
      allUsers,
      canEditTeam,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.addTeamMember = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const team = await Team.findByPk(req.params.id);
    if (!team) return res.redirect(`${basePath}/work/teams?error=Team+not+found.`);

    const canEdit = hasAnyRole(req, 'super_admin', 'project_manager');
    if (!canEdit) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You cannot modify this team.' });
    }

    const userId = Number(req.body.userId);
    const memberRole = String(req.body.memberRole || 'member').trim().slice(0, 40);
    if (!userId) return res.redirect(`${basePath}/work/teams/${team.id}?error=Select+a+user.`);

    await TeamMember.findOrCreate({
      where: { teamId: team.id, userId },
      defaults: { teamId: team.id, userId, memberRole },
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TEAM_MEMBER_ADDED',
      targetType: 'team',
      targetId: team.id,
      details: { userId, memberRole },
    });

    res.redirect(`${basePath}/work/teams/${team.id}?notice=Member+added+to+team.`);
  } catch (error) {
    next(error);
  }
};

// ==================== PROJECTS ====================
exports.listProjects = async (req, res, next) => {
  if (req.wsUser.roles.includes('super_admin')) {
    return res.redirect(`${req.baseUrl || ''}/admin/projects`);
  }
  try {
    const canManageProjects = hasAnyRole(req, 'super_admin');
    const canSeeClientSensitive = hasAnyRole(req, 'super_admin', 'hr', 'project_manager');
    const isAdminOrHr = hasAnyRole(req, 'super_admin', 'hr');

    let projectWhere = {};
    if (!isAdminOrHr) {
      const [memberRows, teamRows, ledTeams] = await Promise.all([
        ProjectMember.findAll({ where: { userId: req.wsUser.id }, attributes: ['projectId'] }),
        TeamMember.findAll({ where: { userId: req.wsUser.id }, attributes: ['teamId'] }),
        Team.findAll({ where: { teamLeadId: req.wsUser.id, status: 'active' }, attributes: ['projectId'] }),
      ]);
      const memberProjectIds = memberRows.map((r) => r.projectId);
      const userTeamIds = teamRows.map((r) => r.teamId);
      const scopedTeamProjectIds = ledTeams.map((t) => t.projectId).filter(Boolean);
      if (userTeamIds.length) {
        const joinedTeams = await Team.findAll({ where: { id: { [Op.in]: userTeamIds }, projectId: { [Op.ne]: null } }, attributes: ['projectId'] });
        joinedTeams.forEach((t) => { if (t.projectId) scopedTeamProjectIds.push(t.projectId); });
      }

      projectWhere = {
        [Op.or]: [
          { projectManagerId: req.wsUser.id },
          { teamLeadId: req.wsUser.id },
          ...(memberProjectIds.length ? [{ id: { [Op.in]: memberProjectIds } }] : []),
          ...(scopedTeamProjectIds.length ? [{ id: { [Op.in]: scopedTeamProjectIds } }] : []),
          ...(userTeamIds.length ? [{ teamId: { [Op.in]: userTeamIds } }] : []),
        ],
      };
    }

    const [projects, clients, teams, managers, leads] = await Promise.all([
      Project.findAll({
        where: projectWhere,
        include: [
          { model: Client, as: 'client', attributes: ['id', 'companyName', 'clientCode'] },
          { model: Team, as: 'team', attributes: ['id', 'name', 'teamCode'] },
          { model: User, as: 'projectManager', attributes: ['id', 'fullName'] },
          { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      canManageProjects ? Client.findAll({ where: { status: 'active' }, order: [['companyName', 'ASC']] }) : [],
      canManageProjects ? Team.findAll({ where: { status: 'active' }, order: [['name', 'ASC']] }) : [],
      canManageProjects ? getStaffByRole(['super_admin', 'project_manager']) : [],
      canManageProjects ? getStaffByRole(['team_lead', 'project_manager']) : [],
    ]);

    res.render('work/projects', {
      title: 'Projects',
      projects,
      clients,
      teams,
      managers,
      leads,
      categories: PROJECT_CATEGORIES,
      statuses: PROJECT_STATUSES,
      canManageProjects,
      canSeeClientSensitive,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createProject = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 160);
  if (!name) return res.redirect(`${basePath}/projects?error=Project+name+is+required.`);

  const projectScope = req.body.projectScope === 'Client' ? 'Client' : 'Internal';
  const budgetRaw = String(req.body.budgetAmount || '').trim();
  const budgetAmount = budgetRaw && !Number.isNaN(Number(budgetRaw)) ? Number(budgetRaw) : null;

  try {
    const requestedTeamLeadId = req.body.teamLeadId ? Number(req.body.teamLeadId) : null;
    if (requestedTeamLeadId) {
      const leadCheck = await validatePrimaryTeamLeadEligibility(requestedTeamLeadId, { disallowProjectManager: false });
      if (!leadCheck.ok) {
        return res.status(leadCheck.statusCode).render('error', {
          title: leadCheck.statusCode === 403 ? 'Access Denied' : 'Invalid Team Lead',
          statusCode: leadCheck.statusCode,
          message: leadCheck.message,
        });
      }
    }
    const project = await sequelize.transaction(async (transaction) => {
      const projectCode = await generateProjectCode(sequelize, transaction);
      return Project.create({
        projectCode,
        name,
        description: String(req.body.description || '').trim().slice(0, 4000) || null,
        objective: String(req.body.objective || '').trim().slice(0, 255) || null,
        category: String(req.body.category || 'Web Development').trim().slice(0, 80),
        projectScope,
        clientId: projectScope === 'Client' && req.body.clientId ? Number(req.body.clientId) : null,
        teamId: req.body.teamId ? Number(req.body.teamId) : null,
        projectManagerId: req.body.projectManagerId ? Number(req.body.projectManagerId) : req.wsUser.id,
        teamLeadId: req.body.teamLeadId ? Number(req.body.teamLeadId) : null,
        techStack: String(req.body.techStack || '').trim().slice(0, 255) || null,
        githubUrl: String(req.body.githubUrl || '').trim().slice(0, 255) || null,
        budgetAmount,
        startDate: req.body.startDate || null,
        targetDate: req.body.targetDate || null,
        status: PROJECT_STATUSES.includes(req.body.status) ? req.body.status : 'Planning',
        progressPercent: 0,
        createdBy: req.wsUser.id,
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_CREATED',
      targetType: 'project',
      targetId: project.id,
      details: { projectCode: project.projectCode, projectScope },
    });

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`Project ${project.projectCode} created.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.projectDetail = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  if (req.wsUser.roles.includes('super_admin')) {
    return res.redirect(`${basePath}/admin/projects/${req.params.id}`);
  }
  try {
    const project = await Project.findByPk(req.params.id, {
      include: [
        { model: Client, as: 'client' },
        { model: Team, as: 'team' },
        { model: User, as: 'projectManager', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'teamLead', attributes: ['id', 'fullName', 'email'] },
        {
          model: ProjectMember,
          as: 'projectMemberships',
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
        },
        { model: ProjectMilestone, as: 'milestones' },
        { model: Department, as: 'department', attributes: ['id', 'name', 'code'], required: false },
        {
          model: ProjectComment,
          as: 'comments',
          include: [{ model: User, as: 'author', attributes: ['id', 'fullName'] }],
        },
      ],
      order: [
        [{ model: ProjectMilestone, as: 'milestones' }, 'dueDate', 'ASC'],
        [{ model: ProjectComment, as: 'comments' }, 'createdAt', 'DESC'],
      ],
    });

    if (!project) return res.redirect(`${basePath}/projects?error=Project+not+found.`);

    const scope = await getUserProjectScope(req.wsUser.id, project.id, req.wsUser.roles);
    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    if (!isSuperAdmin && (!scope || !scope.canViewProject)) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You are not assigned to this project.',
      });
    }

    const canManageProject = Boolean(scope && scope.canManageMembers);
    const canSeeClientSensitive = isSuperAdmin || Boolean(scope && scope.isAssignedPm);
    const existingMemberIds = (project.projectMemberships || []).map((pm) => pm.userId);
    const [eligibleStaff, projectTeams, projectTasks, raidItems, rawDocs, deliverables, scopeRequests, superAdmins] = await Promise.all([
      canManageProject
        ? getEligibleProjectStaffUsers(project, existingMemberIds)
        : Promise.resolve({ eligibleProjectMembers: [], eligibleTeamLeads: [], eligibleTeamMembers: [] }),
      Team.findAll({
        where: { projectId: project.id, status: 'active' },
        include: [
          { model: User, as: 'teamLead', attributes: ['id', 'fullName', 'username'] },
          { model: TeamMember, as: 'teamMemberships', include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }] },
        ],
        order: [['id', 'ASC']],
      }),
      Task.findAll({
        where: { projectId: project.id },
        include: [
          { model: User, as: 'assignee', attributes: ['id', 'fullName'] },
          { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
        ],
        order: [['id', 'DESC']],
      }),
      ProjectRisk.findAll({
        where: { projectId: project.id },
        include: [{ model: User, as: 'owner', attributes: ['id', 'fullName'] }],
        order: [['id', 'DESC']],
      }),
      ProjectOfficialDocument.findAll({
        where: { projectId: project.id },
        include: [
          { model: User, as: 'uploader', attributes: ['id', 'fullName'] },
          { model: Team, as: 'team', attributes: ['id', 'name'] },
          { model: ProjectDocumentGrant, as: 'grants', include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      ProjectDeliverable.findAll({
        where: { projectId: project.id },
        include: [
          { model: User, as: 'submitter', attributes: ['id', 'fullName'] },
          { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
          { model: Task, as: 'task', attributes: ['id', 'title', 'taskCode'] },
        ],
        order: [['createdAt', 'DESC']],
      }),
      ApprovalRequest.findAll({
        where: { projectId: project.id },
        include: [{ model: User, as: 'requester', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
      }),
      canManageProject ? getStaffByRole(['super_admin']) : [],
    ]);

    const officialDocs = [];
    for (const d of rawDocs) {
      if (await canAccessOfficialDocument(req.wsUser.id, d, req.wsUser.roles)) {
        officialDocs.push(d);
      }
    }

    const trackingSummary = computeTaskTrackingSummary(projectTasks);
    const projectHealth = computeProjectHealth(project, project.milestones || [], projectTasks);
    const canViewTaskMap = {};
    const uid = Number(req.wsUser.id);
    for (const t of projectTasks) {
      const isAssignee = Number(t.assigneeUserId) === uid;
      const isReviewer = Number(t.reviewerUserId) === uid;
      const isTeamLeadForTask = Boolean(scope && scope.isTeamLeadInProject && (
        (t.teamId && scope.ledTeamIds.includes(Number(t.teamId)))
        || (t.teamLeadUserId && Number(t.teamLeadUserId) === uid)
        || Number(project.teamLeadId) === uid
      ));
      const isTeamMemberForTask = Boolean(scope && t.teamId && scope.memberTeamIds.includes(Number(t.teamId)));
      canViewTaskMap[t.id] = Boolean(
        isSuperAdmin || (scope && scope.isAssignedPm) || isTeamLeadForTask || isTeamMemberForTask || isAssignee || isReviewer
      );
    }

    res.render('work/project-detail', {
      title: `${project.projectCode} — ${project.name}`,
      project,
      projectScopeInfo: scope,
      contextualRoleLabel: resolveContextualProjectRoleLabel(scope, req.wsUser.roles),
      trackingSummary,
      projectHealth,
      canViewTaskMap,
      documentCategories: [
        'Project Brief',
        'SRS',
        'BRD',
        'Technical Architecture',
        'API Documentation',
        'Database Schema',
        'UI/UX Designs',
        'Reference Materials',
        'Other Project Documents',
      ],
      allUsers: eligibleStaff.eligibleTeamMembers,
      eligibleProjectMembers: eligibleStaff.eligibleProjectMembers,
      eligibleTeamLeads: eligibleStaff.eligibleTeamLeads,
      eligibleTeamMembers: eligibleStaff.eligibleTeamMembers,
      superAdmins,
      projectTeams,
      projectTasks,
      raidItems,
      officialDocs,
      deliverables,
      scopeRequests,
      statuses: PROJECT_STATUSES,
      milestoneStatuses: MILESTONE_STATUSES,
      canManageProject,
      canSeeClientSensitive,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.updateProjectBrief = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageMembers) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager or Super Admin may update the Project Brief.' });
    }
    const { project } = scope;
    await project.update({
      description: String(req.body.description || '').trim().slice(0, 4000) || null,
      objective: String(req.body.objective || '').trim().slice(0, 255) || null,
      scopeExclusions: String(req.body.scopeExclusions || '').trim().slice(0, 4000) || null,
      functionalRequirements: String(req.body.functionalRequirements || '').trim().slice(0, 4000) || null,
      nonFunctionalRequirements: String(req.body.nonFunctionalRequirements || '').trim().slice(0, 4000) || null,
      expectedDeliverables: String(req.body.expectedDeliverables || '').trim().slice(0, 4000) || null,
      acceptanceCriteria: String(req.body.acceptanceCriteria || '').trim().slice(0, 4000) || null,
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_BRIEF_UPDATED',
      module: 'projects',
      targetType: 'project',
      targetId: project.id,
    });
    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent('Project Brief & context updated.')}`);
  } catch (error) {
    next(error);
  }
};

exports.updateProjectProgress = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const project = await Project.findByPk(req.params.id);
    if (!project) return res.redirect(`${basePath}/projects?error=Project+not+found.`);

    const scope = await getUserProjectScope(req.wsUser.id, project.id, req.wsUser.roles);
    if (!scope || !scope.canManageMembers) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may manage project lifecycle.' });
    }

    const actionType = String(req.body.actionType || '').trim().toLowerCase();
    const prevStatus = project.status;

    if (actionType === 'hold') {
      if (prevStatus === 'Closed') {
        return res.status(400).render('error', { title: 'Invalid Lifecycle Action', statusCode: 400, message: 'A closed/cancelled project cannot be placed on hold.' });
      }
      if (prevStatus !== 'On Hold') {
        await project.update({ status: 'On Hold' });
        await recordAuditEvent({
          req,
          actorUserId: req.wsUser.id,
          action: 'PROJECT_LIFECYCLE_HOLD',
          module: 'projects',
          targetType: 'project',
          targetId: project.id,
          previousValue: { status: prevStatus },
          newValue: { status: 'On Hold' },
        });
      }
      return res.redirect(`${basePath}/projects/${project.id}?notice=Project+placed+On+Hold.`);
    }

    if (actionType === 'resume') {
      const resumed = await recalculateProjectTracking(project.id, {
        req,
        actorUserId: req.wsUser.id,
        forceResume: true,
        reason: 'Project resumed by PM',
      });
      return res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`Project resumed (${resumed ? resumed.nextStatus : project.status}).`)}`);
    }

    if (actionType === 'close') {
      if (prevStatus !== 'Closed') {
        await project.update({ status: 'Closed' });
        await recordAuditEvent({
          req,
          actorUserId: req.wsUser.id,
          action: 'PROJECT_LIFECYCLE_CLOSED',
          module: 'projects',
          targetType: 'project',
          targetId: project.id,
          previousValue: { status: prevStatus },
          newValue: { status: 'Closed' },
        });
      }
      return res.redirect(`${basePath}/projects/${project.id}?notice=Project+marked+Closed.`);
    }

    return res.status(400).render('error', {
      title: 'Automatic Tracking Enabled',
      statusCode: 400,
      message: 'Project progress and active status are calculated automatically from tasks. Use Hold, Resume, or Close for explicit lifecycle exceptions.',
    });
  } catch (error) {
    next(error);
  }
};

exports.addProjectMember = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const project = await Project.findByPk(req.params.id);
    if (!project) return res.redirect(`${basePath}/projects?error=Project+not+found.`);

    const scope = await getUserProjectScope(req.wsUser.id, project.id, req.wsUser.roles);
    if (!scope || !scope.canManageMembers) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may add project members.' });
    }

    const userId = Number(req.body.userId);
    const roleInProject = String(req.body.roleInProject || 'Contributor').trim().slice(0, 60);
    if (!userId) return res.redirect(`${basePath}/projects/${project.id}?error=Select+a+user.`);

    const check = await validateProjectStaffEligibility(userId, { project, requireNotProjectMember: true });
    if (!check.ok) {
      return res.status(check.statusCode).render('error', {
        title: check.statusCode === 403 ? 'Access Denied' : 'Invalid Project Member',
        statusCode: check.statusCode,
        message: check.message,
      });
    }

    const crossDeptApproved = req.body.crossDepartmentOverride === 'on' || req.body.allowCrossDepartment === '1';
    if (check.isCrossDepartment && !crossDeptApproved) {
      return res.status(403).render('error', {
        title: 'Cross-Department Override Required',
        statusCode: 403,
        message: 'Selected user belongs to a different department than this project. Confirm cross-department selection to proceed.',
      });
    }

    await sequelize.transaction(async (transaction) => {
      const existing = await ProjectMember.findOne({
        where: { projectId: project.id, userId },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (existing) {
        const err = new Error('This user is already an active member of this project.');
        err.status = 409;
        throw err;
      }
      await ProjectMember.create({ projectId: project.id, userId, roleInProject }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: check.isCrossDepartment ? 'PROJECT_MEMBER_CROSS_DEPT_ADDED' : 'PROJECT_MEMBER_ADDED',
      targetType: 'project',
      targetId: project.id,
      details: {
        userId,
        roleInProject,
        isCrossDepartment: check.isCrossDepartment,
        projectDepartmentId: project.departmentId || null,
        userDepartmentId: check.userDeptId || null,
      },
    });

    res.redirect(`${basePath}/projects/${project.id}?notice=Project+member+added.`);
  } catch (error) {
    if (error.status === 409 || error.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).render('error', {
        title: 'Duplicate Project Member',
        statusCode: 409,
        message: 'This user is already an active member of this project.',
      });
    }
    next(error);
  }
};

exports.addMilestone = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const project = await Project.findByPk(req.params.id);
    if (!project) return res.redirect(`${basePath}/projects?error=Project+not+found.`);

    const scope = await getUserProjectScope(req.wsUser.id, project.id, req.wsUser.roles);
    if (!scope || !scope.canManageMembers) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may add project members.' });
    }

    const title = String(req.body.title || '').trim().slice(0, 160);
    if (!title) return res.redirect(`${basePath}/projects/${project.id}?error=Milestone+title+is+required.`);

    await ProjectMilestone.create({
      projectId: project.id,
      title,
      description: String(req.body.description || '').trim().slice(0, 500) || null,
      dueDate: req.body.dueDate || null,
      status: 'Pending',
    });
    await recalculateProjectTracking(project.id, {
      req,
      actorUserId: req.wsUser.id,
      reason: `Milestone "${title}" added`,
    });

    res.redirect(`${basePath}/projects/${project.id}?notice=Milestone+added.`);
  } catch (error) {
    next(error);
  }
};

exports.updateMilestoneStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const milestone = await ProjectMilestone.findByPk(req.params.milestoneId);
    if (!milestone || String(milestone.projectId) !== String(req.params.id)) {
      return res.redirect(`${basePath}/projects/${req.params.id}?error=Milestone+not+found.`);
    }
    const project = await Project.findByPk(milestone.projectId);
    const canEdit = hasAnyRole(req, 'super_admin', 'project_manager') || (project && project.teamLeadId === req.wsUser.id);
    if (!canEdit) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Insufficient permissions.' });
    }

    const status = MILESTONE_STATUSES.includes(req.body.status) ? req.body.status : milestone.status;
    await milestone.update({
      status,
      completedAt: status === 'Completed' ? new Date() : null,
    });
    await recalculateProjectTracking(milestone.projectId, {
      req,
      actorUserId: req.wsUser.id,
      reason: `Milestone "${milestone.title}" -> ${status}`,
    });

    res.redirect(`${basePath}/projects/${milestone.projectId}?notice=Milestone+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.addProjectComment = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const body = String(req.body.body || '').trim().slice(0, 2000);
  if (!body) return res.redirect(`${basePath}/projects/${req.params.id}?error=Comment+cannot+be+empty.`);

  try {
    const project = await Project.findByPk(req.params.id);
    if (!project) return res.redirect(`${basePath}/projects?error=Project+not+found.`);

    await ProjectComment.create({
      projectId: project.id,
      authorUserId: req.wsUser.id,
      body,
      createdAt: new Date(),
    });

    res.redirect(`${basePath}/projects/${project.id}?notice=Comment+posted.`);
  } catch (error) {
    next(error);
  }
};

// ==================== PM PROJECT TEAMS, TEAM LEADS & SCOPED MEMBER MANAGEMENT ====================
exports.createProjectTeam = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageTeams) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may create project teams.' });
    }
    const { project } = scope;
    const name = String(req.body.name || '').trim().slice(0, 120);
    const description = String(req.body.description || '').trim().slice(0, 500) || null;
    const teamLeadId = req.body.teamLeadId ? Number(req.body.teamLeadId) : null;
    if (!name) return res.redirect(`${basePath}/projects/${project.id}?error=Team+name+is+required.`);

    let leadUser = null;
    if (teamLeadId) {
      const check = await validatePrimaryTeamLeadEligibility(teamLeadId, { project, disallowProjectManager: true });
      if (!check.ok) {
        return res.status(check.statusCode).render('error', {
          title: check.statusCode === 403 ? 'Access Denied' : 'Invalid Team Lead',
          statusCode: check.statusCode,
          message: check.message,
        });
      }
      leadUser = check.user;
    }

    const team = await sequelize.transaction(async (transaction) => {
      const teamCode = await generateTeamCode(sequelize, transaction);
      const created = await Team.create({
        teamCode,
        name,
        description,
        projectId: project.id,
        projectManagerId: project.projectManagerId || req.wsUser.id,
        teamLeadId: leadUser ? leadUser.id : null,
        appointedBy: leadUser ? req.wsUser.id : null,
        appointedAt: leadUser ? new Date() : null,
        status: 'active',
      }, { transaction });

      if (leadUser) {
        await ProjectMember.findOrCreate({
          where: { projectId: project.id, userId: leadUser.id },
          defaults: { projectId: project.id, userId: leadUser.id, roleInProject: 'Team Lead' },
          transaction,
        });
        await TeamMember.findOrCreate({
          where: { teamId: created.id, userId: leadUser.id },
          defaults: { teamId: created.id, userId: leadUser.id, roleInTeam: 'Primary Team Lead' },
          transaction,
        });
      }

      await ProjectConversation.create({
        projectId: project.id,
        teamId: created.id,
        conversationType: 'team_chat',
        title: `${created.name} — Team Chat`,
        createdBy: req.wsUser.id,
      }, { transaction });

      return created;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_TEAM_CREATED',
      module: 'projects',
      targetType: 'team',
      targetId: team.id,
      newValue: { projectId: project.id, name: team.name, teamLeadId: team.teamLeadId },
    });

    if (leadUser) {
      await Notification.create({
        userId: leadUser.id,
        senderUserId: req.wsUser.id,
        title: `Appointed Team Lead: ${team.name}`,
        message: `You were appointed Primary Team Lead for ${team.name} in ${project.projectCode} — ${project.name}.`,
        linkPath: `/projects/${project.id}`,
        notificationType: 'system',
        priority: 'Normal',
        deliveryStatus: 'InApp',
      }).catch(() => {});
      if (leadUser.email) {
        await enqueueEmail({
          recipientEmail: leadUser.email,
          recipientUserId: leadUser.id,
          templateKey: 'team_lead_appointed',
          vars: {
            recipientName: leadUser.fullName,
            roleNote: 'You have been appointed Primary Team Lead',
            teamName: team.name,
            projectCode: project.projectCode,
            projectName: project.name,
            appointedBy: req.wsUser.fullName,
            targetDate: project.targetDate || 'TBD',
            projectUrl: `${getWorkspaceBaseUrl()}/projects/${project.id}`,
          },
          relatedType: 'team',
          relatedId: team.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`Team ${team.name} created.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.appointTeamLead = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageTeams) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may appoint or replace Team Leads.' });
    }
    const { project } = scope;
    const team = await Team.findOne({ where: { id: req.params.teamId, projectId: project.id } });
    if (!team) return res.redirect(`${basePath}/projects/${project.id}?error=Team+not+found+in+this+project.`);

    const newLeadId = Number(req.body.teamLeadId);
    if (!newLeadId) return res.redirect(`${basePath}/projects/${project.id}?error=Select+an+active+Team+Lead.`);
    const leadCheck = await validatePrimaryTeamLeadEligibility(newLeadId, { project, disallowProjectManager: true });
    if (!leadCheck.ok) {
      return res.status(leadCheck.statusCode).render('error', {
        title: leadCheck.statusCode === 403 ? 'Access Denied' : 'Invalid Team Lead',
        statusCode: leadCheck.statusCode,
        message: leadCheck.message,
      });
    }
    const newLead = leadCheck.user;

    const prevLeadId = team.teamLeadId;
    await sequelize.transaction(async (transaction) => {
      await team.update({
        teamLeadId: newLead.id,
        appointedBy: req.wsUser.id,
        appointedAt: new Date(),
      }, { transaction });
      await ProjectMember.findOrCreate({
        where: { projectId: project.id, userId: newLead.id },
        defaults: { projectId: project.id, userId: newLead.id, roleInProject: 'Team Lead' },
        transaction,
      });
      await TeamMember.findOrCreate({
        where: { teamId: team.id, userId: newLead.id },
        defaults: { teamId: team.id, userId: newLead.id, roleInTeam: 'Primary Team Lead' },
        transaction,
      });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TEAM_LEAD_APPOINTED',
      module: 'projects',
      targetType: 'team',
      targetId: team.id,
      previousValue: { teamLeadId: prevLeadId },
      newValue: { teamLeadId: newLead.id, projectId: project.id },
    });

    const notifyTargets = [{ user: newLead, isNew: true }];
    if (prevLeadId && prevLeadId !== newLead.id) {
      const prevUser = await User.findByPk(prevLeadId, { attributes: ['id', 'fullName', 'email'] });
      if (prevUser) notifyTargets.push({ user: prevUser, isNew: false });
    }
    for (const item of notifyTargets) {
      await Notification.create({
        userId: item.user.id,
        senderUserId: req.wsUser.id,
        title: item.isNew ? `Team Lead Appointed: ${team.name}` : `Team Lead Replaced: ${team.name}`,
        message: item.isNew
          ? `You are now Primary Team Lead for ${team.name} (${project.projectCode}).`
          : `You are no longer Primary Team Lead for ${team.name} (${project.projectCode}).`,
        linkPath: item.isNew ? `/work/my-team?teamId=${team.id}` : '/dashboard',
        notificationType: 'system',
        priority: 'Normal',
        deliveryStatus: 'InApp',
      }).catch(() => {});
      if (item.user.email) {
        await enqueueEmail({
          recipientEmail: item.user.email,
          recipientUserId: item.user.id,
          templateKey: 'team_lead_appointed',
          vars: {
            recipientName: item.user.fullName,
            roleNote: item.isNew ? 'You have been appointed Primary Team Lead' : 'Your Team Lead assignment has been transferred',
            teamName: team.name,
            projectCode: project.projectCode,
            projectName: project.name,
            appointedBy: req.wsUser.fullName,
            targetDate: project.targetDate || 'TBD',
            projectUrl: `${getWorkspaceBaseUrl()}/projects/${project.id}`,
          },
          relatedType: 'team',
          relatedId: team.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`Primary Team Lead updated for ${team.name}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.removeTeamLead = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageTeams) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may remove Team Lead appointments.' });
    }
    const { project } = scope;
    const team = await Team.findOne({ where: { id: req.params.teamId, projectId: project.id } });
    if (!team) return res.redirect(`${basePath}/projects/${project.id}?error=Team+not+found+in+this+project.`);
    if (!team.teamLeadId) {
      return res.redirect(`${basePath}/projects/${project.id}?error=This+team+has+no+active+Team+Lead+appointment.`);
    }

    const prevLeadId = team.teamLeadId;
    const prevAppointedBy = team.appointedBy;
    const prevAppointedAt = team.appointedAt;

    await sequelize.transaction(async (transaction) => {
      await team.update({ teamLeadId: null }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TEAM_LEAD_REMOVED',
      module: 'projects',
      targetType: 'team',
      targetId: team.id,
      previousValue: { teamLeadId: prevLeadId, appointedBy: prevAppointedBy, appointedAt: prevAppointedAt },
      newValue: { teamLeadId: null, projectId: project.id, teamId: team.id, removedAt: new Date() },
    });

    await Notification.create({
      userId: prevLeadId,
      senderUserId: req.wsUser.id,
      title: `Team Lead Appointment Ended: ${team.name}`,
      message: `Your Primary Team Lead appointment for ${team.name} has been ended by ${req.wsUser.fullName}. Your employee/intern profile and personal work remain unchanged.`,
      linkPath: '/dashboard',
      notificationType: 'system',
      priority: 'Normal',
      deliveryStatus: 'InApp',
      isRead: false,
      createdAt: new Date(),
    }).catch(() => {});

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`Team Lead appointment removed for ${team.name}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.myTeamOperations = async (req, res, next) => {
  try {
    const ledTeams = await Team.findAll({
      where: { teamLeadId: req.wsUser.id, status: 'active' },
      include: [
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'status', 'targetDate'] },
        {
          model: TeamMember,
          as: 'teamMemberships',
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
        },
      ],
      order: [['projectId', 'ASC'], ['name', 'ASC']],
    });

    if (!ledTeams.length) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You do not have an active Team Lead appointment.',
      });
    }

    const selectedTeamId = req.query.teamId ? Number(req.query.teamId) : null;
    const ledTeamIds = ledTeams.map((t) => Number(t.id));
    if (selectedTeamId && !ledTeamIds.includes(selectedTeamId)) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You are not the active Team Lead for the requested team.',
      });
    }

    const activeTeams = selectedTeamId ? ledTeams.filter((t) => Number(t.id) === selectedTeamId) : ledTeams;
    const activeTeamIds = activeTeams.map((t) => t.id);
    const memberIdSet = new Set();
    activeTeams.forEach((t) => {
      (t.teamMemberships || []).forEach((m) => { if (m.userId) memberIdSet.add(Number(m.userId)); });
    });
    const memberIds = Array.from(memberIdSet);
    const today = new Date().toISOString().slice(0, 10);

    const { AttendanceLog } = require('../models');
    const [teamTasks, todayLogs] = await Promise.all([
      Task.findAll({
        where: { teamId: { [Op.in]: activeTeamIds }, status: { [Op.ne]: 'Cancelled' } },
        include: [
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
          { model: User, as: 'assignee', attributes: ['id', 'fullName', 'username'] },
        ],
        order: [['dueDate', 'ASC'], ['id', 'DESC']],
      }),
      memberIds.length
        ? AttendanceLog.findAll({
          where: { userId: { [Op.in]: memberIds }, attendanceDate: today, isVoided: false },
          attributes: ['userId', 'status', 'mode'],
        })
        : [],
    ]);

    const attMap = new Map(todayLogs.map((l) => [Number(l.userId), l]));
    const myAssignedInTeams = teamTasks.filter((tk) => Number(tk.assigneeUserId) === Number(req.wsUser.id));
    const teamMemberTasks = teamTasks.filter((tk) => Number(tk.assigneeUserId) !== Number(req.wsUser.id));
    const underReviewTasks = teamMemberTasks.filter((tk) => tk.status === 'Under Review');
    const revisionRequiredTasks = teamMemberTasks.filter((tk) => tk.status === 'Revision Required');
    const overdueTeamTasks = teamTasks.filter((tk) => tk.dueDate && tk.dueDate < today && !['Approved', 'Completed'].includes(tk.status));
    const blockedTeamTasks = teamTasks.filter((tk) => tk.status === 'Blocked');

    const teamTaskIds = teamTasks.map((tk) => tk.id);
    const activeProjectIds = Array.from(new Set(activeTeams.map((t) => Number(t.projectId)).filter(Boolean)));
    const { TaskComment, Sprint } = require('../models');
    const [recentTeamComments, activeSprints] = await Promise.all([
      teamTaskIds.length
        ? TaskComment.findAll({
          where: { taskId: { [Op.in]: teamTaskIds } },
          include: [
            { model: User, as: 'author', attributes: ['id', 'fullName'] },
          ],
          order: [['createdAt', 'DESC']],
          limit: 20,
        }).then((comments) => {
          const codeMap = new Map(teamTasks.map((t) => [Number(t.id), t.taskCode]));
          comments.forEach((c) => c.setDataValue('taskCode', codeMap.get(Number(c.taskId)) || ''));
          return comments;
        })
        : [],
      activeProjectIds.length
        ? Sprint.findAll({
          where: { projectId: { [Op.in]: activeProjectIds }, status: { [Op.in]: ['Planned', 'Active'] } },
          include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] }],
          order: [['startDate', 'DESC']],
          limit: 10,
        })
        : [],
    ]);
    const teamTracking = computeTaskTrackingSummary(teamTasks);

    res.render('work/my-team', {
      title: 'My Team — Visibility & Communication',
      ledTeams,
      activeTeams,
      selectedTeamId,
      teamTasks,
      myAssignedInTeams,
      teamMemberTasks,
      overdueTeamTasks,
      blockedTeamTasks,
      recentTeamComments,
      activeSprints,
      teamTracking,
      attMap,
      today,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.addProjectTeamMember = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageMembers) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may add team members.' });
    }
    const { project } = scope;
    const team = await Team.findOne({ where: { id: req.params.teamId, projectId: project.id } });
    if (!team) return res.redirect(`${basePath}/projects/${project.id}?error=Team+not+found+in+this+project.`);

    const userId = Number(req.body.userId);
    const roleInTeam = String(req.body.roleInTeam || 'Member').trim().slice(0, 60);
    const memberCheck = await validateProjectStaffEligibility(userId, { project });
    if (!memberCheck.ok) {
      return res.status(memberCheck.statusCode).render('error', {
        title: memberCheck.statusCode === 403 ? 'Access Denied' : 'Invalid Team Member',
        statusCode: memberCheck.statusCode,
        message: memberCheck.message,
      });
    }
    const targetUser = memberCheck.user;

    let tmCreated = false;
    await sequelize.transaction(async (transaction) => {
      await ProjectMember.findOrCreate({
        where: { projectId: project.id, userId: targetUser.id },
        defaults: { projectId: project.id, userId: targetUser.id, roleInProject: roleInTeam },
        transaction,
      });
      [, tmCreated] = await TeamMember.findOrCreate({
        where: { teamId: team.id, userId: targetUser.id },
        defaults: { teamId: team.id, userId: targetUser.id, roleInTeam },
        transaction,
      });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_TEAM_MEMBER_ADDED',
      module: 'projects',
      targetType: 'team',
      targetId: team.id,
      newValue: { projectId: project.id, userId: targetUser.id, roleInTeam, created: tmCreated },
    });

    if (tmCreated) {
      const [teamLeadUser, pmUser] = await Promise.all([
        team.teamLeadId ? User.findByPk(team.teamLeadId, { attributes: ['id', 'fullName', 'email'] }) : null,
        project.projectManagerId ? User.findByPk(project.projectManagerId, { attributes: ['id', 'fullName', 'email'] }) : null,
      ]);
      const memberKey = `team_member_add_${project.id}_${team.id}_${targetUser.id}`;
      await Notification.findOrCreate({
        where: { userId: targetUser.id, dedupeKey: memberKey },
        defaults: {
          userId: targetUser.id,
          senderUserId: req.wsUser.id,
          title: `Added to ${team.name} (${project.projectCode})`,
          message: `${req.wsUser.fullName} added you to team ${team.name} in project ${project.name}.`,
          linkPath: `/projects/${project.id}`,
          notificationType: 'system',
          priority: 'Normal',
          deliveryStatus: 'InApp',
          dedupeKey: memberKey,
        },
      }).catch(() => {});
      if (targetUser.email) {
        await enqueueEmail({
          recipientEmail: targetUser.email,
          recipientUserId: targetUser.id,
          templateKey: 'team_membership_changed',
          vars: {
            recipientName: targetUser.fullName,
            changeNote: `You have been added as ${roleInTeam}`,
            teamName: team.name,
            teamLeadName: teamLeadUser ? teamLeadUser.fullName : 'Not appointed yet',
            projectCode: project.projectCode,
            projectName: project.name,
            pmName: pmUser ? pmUser.fullName : req.wsUser.fullName,
            pmEmail: pmUser?.email || req.wsUser.email || '',
            actorName: req.wsUser.fullName,
            projectUrl: `${getWorkspaceBaseUrl()}/projects/${project.id}`,
          },
          relatedType: 'team',
          relatedId: team.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: memberKey,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`${targetUser.fullName} added to ${team.name}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.removeProjectMemberScoped = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageMembers) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may remove project members.' });
    }
    const { project } = scope;
    const targetUserId = Number(req.params.userId);
    if (Number(targetUserId) === Number(project.projectManagerId)) {
      return res.status(403).render('error', {
        title: 'Action Not Permitted',
        statusCode: 403,
        message: 'Project Manager cannot remove themselves from project ownership via Remove Member.',
      });
    }
    const targetUser = await User.findByPk(targetUserId, { attributes: ['id', 'fullName', 'email'] });
    if (!targetUser) return res.redirect(`${basePath}/projects/${project.id}?error=Member+not+found.`);

    let openTasksCount = 0;
    await sequelize.transaction(async (transaction) => {
      await ProjectMember.destroy({ where: { projectId: project.id, userId: targetUserId }, transaction });
      const projTeams = await Team.findAll({ where: { projectId: project.id }, attributes: ['id'], transaction });
      const teamIds = projTeams.map((t) => t.id);
      if (teamIds.length) {
        await TeamMember.destroy({ where: { teamId: { [Op.in]: teamIds }, userId: targetUserId }, transaction });
        await Team.update({ teamLeadId: null }, { where: { id: { [Op.in]: teamIds }, teamLeadId: targetUserId }, transaction });
      }
      // Revoke project-scoped official document grants
      const projDocs = await ProjectOfficialDocument.findAll({ where: { projectId: project.id }, attributes: ['id'], transaction });
      const docIds = projDocs.map((d) => d.id);
      if (docIds.length) {
        await ProjectDocumentGrant.destroy({ where: { documentId: { [Op.in]: docIds }, userId: targetUserId }, transaction });
      }
      // Revoke active project conversation participations
      const projConvs = await ProjectConversation.findAll({ where: { projectId: project.id }, attributes: ['id'], transaction });
      const convIds = projConvs.map((c) => c.id);
      if (convIds.length) {
        await ProjectConversationParticipant.update(
          { isActive: false, removedAt: new Date() },
          { where: { conversationId: { [Op.in]: convIds }, userId: targetUserId }, transaction }
        );
      }
      // Cancel pending reminders on open tasks assigned to the removed member (tasks remain in PM queue for reassignment)
      const [affectedCount] = await Task.update(
        { reminder24hSentAt: null, overdueAlertSentAt: null },
        {
          where: {
            projectId: project.id,
            assigneeUserId: targetUserId,
            status: { [Op.notIn]: ['Approved', 'Completed', 'Cancelled'] },
          },
          transaction,
        }
      );
      openTasksCount = affectedCount;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_MEMBER_REMOVED',
      module: 'projects',
      targetType: 'project',
      targetId: project.id,
      newValue: { removedUserId: targetUserId, openTasksNeedingReassignment: openTasksCount },
    });

    await Notification.create({
      userId: targetUserId,
      senderUserId: req.wsUser.id,
      title: `Removed from ${project.projectCode}`,
      message: `Your project and team access for ${project.name} was removed by ${req.wsUser.fullName}.`,
      linkPath: '/projects',
      notificationType: 'system',
      priority: 'Normal',
      deliveryStatus: 'InApp',
    }).catch(() => {});
    if (targetUser.email) {
      await enqueueEmail({
        recipientEmail: targetUser.email,
        recipientUserId: targetUser.id,
        templateKey: 'team_membership_changed',
        vars: {
          recipientName: targetUser.fullName,
          changeNote: 'Your project/team access has been removed',
          teamName: project.name,
          projectCode: project.projectCode,
          projectName: project.name,
          actorName: req.wsUser.fullName,
          projectUrl: `${getWorkspaceBaseUrl()}/projects`,
        },
        relatedType: 'project',
        relatedId: project.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    const msg = openTasksCount
      ? `${targetUser.fullName} removed. ${openTasksCount} open task(s) remain in your reassignment queue.`
      : `${targetUser.fullName} removed from project.`;
    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(msg)}`);
  } catch (error) {
    next(error);
  }
};

exports.createProjectRaidItem = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canManageRaid) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may manage RAID items.' });
    }
    const { project } = scope;
    const title = String(req.body.title || '').trim().slice(0, 180);
    if (!title) return res.redirect(`${basePath}/projects/${project.id}?error=RAID+title+is+required.`);
    const itemType = ['Risk', 'Assumption', 'Issue', 'Dependency'].includes(req.body.itemType) ? req.body.itemType : 'Risk';
    const severity = ['Low', 'Medium', 'High', 'Critical'].includes(req.body.severity) ? req.body.severity : 'Medium';

    const raid = await ProjectRisk.create({
      projectId: project.id,
      itemType,
      title,
      severity,
      probability: String(req.body.probability || '').trim().slice(0, 32) || null,
      impact: String(req.body.impact || '').trim().slice(0, 120) || null,
      mitigationPlan: String(req.body.mitigationPlan || '').trim().slice(0, 2000) || null,
      nextAction: String(req.body.nextAction || '').trim().slice(0, 255) || null,
      ownerUserId: req.body.ownerUserId ? Number(req.body.ownerUserId) : req.wsUser.id,
      dueDate: req.body.dueDate || null,
      status: 'Open',
      createdBy: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_RAID_CREATED',
      module: 'projects',
      targetType: 'project',
      targetId: project.id,
      newValue: { raidId: raid.id, itemType, severity, title },
    });

    res.redirect(`${basePath}/projects/${project.id}?notice=${encodeURIComponent(`${itemType} logged.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.submitScopeChangeRequest = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getUserProjectScope(req.wsUser.id, req.params.id, req.wsUser.roles);
    if (!scope) return res.redirect(`${basePath}/projects?error=Project+not+found.`);
    if (!scope.canRequestScopeChange) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager may submit scope change requests.' });
    }
    const { project } = scope;
    const title = String(req.body.title || '').trim().slice(0, 180);
    const description = String(req.body.description || '').trim().slice(0, 2000);
    if (!title || !description) {
      return res.redirect(`${basePath}/projects/${project.id}?error=Scope+change+title+and+description+are+required.`);
    }
    const requestType = ['project_scope_change', 'client_commitment_change', 'additional_spending'].includes(req.body.requestType)
      ? req.body.requestType
      : 'project_scope_change';

    const approval = await ApprovalRequest.create({
      requestType,
      title,
      description,
      projectId: project.id,
      requestedBy: req.wsUser.id,
      payloadJson: {
        timelineImpact: String(req.body.timelineImpact || '').trim().slice(0, 300) || null,
        resourceImpact: String(req.body.resourceImpact || '').trim().slice(0, 300) || null,
        scopeImpact: String(req.body.scopeImpact || '').trim().slice(0, 300) || null,
      },
      status: 'Pending',
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'SCOPE_CHANGE_REQUESTED',
      module: 'approvals',
      targetType: 'project',
      targetId: project.id,
      newValue: { approvalId: approval.id, requestType, title },
    });

    const owners = await getStaffByRole(['super_admin']);
    for (const owner of owners) {
      await Notification.create({
        userId: owner.id,
        senderUserId: req.wsUser.id,
        title: `Scope Change Request: ${project.projectCode}`,
        message: `${req.wsUser.fullName} submitted "${title}" for Owner approval.`,
        linkPath: '/admin/approvals',
        notificationType: 'system',
        priority: 'High',
        deliveryStatus: 'InApp',
      }).catch(() => {});
    }

    res.redirect(`${basePath}/projects/${project.id}?notice=Scope+change+request+submitted+to+Owner.`);
  } catch (error) {
    next(error);
  }
};
