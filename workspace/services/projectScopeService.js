const { Op } = require('sequelize');
const {
  User,
  Role,
  Employee,
  Intern,
  Department,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  ProjectDocumentGrant,
  ProjectConversationParticipant,
  UserSkill,
} = require('../models');

const ELIGIBLE_STAFF_ROLES = ['employee', 'intern', 'team_lead', 'mentor', 'project_manager', 'hr'];
const ELIGIBLE_TEAM_LEAD_ROLES = ['employee', 'team_lead', 'project_manager'];

/**
 * Checks whether a User record is eligible to be appointed as Primary Team Lead.
 * Only active Users with an approved, active Employee profile and an eligible
 * employee/leadership role qualify. Intern-only, Mentor-only, inactive, or
 * unapproved accounts are excluded; converted Interns with an active Employee
 * profile remain eligible.
 */
const isEligiblePrimaryTeamLeadRecord = (user) => {
  if (!user || user.status !== 'active') return false;
  const roleSlugs = (user.roles || []).map((r) => r.slug);
  if (roleSlugs.includes('super_admin')) return false;
  if (!roleSlugs.some((slug) => ELIGIBLE_TEAM_LEAD_ROLES.includes(slug))) return false;
  const emp = user.employeeProfile;
  if (!emp) return false;
  if (emp.approvalStatus !== 'approved') return false;
  if (emp.employmentStatus !== 'active') return false;
  return true;
};

const isEligibleProjectStaffRecord = (user) => {
  if (!user || user.status !== 'active') return false;
  if (/^m[12]_[a-z_]+_93313$/i.test(String(user.username || ''))) return false;
  const roleSlugs = (user.roles || []).map((r) => r.slug);
  if (roleSlugs.includes('super_admin')) return false;
  if (!roleSlugs.some((slug) => ELIGIBLE_STAFF_ROLES.includes(slug))) return false;
  if (user.employeeProfile) {
    if (user.employeeProfile.approvalStatus === 'rejected') return false;
    if (user.employeeProfile.employmentStatus === 'inactive') return false;
  }
  if (user.internProfile && user.internProfile.approvalStatus === 'rejected') {
    return false;
  }
  return true;
};

const getEligibleProjectStaffUsers = async (project, existingMemberIds = [], options = {}) => {
  const filterDeptId = options.departmentId !== undefined
    ? (options.departmentId ? Number(options.departmentId) : null)
    : (project && project.departmentId ? Number(project.departmentId) : null);

  const users = await User.findAll({
    where: { status: 'active' },
    attributes: ['id', 'fullName', 'username', 'email', 'status'],
    include: [
      {
        model: Employee,
        as: 'employeeProfile',
        attributes: ['employeeCode', 'departmentId', 'positionTitle', 'designation', 'employmentStatus', 'approvalStatus'],
        required: false,
        include: [{ model: Department, as: 'department', attributes: ['id', 'name'], required: false }],
      },
      {
        model: Intern,
        as: 'internProfile',
        attributes: ['internCode', 'departmentId', 'positionTitle', 'approvalStatus'],
        required: false,
        include: [{ model: Department, as: 'department', attributes: ['id', 'name'], required: false }],
      },
      { model: Role, as: 'roles', attributes: ['slug', 'name'], through: { attributes: [] }, required: false },
    ],
    order: [['fullName', 'ASC'], ['id', 'ASC']],
  });

  const userIds = users.map((u) => u.id);
  const allSkills = userIds.length
    ? await UserSkill.findAll({ where: { userId: { [Op.in]: userIds } }, attributes: ['userId', 'skillName'] }).catch(() => [])
    : [];
  const skillMap = new Map();
  for (const s of allSkills) {
    const arr = skillMap.get(Number(s.userId)) || [];
    arr.push(s.skillName);
    skillMap.set(Number(s.userId), arr);
  }

  const canonicalMap = new Map();
  for (const u of users) {
    const uid = Number(u.id);
    if (canonicalMap.has(uid)) continue;
    if (!isEligibleProjectStaffRecord(u)) continue;
    const emp = u.employeeProfile;
    const intr = u.internProfile;
    const deptId = emp && emp.departmentId ? Number(emp.departmentId) : (intr && intr.departmentId ? Number(intr.departmentId) : null);
    const deptName = emp && emp.department ? emp.department.name : (intr && intr.department ? intr.department.name : null);
    const positionTitle = emp ? (emp.positionTitle || emp.designation) : (intr ? (intr.positionTitle || 'Intern') : 'Staff');
    u.setDataValue('staffType', emp ? 'employee' : (intr ? 'intern' : 'staff'));
    u.setDataValue('staffDepartmentId', deptId);
    u.setDataValue('staffDepartmentName', deptName);
    u.setDataValue('staffPositionTitle', positionTitle);
    u.setDataValue('skillsText', (skillMap.get(uid) || []).join(', '));
    u.setDataValue('isSameDepartment', !filterDeptId || deptId === filterDeptId);
    canonicalMap.set(uid, u);
  }

  const allEligible = Array.from(canonicalMap.values());
  const memberSet = new Set(existingMemberIds.map((id) => Number(id)));
  const pmId = project && project.projectManagerId ? Number(project.projectManagerId) : null;
  const eligibleProjectMembers = allEligible.filter((u) => {
    const uid = Number(u.id);
    return uid !== pmId && !memberSet.has(uid);
  });

  return {
    filterDepartmentId: filterDeptId,
    eligibleProjectMembers,
    sameDepartmentMembers: eligibleProjectMembers.filter((u) => u.getDataValue('isSameDepartment')),
    crossDepartmentMembers: filterDeptId ? eligibleProjectMembers.filter((u) => !u.getDataValue('isSameDepartment')) : [],
    eligibleTeamLeads: allEligible.filter((u) => Number(u.id) !== pmId && isEligiblePrimaryTeamLeadRecord(u)),
    eligibleTeamMembers: allEligible,
  };
};

