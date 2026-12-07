const crypto = require('crypto');
const { createRateLimiter, sameToken } = require('../../middleware/security');
const { User, Role } = require('../models');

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

  const provided = req.get('x-csrf-token') || req.body?._csrf;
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

const buildRoleNavigation = (roleSlugs) => {
  const has = (...slugs) => slugs.some((s) => roleSlugs.includes(s));
  const items = [
    { label: 'Overview', path: '/dashboard', icon: 'bi-grid-1x2-fill' },
    { label: 'Projects & Tasks', path: '/projects', icon: 'bi-kanban' },
  ];

  if (has('super_admin', 'hr')) {
    items.push({ label: 'Departments', path: '/org/departments', icon: 'bi-diagram-3-fill' });
    items.push({ label: 'Candidates', path: '/hr/candidates', icon: 'bi-person-lines-fill' });
    items.push({ label: 'Batches & Domains', path: '/hr/batches', icon: 'bi-collection' });
    items.push({ label: 'Interns', path: '/hr/interns', icon: 'bi-mortarboard-fill' });
    items.push({ label: 'Employees', path: '/hr/employees', icon: 'bi-person-badge-fill' });
    items.push({ label: 'People & Roles', path: '/admin/users', icon: 'bi-people-fill' });
  } else {
    if (has('project_manager', 'team_lead', 'mentor')) {
      items.push({ label: 'Departments', path: '/org/departments', icon: 'bi-diagram-3-fill' });
    }
    if (has('mentor')) {
      items.push({ label: 'Assigned Interns', path: '/hr/interns', icon: 'bi-mortarboard-fill' });
    }
  }

  items.push({ label: 'My Profile', path: '/profile', icon: 'bi-person-circle' });

  if (has('super_admin')) {
    items.push({ label: 'Audit Logs', path: '/admin/audit-logs', icon: 'bi-shield-check' });
    items.push({ label: 'System Governance', path: '/admin/system', icon: 'bi-sliders' });
  }

  return items;
};

const requireWorkspaceAuth = async (req, res, next) => {
  try {
    const basePath = req.baseUrl || '';
    const sessionUserId = req.session?.wsUser?.id;
    if (!sessionUserId) {
      return res.redirect(`${basePath}/login`);
    }

    const user = await User.findByPk(sessionUserId, {
      include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
    });

    if (!user || user.status !== 'active') {
      return req.session.destroy(() => {
        res.redirect(`${basePath}/login?error=Account+is+inactive+or+unavailable.`);
      });
    }

    const roleSlugs = user.roles.map((r) => r.slug);
    const primaryRole = user.roles.slice().sort((a, b) => b.hierarchyLevel - a.hierarchyLevel)[0] || null;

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
      primaryRoleName: primaryRole ? primaryRole.name : 'Member',
    };

    res.locals.wsUser = req.wsUser;
    res.locals.wsNavItems = buildRoleNavigation(roleSlugs);
    res.locals.wsCurrentPath = req.path;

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
