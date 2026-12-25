const crypto = require('crypto');
const { createRateLimiter, sameToken } = require('../../middleware/security');
const { User, Role, Notification, Team } = require('../models');

const workspaceLoginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  message: 'Too many sign-in attempts. Please wait 15 minutes and try again.',
});

const attachWorkspaceBasePath = (req, res, next) => {
  res.locals.wsBasePath = req.baseUrl || '';
  next();
};

const workspaceCsrfProtection = (req, res, next) => {
  if (req.session && !req.session.wsCsrfToken) {
    req.session.wsCsrfToken = crypto.randomBytes(32).toString('hex');
  }
  res.locals.wsCsrfToken = req.session?.wsCsrfToken || '';

  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return next();
  }

  const provided = req.get('x-csrf-token') || req.body?._csrf || req.query?._csrf;
  if (!sameToken(provided, req.session?.wsCsrfToken)) {
    if (req.accepts('html') && !req.path.startsWith('/api')) {
      return res.status(403).render('error', {
        title: 'Security Token Expired',
        statusCode: 403,
        message: 'Your security token is missing or expired. Please refresh and try again.',
      });
    }
    return res.status(403).json({ error: 'Security token is missing or expired.' });
  }

  next();
};

const buildGroupedNavigation = (roleSlugs, { hasActiveTeamLeadAppointment = false } = {}) => {
  const has = (...slugs) => slugs.some((s) => roleSlugs.includes(s));

  if (has('super_admin')) {
    // Super Admin Control Room navigation (7 Atlassian-inspired groups; no standalone Tasks or Shifts UI)
    return [
      {
        group: 'Overview',
        items: [
          { label: 'Control Room', path: '/dashboard', icon: 'bi-grid-1x2-fill' },
          { label: 'Analytics', path: '/analytics', icon: 'bi-bar-chart-line' },
        ],
      },
      {
        group: 'People',
        items: [
          { label: 'Workforce Directory', path: '/admin/workforce', icon: 'bi-people' },
          { label: 'People & Roles', path: '/admin/users', icon: 'bi-person-gear' },
          { label: 'Departments', path: '/org/departments', icon: 'bi-diagram-3-fill' },
          { label: 'Designations', path: '/admin/settings#designations', icon: 'bi-award' },
        ],
      },
      {
        group: 'Projects',
        items: [
          { label: 'Projects', path: '/admin/projects', icon: 'bi-kanban' },
          { label: 'PM Workload', path: '/admin/projects/workload', icon: 'bi-person-workspace' },
        ],
      },
      {
        group: 'Governance',
        items: [
          { label: 'Approval Center', path: '/admin/approvals', icon: 'bi-person-check-fill' },
          { label: 'Decision Register', path: '/decisions', icon: 'bi-journal-check' },
          { label: 'Audit Trail', path: '/admin/audit-logs', icon: 'bi-shield-check' },
          { label: 'Security', path: '/admin/system', icon: 'bi-lock' },
        ],
      },
      {
        group: 'Communication',
        items: [
          { label: 'Notification Control', path: '/admin/notifications', icon: 'bi-megaphone' },
          { label: 'Notifications Inbox', path: '/notifications', icon: 'bi-bell' },
          { label: 'Meetings & Minutes', path: '/meetings', icon: 'bi-camera-video' },
        ],
      },
      {
        group: 'Reports',
        items: [
          { label: 'Reports & Exports', path: '/admin/reports', icon: 'bi-file-earmark-spreadsheet' },
          { label: 'Live Monitor', path: '/admin/live-monitor', icon: 'bi-activity' },
          { label: 'HR Accountability', path: '/admin/hr-accountability', icon: 'bi-clipboard-data' },
        ],
      },
      {
        group: 'Administration',
        items: [
          { label: 'SMTP & Email', path: '/admin/smtp', icon: 'bi-envelope-at' },
          { label: 'Settings', path: '/admin/settings', icon: 'bi-sliders' },
        ],
      },
    ];
  }

  if (has('hr') && !has('super_admin')) {
    return [
      {
        group: 'HR Overview',
        items: [
          { label: 'HR Control Center', path: '/dashboard', icon: 'bi-grid-1x2-fill' },
          { label: 'Notifications', path: '/notifications', icon: 'bi-bell' },
          { label: 'Meetings', path: '/meetings', icon: 'bi-camera-video' },
        ],
      },
      {
        group: 'Recruitment Management',
        items: [
          { label: 'Candidates & Pipeline', path: '/hr/candidates', icon: 'bi-person-lines-fill' },
        ],
      },
      {
        group: 'People & Onboarding',
        items: [
          { label: 'Employees', path: '/hr/employees', icon: 'bi-person-badge-fill' },
          { label: 'Onboarding & Exit', path: '/ops/lifecycle', icon: 'bi-door-open' },
        ],
      },
      {
        group: 'Internship & Mentor Management',
        items: [
          { label: 'Interns & Mentors', path: '/hr/interns', icon: 'bi-mortarboard-fill' },
          { label: 'Batches & Domains', path: '/hr/batches', icon: 'bi-collection' },
        ],
      },
      {
        group: 'Workforce Operations',
        items: [
          { label: 'Attendance', path: '/hr/attendance', icon: 'bi-calendar-check' },
          { label: 'Leave', path: '/hr/leaves', icon: 'bi-calendar-x' },
          { label: 'Shifts & Assignments', path: '/hr/shifts', icon: 'bi-clock-history' },
        ],
      },
      {
        group: 'Career & Development',
        items: [
          { label: 'Internship Certificates', path: '/career/certificates', icon: 'bi-patch-check' },
          { label: 'Recognition', path: '/career/recognition', icon: 'bi-award' },
          { label: 'Learning Hub', path: '/learning', icon: 'bi-book' },
          { label: 'Performance', path: '/performance', icon: 'bi-graph-up-arrow' },
          { label: 'Skill Matrix', path: '/ops/skills', icon: 'bi-stars' },
        ],
      },
      {
        group: 'Organization & Lifecycle',
        items: [
          { label: 'Departments & Positions', path: '/org/departments', icon: 'bi-diagram-3-fill' },
          { label: 'Company Assets', path: '/ops/assets', icon: 'bi-laptop' },
          { label: 'Documents', path: '/documents', icon: 'bi-folder2-lock' },
          { label: 'Knowledge Base', path: '/ops/knowledge', icon: 'bi-journal-bookmark' },
        ],
      },
      {
        group: 'HR Analytics & Reports',
        items: [
          { label: 'Workforce Analytics', path: '/analytics', icon: 'bi-bar-chart-line' },
        ],
      },
      {
        group: 'My Work',
        items: [
          { label: 'My Tasks', path: '/work/tasks', icon: 'bi-check2-square' },
          { label: 'My Shift', path: '/hr/shifts/my', icon: 'bi-clock' },
          { label: 'My Daily Reports', path: '/work/reports', icon: 'bi-journal-text' },
          { label: 'My Profile', path: '/profile', icon: 'bi-person-circle' },
          ...(hasActiveTeamLeadAppointment ? [{ label: 'My Team', path: '/work/my-team', icon: 'bi-people-fill' }] : []),
        ],
      },
    ];
  }

  const isInternOnly = has('intern') && !has('super_admin', 'hr', 'project_manager', 'employee');
  if (isInternOnly) {
    return [
      {
        group: 'Overview',
        items: [
          { label: 'My Day', path: '/dashboard', icon: 'bi-grid-1x2-fill' },
          { label: 'Notifications', path: '/notifications', icon: 'bi-bell' },
        ],
      },
      {
        group: 'My Workspace',
        items: [
          { label: 'My Tasks', path: '/work/tasks', icon: 'bi-check2-square' },
          { label: 'My Projects', path: '/projects', icon: 'bi-kanban' },
          ...(hasActiveTeamLeadAppointment ? [{ label: 'My Team', path: '/work/my-team', icon: 'bi-people-fill' }] : []),
        ],
      },
      {
        group: 'My Internship',
        items: [
          { label: 'Internship Details', path: '/internship/details', icon: 'bi-mortarboard' },
          { label: 'Internship Timeline', path: '/internship/timeline', icon: 'bi-calendar2-week' },
          { label: 'My Mentor', path: '/internship/mentor', icon: 'bi-person-badge' },
        ],
      },
      {
        group: 'Learning & Development',
        items: [
          { label: 'Learning Hub', path: '/learning', icon: 'bi-book' },
        ],
      },
      {
        group: 'Workforce',
        items: [
          { label: 'Attendance', path: '/hr/attendance', icon: 'bi-calendar-check' },
          { label: 'My Leave', path: '/hr/leaves', icon: 'bi-calendar-x' },
          { label: 'My Shift', path: '/hr/shifts/my', icon: 'bi-clock-history' },
        ],
      },
      {
        group: 'Communication',
        items: [
          { label: 'Meetings & Updates', path: '/meetings', icon: 'bi-camera-video' },
        ],
      },
      {
        group: 'My Account',
        items: [
          { label: 'My Profile', path: '/profile', icon: 'bi-person-circle' },
          { label: 'Settings', path: '/settings', icon: 'bi-gear' },
        ],
      },
    ];
  }

  const isEmployeeOnly = has('employee') && !has('super_admin', 'hr', 'project_manager', 'intern');
  if (isEmployeeOnly) {
    return [
      {
        group: 'Overview',
        items: [
          { label: 'My Day', path: '/dashboard', icon: 'bi-grid-1x2-fill' },
          { label: 'Notifications', path: '/notifications', icon: 'bi-bell' },
        ],
      },
      {
        group: 'My Workspace',
        items: [
          { label: 'My Tasks', path: '/work/tasks', icon: 'bi-check2-square' },
          { label: 'My Projects', path: '/projects', icon: 'bi-kanban' },
          ...(hasActiveTeamLeadAppointment ? [{ label: 'My Team', path: '/work/my-team', icon: 'bi-people-fill' }] : []),
          { label: 'Deliverables', path: '/work/deliverables', icon: 'bi-cloud-arrow-up' },
          { label: 'Project Messages', path: '/work/messages', icon: 'bi-chat-dots' },
        ],
      },
      {
        group: 'Workforce',
        items: [
          { label: 'Attendance', path: '/hr/attendance', icon: 'bi-calendar-check' },
          { label: 'My Leave', path: '/hr/leaves', icon: 'bi-calendar-x' },
          { label: 'My Shift', path: '/hr/shifts/my', icon: 'bi-clock-history' },
          { label: 'Time Logs', path: '/work/time-logs', icon: 'bi-stopwatch' },
        ],
      },
      {
        group: 'Work & Reporting',
        items: [
          { label: 'Daily Reports', path: '/work/reports', icon: 'bi-journal-text' },
        ],
      },
      {
        group: 'Employee Resources',
        items: [
          { label: 'Onboarding Checklist', path: '/ops/lifecycle', icon: 'bi-door-open' },
          { label: 'My Documents', path: '/documents', icon: 'bi-folder2-lock' },
          { label: 'My Assets', path: '/ops/assets', icon: 'bi-laptop' },
          { label: 'My Performance', path: '/performance', icon: 'bi-graph-up-arrow' },
          { label: 'My Recognition', path: '/career/recognition', icon: 'bi-award' },
          { label: 'Learning Hub', path: '/learning', icon: 'bi-book' },
          { label: 'Skill Matrix', path: '/ops/skills', icon: 'bi-stars' },
        ],
      },
      {
        group: 'Communication',
        items: [
          { label: 'Meetings', path: '/meetings', icon: 'bi-camera-video' },
        ],
      },
      {
        group: 'My Account',
        items: [
          { label: 'My Profile', path: '/profile', icon: 'bi-person-circle' },
          { label: 'Settings', path: '/settings', icon: 'bi-gear' },
        ],
      },
    ];
  }

  const isPmOnly = has('project_manager') && !has('super_admin', 'hr', 'intern');

  const groups = [
    {
      group: 'Workspace',
      items: [
        { label: 'Overview & My Day', path: '/dashboard', icon: 'bi-grid-1x2-fill' },
        { label: 'Attendance', path: '/hr/attendance', icon: 'bi-calendar-check' },
        { label: 'Leave Requests', path: '/hr/leaves', icon: 'bi-calendar-x' },
        ...(has('super_admin', 'hr') ? [] : [{ label: 'My Shift', path: '/hr/shifts/my', icon: 'bi-clock-history' }]),
        { label: 'Meetings & Minutes', path: '/meetings', icon: 'bi-camera-video' },
        { label: 'Decision Register', path: '/decisions', icon: 'bi-journal-check' },
        { label: 'Notifications', path: '/notifications', icon: 'bi-bell' },
      ],
    },
    {
      group: 'Work & Delivery',
      items: [
        { label: 'Projects', path: '/projects', icon: 'bi-kanban' },
        ...(hasActiveTeamLeadAppointment ? [{ label: 'My Team', path: '/work/my-team', icon: 'bi-people-fill' }] : []),
        { label: 'Project Messages', path: '/work/messages', icon: 'bi-chat-dots' },
        { label: 'Tasks & Board', path: '/work/tasks', icon: 'bi-check2-square' },
        { label: 'Time Logs', path: '/work/time-logs', icon: 'bi-stopwatch' },
        { label: 'Sprints', path: '/work/sprints', icon: 'bi-lightning-charge' },
        { label: 'Daily Reports', path: '/work/reports', icon: 'bi-journal-text' },
        { label: 'Deliverables', path: '/work/deliverables', icon: 'bi-cloud-arrow-up' },
        ...(has('super_admin', 'hr', 'project_manager', 'team_lead') ? [{ label: 'Risks & Issues', path: '/ops/risks', icon: 'bi-exclamation-triangle' }] : []),
        ...(has('super_admin', 'hr', 'project_manager', 'team_lead') ? [{ label: 'Resource Finder', path: '/ops/resource-finder', icon: 'bi-person-lines-fill' }] : []),
        ...(has('super_admin', 'hr', 'project_manager', 'team_lead') ? [{ label: 'Team Availability', path: '/work/availability', icon: 'bi-person-workspace' }] : []),
        { label: 'Documents', path: '/documents', icon: 'bi-folder2-lock' },
        ...(has('super_admin', 'hr', 'project_manager', 'team_lead') && !isPmOnly ? [{ label: 'Teams', path: '/work/teams', icon: 'bi-people' }] : []),
        ...(has('super_admin', 'hr', 'project_manager') ? [{ label: 'Clients', path: '/work/clients', icon: 'bi-building' }] : []),
        ...(has('super_admin', 'hr', 'project_manager', 'team_lead') ? [{ label: 'Analytics & Reports', path: '/analytics', icon: 'bi-bar-chart-line' }] : []),
      ],
    },
    {
      group: isPmOnly ? 'Knowledge & Profile' : 'Growth & Career',
      items: [
        ...(!isPmOnly ? [
          { label: 'Learning Hub', path: '/learning', icon: 'bi-book' },
          { label: 'Skill Matrix', path: '/ops/skills', icon: 'bi-stars' },
        ] : []),
        { label: 'Knowledge Base', path: '/ops/knowledge', icon: 'bi-journal-bookmark' },
        ...(!isPmOnly ? [
          { label: 'My Assets', path: '/ops/assets', icon: 'bi-laptop' },
          { label: 'Onboarding & Exit', path: '/ops/lifecycle', icon: 'bi-door-open' },
          { label: 'Performance', path: '/performance', icon: 'bi-graph-up-arrow' },
          { label: 'Recognition', path: '/career/recognition', icon: 'bi-award' },
          { label: 'Certificates', path: '/career/certificates', icon: 'bi-patch-check' },
          { label: 'PPO & Career', path: '/career/ppo', icon: 'bi-briefcase' },
        ] : []),
        { label: 'My Profile', path: '/profile', icon: 'bi-person-circle' },
      ],
    },
  ];

  if (has('super_admin', 'hr', 'project_manager', 'team_lead')) {
    const hrItems = [];
    if (has('super_admin', 'hr', 'team_lead')) {
      hrItems.push({ label: 'Departments', path: '/org/departments', icon: 'bi-diagram-3-fill' });
    }
    if (has('super_admin', 'hr')) {
      hrItems.push(
        { label: 'Candidates', path: '/hr/candidates', icon: 'bi-person-lines-fill' },
        { label: 'Batches & Domains', path: '/hr/batches', icon: 'bi-collection' },
        { label: 'Interns', path: '/hr/interns', icon: 'bi-mortarboard-fill' },
        { label: 'Employees', path: '/hr/employees', icon: 'bi-person-badge-fill' },
        { label: 'Shifts', path: '/hr/shifts', icon: 'bi-clock-history' },
        { label: 'People & Roles', path: '/admin/users', icon: 'bi-people-fill' }
      );
    }
    if (hrItems.length) {
      groups.push({ group: 'People & HR', items: hrItems });
    }
  }

  if (has('super_admin')) {
    groups.push({
      group: 'Administration',
      items: [
        { label: 'Approval Queue', path: '/admin/approvals', icon: 'bi-person-check-fill' },
        { label: 'Global Search', path: '/admin/search', icon: 'bi-search' },
        { label: 'Audit Logs', path: '/admin/audit-logs', icon: 'bi-shield-check' },
        { label: 'System Governance', path: '/admin/system', icon: 'bi-sliders' },
      ],
    });
  }

  return groups;
};