/**
 * Validates that a target userId is eligible to be appointed as Primary Team Lead
 * (active User + approved, active Employee profile + eligible role).
 */
const validatePrimaryTeamLeadEligibility = async (userId, { project = null, disallowProjectManager = true } = {}) => {
  const uid = Number(userId);
  if (!uid) {
    return { ok: false, statusCode: 400, message: 'Select a valid active Employee for Primary Team Lead.' };
  }
  const user = await User.findByPk(uid, {
    attributes: ['id', 'fullName', 'username', 'email', 'status'],
    include: [
      { model: Role, as: 'roles', attributes: ['slug'], through: { attributes: [] }, required: false },
      { model: Employee, as: 'employeeProfile', attributes: ['employeeCode', 'departmentId', 'employmentStatus', 'approvalStatus'], required: false },
    ],
  });
  if (!user || user.status !== 'active') {
    return { ok: false, statusCode: 400, message: 'Selected user is not active or does not exist.' };
  }
  if (!isEligiblePrimaryTeamLeadRecord(user)) {
    return {
      ok: false,
      statusCode: 403,
      message: 'Only an eligible active Employee can be appointed as Primary Team Lead. Interns, Mentors, inactive employees, and accounts without an active Employee profile are not eligible.',
    };
  }
  if (disallowProjectManager && project && project.projectManagerId && Number(project.projectManagerId) === uid) {
    return { ok: false, statusCode: 403, message: 'The assigned Project Manager cannot be appointed as Team Lead through this selector.' };
  }
  return { ok: true, user };
};

const validateProjectStaffEligibility = async (userId, { project, requireNotProjectMember = false, disallowProjectManager = false } = {}) => {
  const uid = Number(userId);
  if (!uid) {
    return { ok: false, statusCode: 400, message: 'Select a valid user.' };
  }
  const user = await User.findByPk(uid, {
    attributes: ['id', 'fullName', 'username', 'email', 'status'],
    include: [
      { model: Role, as: 'roles', attributes: ['slug'], through: { attributes: [] }, required: false },
      { model: Employee, as: 'employeeProfile', attributes: ['employeeCode', 'departmentId', 'employmentStatus', 'approvalStatus'], required: false },
      { model: Intern, as: 'internProfile', attributes: ['internCode', 'departmentId', 'approvalStatus'], required: false },
    ],
  });
  if (!user || user.status !== 'active') {
    return { ok: false, statusCode: 400, message: 'Selected user is not active or does not exist.' };
  }
  if (!isEligibleProjectStaffRecord(user)) {
    return { ok: false, statusCode: 403, message: 'Super Admin / Owner or ineligible accounts cannot be added as ordinary project or team members.' };
  }
  if (disallowProjectManager && project && project.projectManagerId && Number(project.projectManagerId) === uid) {
    return { ok: false, statusCode: 403, message: 'The assigned Project Manager cannot be appointed as Team Lead through this selector.' };
  }
  if (requireNotProjectMember && project) {
    if (project.projectManagerId && Number(project.projectManagerId) === uid) {
      return { ok: false, statusCode: 409, message: 'The assigned Project Manager already holds project ownership.' };
    }
    const existingMember = await ProjectMember.findOne({ where: { projectId: project.id, userId: uid } });
    if (existingMember) {
      return { ok: false, statusCode: 409, message: 'This user is already an active member of this project.' };
    }
  }
  const userDeptId = user.employeeProfile && user.employeeProfile.departmentId
    ? Number(user.employeeProfile.departmentId)
    : (user.internProfile && user.internProfile.departmentId ? Number(user.internProfile.departmentId) : null);
  const projectDeptId = project && project.departmentId ? Number(project.departmentId) : null;
  const isCrossDepartment = Boolean(projectDeptId && userDeptId !== projectDeptId);
  return { ok: true, user, userDeptId, isCrossDepartment };
};

