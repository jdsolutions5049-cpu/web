const { User, Intern, Employee, Batch, Domain } = require('../models');
const { hashPassword, verifyPassword } = require('../services/passwordService');
const { recordAuditEvent } = require('../services/auditService');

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
    const [internProfile, employeeProfile] = await Promise.all([
      Intern.findOne({
        where: { userId: req.wsUser.id },
        include: [
          { model: Batch, as: 'batch' },
          { model: Domain, as: 'domain' },
          { model: User, as: 'mentor', attributes: ['id', 'fullName', 'email'] },
        ],
      }),
      Employee.findOne({
        where: { userId: req.wsUser.id },
        include: [{ model: User, as: 'reportingManager', attributes: ['id', 'fullName', 'email'] }],
      }),
    ]);

    res.render('profile', {
      title: 'My Profile',
      internProfile,
      employeeProfile,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.updateProfile = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const fullName = String(req.body.fullName || '').trim().slice(0, 120);
  const phone = String(req.body.phone || '').trim().slice(0, 32);

  if (!fullName) {
    return res.redirect(`${basePath}/profile?error=Full+name+is+required.`);
  }

  try {
    await User.update(
      { fullName, phone: phone || null },
      { where: { id: req.wsUser.id } }
    );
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
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const confirmPassword = String(req.body.confirmPassword || '');

  if (newPassword !== confirmPassword) {
    return res.redirect(`${basePath}/profile/change-password?error=New+passwords+do+not+match.`);
  }

  const strengthError = validateNewPassword(newPassword);
  if (strengthError) {
    return res.redirect(`${basePath}/profile/change-password?error=${encodeURIComponent(strengthError)}`);
  }

  try {
    const user = await User.scope('withPasswordHash').findByPk(req.wsUser.id);
    if (!user) return res.redirect(`${basePath}/login`);

    const currentValid = await verifyPassword(currentPassword, user.passwordHash);
    if (!currentValid) {
      return res.redirect(`${basePath}/profile/change-password?error=Current+password+is+incorrect.`);
    }

    const sameAsOld = await verifyPassword(newPassword, user.passwordHash);
    if (sameAsOld) {
      return res.redirect(`${basePath}/profile/change-password?error=New+password+must+differ+from+your+current+password.`);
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

    res.redirect(`${basePath}/dashboard?notice=Password+updated+successfully.`);
  } catch (error) {
    next(error);
  }
};
