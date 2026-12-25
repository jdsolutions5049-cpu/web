const crypto = require('crypto');
const { sequelize } = require('../config/database');
const { User, Role, Intern, Employee, Batch, Domain, Department, UserSkill, LoginHistory, AuditLog, SystemSetting } = require('../models');
const { hashPassword, verifyPassword } = require('../services/passwordService');
const { recordAuditEvent, formatIstTimestamp, formatHumanAuditAction } = require('../services/auditService');
const { enqueueEmail } = require('../services/mailService');

const validateNewPassword = (password) => {
  if (typeof password !== 'string' || password.length < 12) {
    return 'New password must be at least 12 characters long.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'New password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
};

exports.showProfile = async (req, res, next) => {
  try {
    const [fullUser, internProfile, employeeProfile, mySkills, sessionRows, loginHistory, activityHistory, prefRow, personalRow] = await Promise.all([
      User.findByPk(req.wsUser.id, { include: [{ model: Role, as: 'roles', through: { attributes: [] } }] }),
      Intern.findOne({
        where: { userId: req.wsUser.id },
        include: [
          { model: Batch, as: 'batch' },
          { model: Domain, as: 'domain' },
          { model: Department, as: 'department' },
          {
            model: User,
            as: 'mentor',
            attributes: ['id', 'fullName', 'email', 'phone'],
            include: [{ model: Employee, as: 'employeeProfile', attributes: ['designation', 'positionTitle'], required: false }],
          },
        ],
      }),
      Employee.findOne({
        where: { userId: req.wsUser.id },
        include: [{ model: User, as: 'reportingManager', attributes: ['id', 'fullName', 'email'] }],
      }),
      UserSkill.findAll({ where: { userId: req.wsUser.id }, order: [['skillName', 'ASC']], limit: 20 }),
      sequelize.query(
        'SELECT sid_hash, expires_at FROM workspace_sessions WHERE user_id = :id AND expires_at > :now ORDER BY expires_at DESC',
        { replacements: { id: req.wsUser.id, now: new Date() }, type: sequelize.QueryTypes.SELECT }
      ),
      LoginHistory.findAll({ where: { userId: req.wsUser.id }, order: [['createdAt', 'DESC']], limit: 10 }),
      AuditLog.findAll({ where: { actorUserId: req.wsUser.id }, order: [['createdAt', 'DESC']], limit: 15 }),
      SystemSetting.findOne({ where: { settingKey: `user_pref_${req.wsUser.id}` } }),
      SystemSetting.findOne({ where: { settingKey: `user_personal_${req.wsUser.id}` } }),
    ]);

    let preferences = { emailDigest: 'immediate', defaultLanding: '/dashboard' };
    try {
      if (prefRow?.settingValue) preferences = { ...preferences, ...JSON.parse(prefRow.settingValue) };
    } catch (_) {}
    let personalInfo = { bio: '', location: '', emergencyContact: '' };
    try {
      if (personalRow?.settingValue) personalInfo = { ...personalInfo, ...JSON.parse(personalRow.settingValue) };
    } catch (_) {}

    res.render('profile', {
      title: 'My Profile',
      fullUser,
      internProfile,
      employeeProfile,
      mySkills,
      personalInfo,
      activeSessions: sessionRows || [],
      currentSessionId: req.sessionID ? crypto.createHmac('sha256', process.env.SESSION_SECRET).update(String(req.sessionID)).digest('hex') : '',
      loginHistory,
      activityHistory,
      preferences,
      formatIstTimestamp,
      formatHumanAuditAction,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.showSettings = async (req, res, next) => {
  try {
    const [fullUser, sessionRows, loginHistory, prefRow] = await Promise.all([
      User.findByPk(req.wsUser.id, { attributes: ['id', 'status', 'lastLoginAt'] }),
      sequelize.query(
        'SELECT sid_hash, expires_at FROM workspace_sessions WHERE user_id = :id AND expires_at > :now ORDER BY expires_at DESC',
        { replacements: { id: req.wsUser.id, now: new Date() }, type: sequelize.QueryTypes.SELECT }
      ),
      LoginHistory.findAll({ where: { userId: req.wsUser.id }, order: [['createdAt', 'DESC']], limit: 8 }),
      SystemSetting.findOne({ where: { settingKey: `user_pref_${req.wsUser.id}` } }),
    ]);

    let preferences = { emailDigest: 'immediate', defaultLanding: '/dashboard' };
    try {
      if (prefRow?.settingValue) preferences = { ...preferences, ...JSON.parse(prefRow.settingValue) };
    } catch (_) {}

    res.render('settings', {
      title: 'Settings',
      fullUser,
      activeSessions: sessionRows || [],
      currentSessionId: req.sessionID ? crypto.createHmac('sha256', process.env.SESSION_SECRET).update(String(req.sessionID)).digest('hex') : '',
      loginHistory,
      preferences,
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.updatePreferences = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const returnTo = req.body.returnTo === '/settings' ? '/settings' : '/profile';
  const emailDigest = ['immediate', 'daily'].includes(req.body.emailDigest) ? req.body.emailDigest : 'immediate';
  const isSuperAdmin = Array.isArray(req.wsUser?.roles) && req.wsUser.roles.includes('super_admin');
  const allowedLandings = isSuperAdmin
    ? ['/dashboard', '/admin/projects', '/admin/users', '/decisions', '/meetings']
    : ['/dashboard', '/projects', '/work/tasks', '/work/messages', '/meetings', '/decisions'];
  const defaultLanding = allowedLandings.includes(req.body.defaultLanding)
    ? req.body.defaultLanding
    : '/dashboard';
  try {
    await SystemSetting.upsert({
      settingKey: `user_pref_${req.wsUser.id}`,
      settingValue: JSON.stringify({ emailDigest, defaultLanding }),
      updatedBy: req.wsUser.id,
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROFILE_PREFERENCES_UPDATED',
      module: 'profile',
      targetType: 'user',
      targetId: req.wsUser.id,
    }).catch(() => {});
    res.redirect(`${basePath}${returnTo}?notice=${encodeURIComponent('Preferences saved.')}`);
  } catch (error) {
    next(error);
  }
};

exports.revokeOtherSessions = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const returnTo = req.body.returnTo === '/settings' ? '/settings' : '/profile';
  try {
    const sidHash = req.sessionID ? crypto.createHmac('sha256', process.env.SESSION_SECRET).update(String(req.sessionID)).digest('hex') : '';
    await sequelize.query(
      'DELETE FROM workspace_sessions WHERE user_id = :id AND sid_hash != :sidHash',
      { replacements: { id: req.wsUser.id, sidHash } }
    );
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'OWN_SESSIONS_REVOKED',
      module: 'security',
      targetType: 'user',
      targetId: req.wsUser.id,
    }).catch(() => {});
    res.redirect(`${basePath}${returnTo}?notice=${encodeURIComponent('All other active sessions revoked.')}`);
  } catch (error) {
    next(error);
  }
};

exports.updateProfile = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const fullName = String(req.body.fullName || '').trim().slice(0, 120);
  const phone = String(req.body.phone || '').trim().slice(0, 32);
  const bio = String(req.body.bio || '').trim().slice(0, 500);
  const location = String(req.body.location || '').trim().slice(0, 120);
  const emergencyContact = String(req.body.emergencyContact || '').trim().slice(0, 120);

  if (!fullName) {
    return res.redirect(`${basePath}/profile?error=Full+name+is+required.`);
  }

  try {
    await User.update(
      { fullName, phone: phone || null },
      { where: { id: req.wsUser.id } }
    );
    await SystemSetting.upsert({
      settingKey: `user_personal_${req.wsUser.id}`,
      settingValue: JSON.stringify({ bio, location, emergencyContact }),
      updatedBy: req.wsUser.id,
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROFILE_UPDATED',
      targetType: 'user',
      targetId: req.wsUser.id,
    });
    res.redirect(`${basePath}/profile?notice=Profile+updated+successfully.`);
  } catch (error) {
    next(error);
  }
};

exports.showChangePassword = (req, res) => {
  res.render('change-password', {
    title: req.wsUser.mustChangePassword ? 'Set Your New Password' : 'Change Password',
    forced: req.wsUser.mustChangePassword,
    error: req.query.error ? String(req.query.error) : null,
  });
};

exports.changePassword = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const returnTo = req.body.returnTo === '/settings' ? '/settings' : '/profile/change-password';
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const confirmPassword = String(req.body.confirmPassword || '');

  if (newPassword !== confirmPassword) {
    return res.redirect(`${basePath}${returnTo}?error=New+passwords+do+not+match.`);
  }

  const strengthError = validateNewPassword(newPassword);
  if (strengthError) {
    return res.redirect(`${basePath}${returnTo}?error=${encodeURIComponent(strengthError)}`);
  }

  try {
    const user = await User.scope('withPasswordHash').findByPk(req.wsUser.id);
    if (!user) return res.redirect(`${basePath}/login`);

    const currentValid = await verifyPassword(currentPassword, user.passwordHash);
    if (!currentValid) {
      return res.redirect(`${basePath}${returnTo}?error=Current+password+is+incorrect.`);
    }

    const sameAsOld = await verifyPassword(newPassword, user.passwordHash);
    if (sameAsOld) {
      return res.redirect(`${basePath}${returnTo}?error=New+password+must+differ+from+your+current+password.`);
    }

    const passwordHash = await hashPassword(newPassword);
    await user.update({
      passwordHash,
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
    });

    await recordAuditEvent({
      req,
      actorUserId: user.id,
      action: 'PASSWORD_CHANGED',
      targetType: 'user',
      targetId: user.id,
    });

    if (user.email) {
      await enqueueEmail({
        recipientEmail: user.email,
        recipientUserId: user.id,
        templateKey: 'password_changed',
        vars: { fullName: user.fullName, timestampIst: formatIstTimestamp(new Date()) },
        relatedType: 'user',
        relatedId: user.id,
        triggeredBy: user.id,
      }).catch(() => {});
    }

    res.redirect(`${basePath}${returnTo === '/settings' ? '/settings' : '/dashboard'}?notice=Password+updated+successfully.`);
  } catch (error) {
    next(error);
  }
};