/**
 * Resolve a user's exact project-scoped authority without conflating global roles
 * with project-specific PM or Team Lead appointments.
 */
const getUserProjectScope = async (userId, projectId, globalRoles = []) => {
  const isSuperAdmin = globalRoles.includes('super_admin');
  const project = await Project.findByPk(projectId);
  if (!project) return null;

  const isAssignedPm = Number(project.projectManagerId) === Number(userId);
  const [membership, projectTeams] = await Promise.all([
    ProjectMember.findOne({ where: { projectId: project.id, userId } }),
    Team.findAll({ where: { projectId: project.id, status: 'active' }, include: [{ model: TeamMember, as: 'teamMemberships' }] }),
  ]);

  const ledTeams = projectTeams.filter((t) => Number(t.teamLeadId) === Number(userId));
  const ledTeamIds = ledTeams.map((t) => t.id);
  const memberTeams = projectTeams.filter((t) => (t.teamMemberships || []).some((m) => Number(m.userId) === Number(userId)));
  const memberTeamIds = memberTeams.map((t) => t.id);
  const isLegacyProjectLead = Number(project.teamLeadId) === Number(userId);
  const isTeamLeadInProject = ledTeamIds.length > 0 || isLegacyProjectLead;
  const isProjectMember = Boolean(membership) || isAssignedPm || isTeamLeadInProject || memberTeamIds.length > 0;

  return {
    project,
    isSuperAdmin,
    isAssignedPm,
    isTeamLeadInProject,
    ledTeamIds,
    memberTeamIds,
    isProjectMember,
    canViewProject: isSuperAdmin || isAssignedPm || isProjectMember,
    // PM owns team formation, member management, task creation, and task reassignment
    canManageTeams: isSuperAdmin || isAssignedPm,
    canManageMembers: isSuperAdmin || isAssignedPm,
    canCreateTasks: isAssignedPm || isSuperAdmin,
    canAssignTasks: isAssignedPm || isSuperAdmin,
    canReviewDeliverables: isAssignedPm || isSuperAdmin,
    canUploadOfficialDocs: isAssignedPm || isSuperAdmin,
    canManageRaid: isAssignedPm || isSuperAdmin,
    canRequestScopeChange: isAssignedPm,
  };
};

/**
 * Check whether userId may access an Official Project Document based on explicit audience rules.
 */