const buildRoleNavigation = (roleSlugs, opts = {}) => buildGroupedNavigation(roleSlugs, opts).flatMap((g) => g.items);

const requireWorkspaceAuth = async (req, res, next) => {
  try {
    const basePath = req.baseUrl || '';
    const sessionUserId = req.session?.wsUser?.id;
    if (!sessionUserId) {
      return res.redirect(`${basePath}/login`);
    }

    const { Employee, Intern } = require('../models');
    const user = await User.findByPk(sessionUserId, {
      include: [
        { model: Role, as: 'roles', through: { attributes: [] } },
        { model: Employee, as: 'employeeProfile', attributes: ['id', 'approvalStatus', 'employmentStatus', 'convertedFromInternId'], required: false },
        { model: Intern, as: 'internProfile', attributes: ['id', 'completionStatus'], required: false },
      ],
    });

    if (!user || user.status !== 'active') {
      const msg = user?.status === 'blocked'
        ? 'Your+account+has+been+blocked.+Contact+the+Super+Admin.'
        : 'Account+is+inactive+or+pending+approval.';
      return req.session.destroy(() => {
        res.redirect(`${basePath}/login?error=${msg}`);
      });
    }

    const rawRoleSlugs = user.roles.map((r) => r.slug);
    const hasApprovedActiveEmployee = Boolean(
      user.employeeProfile
      && user.employeeProfile.approvalStatus === 'approved'
      && user.employeeProfile.employmentStatus === 'active'
    );
    const isConvertedEmployee = rawRoleSlugs.includes('intern')
      && hasApprovedActiveEmployee
      && (rawRoleSlugs.includes('employee') || user.internProfile?.completionStatus === 'converted');
    const roleSlugs = isConvertedEmployee
      ? Array.from(new Set([...rawRoleSlugs.filter((s) => s !== 'intern'), 'employee']))
      : rawRoleSlugs;
    const activeRoleObjects = user.roles.filter((r) => r.slug !== 'mentor' && roleSlugs.includes(r.slug));
    if (activeRoleObjects.length === 0) {
      return req.session.destroy(() => {
        res.status(403).render('error', {
          title: 'Access Denied',
          statusCode: 403,
          message: 'Standalone Mentor accounts are no longer supported in JD WorkSpace.',
        });
      });
    }
    const primaryRole = activeRoleObjects.slice().sort((a, b) => b.hierarchyLevel - a.hierarchyLevel)[0] || null;
    const ledTeams = await Team.findAll({
      where: { teamLeadId: user.id, status: 'active' },
      attributes: ['id', 'projectId', 'name'],
      order: [['projectId', 'ASC'], ['name', 'ASC']],
    }).catch(() => []);
    const hasActiveTeamLeadAppointment = ledTeams.length > 0;

    req.wsUser = {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      status: user.status,
      mustChangePassword: Boolean(user.mustChangePassword),
      lastLoginAt: user.lastLoginAt,
      roles: roleSlugs,
      roleNames: user.roles.map((r) => r.name),
      primaryRoleSlug: primaryRole ? primaryRole.slug : 'employee',
      primaryRoleName: primaryRole ? primaryRole.name : 'Member',
      ledTeams: ledTeams.map((t) => ({ id: t.id, projectId: t.projectId, name: t.name })),
      hasActiveTeamLeadAppointment,
    };

    res.locals.wsUser = req.wsUser;
    res.locals.wsLedTeams = req.wsUser.ledTeams;
    res.locals.wsNavGroups = buildGroupedNavigation(roleSlugs, { hasActiveTeamLeadAppointment });
    res.locals.wsNavItems = buildRoleNavigation(roleSlugs, { hasActiveTeamLeadAppointment });
    res.locals.wsCurrentPath = req.path;
    res.locals.wsUnreadNotifications = await Notification.count({
      where: { userId: user.id, isRead: false, deletedAt: null, dismissedAt: null },
    }).catch(() => 0);

    if (
      req.wsUser.mustChangePassword &&
      req.path !== '/profile/change-password' &&
      req.path !== '/logout'
    ) {
      return res.redirect(`${basePath}/profile/change-password`);
    }

    next();
  } catch (error) {
    next(error);
  }
};

const requireRoles = (...allowedRoles) => (req, res, next) => {
  const userRoles = req.wsUser?.roles || [];
  const allowed = allowedRoles.some((role) => userRoles.includes(role));
  if (!allowed) {
    return res.status(403).render('error', {
      title: 'Access Denied',
      statusCode: 403,
      message: 'You do not have permission to access this JD WorkSpace section.',
    });
  }
  next();
};

module.exports = {
  workspaceLoginRateLimiter,
  attachWorkspaceBasePath,
  workspaceCsrfProtection,
  requireWorkspaceAuth,
  requireRoles,
};
