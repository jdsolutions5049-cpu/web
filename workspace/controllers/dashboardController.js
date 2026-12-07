const {
  User,
  Role,
  LoginHistory,
  AuditLog,
  Candidate,
  Batch,
  Intern,
  Employee,
  Domain,
} = require('../models');

exports.homeRedirect = (req, res) => {
  const basePath = req.baseUrl || '';
  if (req.session?.wsUser?.id) {
    return res.redirect(`${basePath}/dashboard`);
  }
  res.redirect(`${basePath}/login`);
};

exports.dashboard = async (req, res, next) => {
  try {
    const recentLogins = await LoginHistory.findAll({
      where: { userId: req.wsUser.id },
      order: [['createdAt', 'DESC']],
      limit: 5,
    });

    const isPrivileged = req.wsUser.roles.some((r) => r === 'super_admin' || r === 'hr');
    let metrics = null;
    if (isPrivileged) {
      const [totalUsers, activeEmployees, activeInterns, activeBatches, selectedCandidates] = await Promise.all([
        User.count(),
        Employee.count({ where: { employmentStatus: 'active' } }),
        Intern.count({ where: { completionStatus: ['onboarding', 'active'] } }),
        Batch.count({ where: { status: 'active' } }),
        Candidate.count({ where: { status: ['Selected', 'Joining Confirmed'] } }),
      ]);
      metrics = { totalUsers, activeEmployees, activeInterns, activeBatches, selectedCandidates };
    }

    const internProfile = req.wsUser.roles.includes('intern')
      ? await Intern.findOne({
        where: { userId: req.wsUser.id },
        include: [
          { model: Domain, as: 'domain' },
          { model: Batch, as: 'batch' },
          { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
        ],
      })
      : null;

    res.render('dashboard', {
      title: 'Dashboard',
      recentLogins,
      metrics,
      internProfile,
      notice: req.query.notice ? String(req.query.notice) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.projects = (req, res) => {
  res.render('projects', {
    title: 'Projects & Tasks',
  });
};

exports.listUsers = async (req, res, next) => {
  try {
    const users = await User.findAll({
      include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
      order: [['createdAt', 'DESC']],
    });
    const roles = await Role.findAll({ order: [['hierarchyLevel', 'DESC']] });

    res.render('users', {
      title: 'People & Roles',
      users,
      roles,
    });
  } catch (error) {
    next(error);
  }
};

exports.auditLogs = async (req, res, next) => {
  try {
    const [logs, logins] = await Promise.all([
      AuditLog.findAll({
        include: [{ model: User, as: 'actor', attributes: ['id', 'username', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
      LoginHistory.findAll({
        include: [{ model: User, as: 'user', attributes: ['id', 'username', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
    ]);

    res.render('audit-logs', {
      title: 'Audit Logs',
      logs,
      logins,
    });
  } catch (error) {
    next(error);
  }
};

exports.systemGovernance = async (req, res, next) => {
  try {
    const roles = await Role.findAll({ order: [['hierarchyLevel', 'DESC']] });
    res.render('system', {
      title: 'System Governance',
      roles,
    });
  } catch (error) {
    next(error);
  }
};