const canAccessOfficialDocument = async (userId, doc, globalRoles = []) => {
  if (!doc) return false;
  const isSuperAdmin = globalRoles.includes('super_admin');
  const project = await Project.findByPk(doc.projectId, { attributes: ['id', 'projectManagerId', 'teamLeadId'] });
  if (!project) return false;

  const isAssignedPm = Number(project.projectManagerId) === Number(userId);
  const isUploader = Number(doc.uploadedBy) === Number(userId);

  // Private Draft is strictly visible only to the uploader
  if (doc.audienceType === 'PrivateDraft') {
    return isUploader;
  }

  // Explicit grant check
  const explicitGrant = await ProjectDocumentGrant.findOne({ where: { documentId: doc.id, userId } });
  if (explicitGrant) return true;

  if (doc.audienceType === 'OwnerShare') {
    if (isAssignedPm || isUploader) return true;
    // Only selected Owner/Super Admin recipients (via grant), or Super Admin if no specific owner grant rows were created
    if (isSuperAdmin) {
      const ownerGrantCount = await ProjectDocumentGrant.count({ where: { documentId: doc.id, grantSource: 'owner' } });
      return ownerGrantCount === 0;
    }
    return false;
  }

  if (doc.audienceType === 'SelectedMembers') {
    return isAssignedPm || isUploader || isSuperAdmin;
  }

  if (doc.audienceType === 'SelectedTeam') {
    if (isAssignedPm || isUploader || isSuperAdmin) return true;
    if (!doc.teamId) return false;
    const team = await Team.findOne({ where: { id: doc.teamId, projectId: doc.projectId, status: 'active' } });
    if (!team) return false;
    if (Number(team.teamLeadId) === Number(userId)) return true;
    const tm = await TeamMember.findOne({ where: { teamId: team.id, userId } });
    return Boolean(tm);
  }

  if (doc.audienceType === 'ProjectTeam' || doc.audienceType === 'EntireProject') {
    if (isSuperAdmin || isAssignedPm || isUploader) return true;
    if (doc.visibility === 'AdminAndPM') return false;
    const [pmRow, teamRow] = await Promise.all([
      ProjectMember.findOne({ where: { projectId: doc.projectId, userId } }),
      Team.findOne({
        where: { projectId: doc.projectId, status: 'active' },
        include: [{ model: TeamMember, as: 'teamMemberships', where: { userId }, required: false }],
      }),
    ]);
    if (pmRow) return true;
    if (teamRow && (Number(teamRow.teamLeadId) === Number(userId) || (teamRow.teamMemberships && teamRow.teamMemberships.length > 0))) return true;
    return false;
  }

  return false;
};

/**
 * Check whether userId is an active authorized participant in a project conversation.
 */
const normalizeRoleSlugs = (roles = []) => (roles || []).map((r) => (typeof r === 'string' ? r : r?.slug)).filter(Boolean);

/**
 * Returns the active Teams in a given project where a user participates
 * either as a TeamMember or as the currently appointed teamLeadId.
 */
const getUserActiveTeamIdsInProject = async (projectId, userId) => {
  const [ledTeams, memberTeams] = await Promise.all([
    Team.findAll({
      where: { projectId, status: 'active', teamLeadId: userId },
      attributes: ['id'],
    }),
    TeamMember.findAll({
      where: { userId },
      include: [{
        model: Team,
        as: 'team',
        where: { projectId, status: 'active' },
        attributes: ['id'],
        required: true,
      }],
      attributes: ['teamId'],
    }),
  ]);
  const set = new Set();
  ledTeams.forEach((t) => set.add(Number(t.id)));
  memberTeams.forEach((tm) => set.add(Number(tm.teamId)));
  return set;
};

/**
 * Enforces the Same Active Team Messaging Policy for Direct Messages:
 * - Super Admin retains existing governance access.
 * - Assigned PM can communicate with any active member of their assigned project.
 * - Team Lead can communicate with members of their currently appointed active Team(s) (and PM).
 * - Employee and Intern DMs require at least one common active Team in the same project.
 */
const canDirectMessagePairInProject = async (projectId, userId, peerUserId, userRoles = []) => {
  if (!projectId || !userId || !peerUserId || Number(userId) === Number(peerUserId)) return false;
  const project = await Project.findByPk(projectId, { attributes: ['id', 'projectManagerId'] });
  if (!project) return false;

  const isSA = normalizeRoleSlugs(userRoles).includes('super_admin');
  const [peerScope, myScope] = await Promise.all([
    getUserProjectScope(peerUserId, project.id, []),
    isSA ? Promise.resolve({ isProjectMember: true }) : getUserProjectScope(userId, project.id, userRoles),
  ]);

  if (isSA) return Boolean(peerScope && peerScope.isProjectMember);
  if (!myScope || !myScope.isProjectMember || !peerScope || !peerScope.isProjectMember) return false;

  // Assigned PM may communicate with any active member of their assigned project (escalation)
  const isUserAssignedPm = Number(project.projectManagerId) === Number(userId);
  const isPeerAssignedPm = Number(project.projectManagerId) === Number(peerUserId);
  if (isUserAssignedPm || isPeerAssignedPm) return true;

  // Employee / Intern / Team Lead DMs require at least one common active Team in this project
  const [myTeamIds, peerTeamIds] = await Promise.all([
    getUserActiveTeamIdsInProject(project.id, userId),
    getUserActiveTeamIdsInProject(project.id, peerUserId),
  ]);
  for (const tid of myTeamIds) {
    if (peerTeamIds.has(tid)) return true;
  }
  return false;
};

const canAccessConversation = async (userId, conversation, userRoles = []) => {
  if (!conversation) return false;
  const project = await Project.findByPk(conversation.projectId, { attributes: ['id', 'projectManagerId', 'teamLeadId'] });
  if (!project) return false;

  const isSA = normalizeRoleSlugs(userRoles).includes('super_admin');
  if (isSA) return true;

  const isAssignedPm = Number(project.projectManagerId) === Number(userId);
  const participant = await ProjectConversationParticipant.findOne({
    where: { conversationId: conversation.id, userId },
  });

  if (conversation.conversationType === 'direct_message') {
    // Private DMs NEVER transfer to a new PM or new Team Lead; require active explicit participation
    // AND revalidate current active-team/project messaging eligibility on every access.
    if (!participant || !participant.isActive) return false;
    const peerPart = await ProjectConversationParticipant.findOne({
      where: {
        conversationId: conversation.id,
        userId: { [Op.ne]: userId },
        isActive: true,
      },
      attributes: ['userId'],
    });
    if (!peerPart) return false;
    return canDirectMessagePairInProject(project.id, userId, peerPart.userId, userRoles);
  }

  if (conversation.conversationType === 'team_chat') {
    if (isAssignedPm) return true;
    if (!conversation.teamId) return false;
    const team = await Team.findOne({ where: { id: conversation.teamId, projectId: project.id, status: 'active' } });
    if (!team) return false;
    if (Number(team.teamLeadId) === Number(userId)) return true;
    const tm = await TeamMember.findOne({ where: { teamId: team.id, userId } });
    return Boolean(tm);
  }

  if (conversation.conversationType === 'project_chat') {
    if (isAssignedPm) return true;
    if (participant && !participant.isActive) return false;
    const [pmRow, ledTeam] = await Promise.all([
      ProjectMember.findOne({ where: { projectId: project.id, userId } }),
      Team.findOne({ where: { projectId: project.id, status: 'active', teamLeadId: userId } }),
    ]);
    return Boolean(pmRow || ledTeam);
  }

  return false;
};

const getPmAuthorizedProjectAndMemberIds = async (userId) => {
  const managedProjects = await Project.findAll({
    where: { projectManagerId: userId },
    attributes: ['id', 'clientId'],
  });
  const projectIds = managedProjects.map((p) => p.id);
  if (!projectIds.length) {
    return { projectIds: [], memberIds: [userId], clientIds: [] };
  }
  const [pMembers, pTeams] = await Promise.all([
    ProjectMember.findAll({ where: { projectId: { [Op.in]: projectIds } }, attributes: ['userId'] }),
    Team.findAll({
      where: { projectId: { [Op.in]: projectIds }, status: 'active' },
      include: [{ model: TeamMember, as: 'teamMemberships', attributes: ['userId'] }],
      attributes: ['id', 'teamLeadId'],
    }),
  ]);
  const memberSet = new Set([Number(userId)]);
  pMembers.forEach((m) => memberSet.add(Number(m.userId)));
  pTeams.forEach((t) => {
    if (t.teamLeadId) memberSet.add(Number(t.teamLeadId));
    (t.teamMemberships || []).forEach((tm) => memberSet.add(Number(tm.userId)));
  });
  const clientIds = Array.from(new Set(managedProjects.map((p) => p.clientId).filter(Boolean)));
  return { projectIds, memberIds: Array.from(memberSet), clientIds };
};

const resolveContextualProjectRoleLabel = (scope, userRoles = []) => {
  if (!scope) return 'Workspace Member';
  if (scope.isAssignedPm) return 'Project Manager — Assigned Project';
  if (scope.isSuperAdmin) return 'Super Admin — Governance';
  if (scope.isTeamLeadInProject) return 'Team Lead — Appointed Team';
  const slugs = normalizeRoleSlugs(userRoles);
  if (slugs.includes('employee')) return 'Employee — Project Member';
  if (slugs.includes('intern')) return 'Intern — Project Member';
  return 'Project Member';
};

module.exports = {
  getUserProjectScope,
  canAccessOfficialDocument,
  canAccessConversation,
  canDirectMessagePairInProject,
  getUserActiveTeamIdsInProject,
  resolveContextualProjectRoleLabel,
  getPmAuthorizedProjectAndMemberIds,
  getEligibleProjectStaffUsers,
  validateProjectStaffEligibility,
  isEligiblePrimaryTeamLeadRecord,
  validatePrimaryTeamLeadEligibility,
};
