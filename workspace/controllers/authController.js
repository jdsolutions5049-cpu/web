const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { User, Role, PasswordResetToken, LoginHistory } = require('../models');
const { verifyPassword, hashPassword, validatePasswordStrength } = require('../services/passwordService');
const { recordLoginAttempt, recordAuditEvent, formatIstTimestamp } = require('../services/auditService');
const { enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');

const isProduction = process.env.NODE_ENV === 'production';
const WS_COOKIE_NAME = isProduction ? '__Host-jds.ws.sid' : 'jds.ws.sid';

exports.showLogin = (req, res) => {
  const basePath = req.baseUrl || '';
  if (req.session?.wsUser?.id) {
    return res.redirect(`${basePath}/dashboard`);
  }
  res.render('login', {
    title: 'Sign In',
    error: req.query.error ? String(req.query.error) : null,
  });
};

exports.login = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const identifier = String(req.body.identifier || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (!identifier || !password) {
    return res.status(400).render('login', {
      title: 'Sign In',
      error: 'Username or email and password are required.',
    });
  }

  try {
    const user = await User.scope('withPasswordHash').findOne({
      where: {
        [Op.or]: [{ username: identifier }, { email: identifier }],
      },
      include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
    });

    if (!user) {
      await recordLoginAttempt({
        req,
        userId: null,
        identifier,
        success: false,
        failureReason: 'user_not_found',
      });
      return res.status(401).render('login', {
        title: 'Sign In',
        error: 'Invalid credentials.',
      });
    }

    const passwordValid = await verifyPassword(password, user.passwordHash);
    if (!passwordValid) {
      await recordLoginAttempt({
        req,
        userId: user.id,
        identifier,
        success: false,
        failureReason: 'invalid_password',
      });
      const recentFails = await LoginHistory.count({
        where: {
          userId: user.id,
          success: false,
          createdAt: { [Op.gte]: new Date(Date.now() - 15 * 60 * 1000) },
        },
      }).catch(() => 0);
      if (recentFails >= 3 && user.email) {
        await enqueueEmail({
          recipientEmail: user.email,
          recipientUserId: user.id,
          templateKey: 'security_alert',
          vars: { title: 'Suspicious Login Activity', message: `${recentFails} failed sign-in attempts were detected on your JD WorkSpace account in the last 15 minutes.` },
          relatedType: 'user',
          relatedId: user.id,
          idempotencyKey: `sec_fail_${user.id}_${Math.floor(Date.now() / (15 * 60 * 1000))}`,
        }).catch(() => {});
      }
      return res.status(401).render('login', {
        title: 'Sign In',
        error: 'Invalid credentials.',
      });
    }

    if (user.status !== 'active') {
      const reason = `account_${user.status}`;
      await recordLoginAttempt({
        req,
        userId: user.id,
        identifier,
        success: false,
        failureReason: reason,
      });
      let statusMessage = 'Your account is inactive. Contact an administrator.';
      if (user.status === 'pending') {
        statusMessage = 'Your account is pending Super Admin approval.';
      } else if (user.status === 'blocked') {
        statusMessage = 'Your account has been blocked. Contact the Super Admin.';
      }
      return res.status(403).render('login', {
        title: 'Sign In',
        error: statusMessage,
      });
    }

    const nonMentorRoles = user.roles.map((r) => r.slug).filter((slug) => slug !== 'mentor');
    if (nonMentorRoles.length === 0) {
      await recordLoginAttempt({
        req,
        userId: user.id,
        identifier,
        success: false,
        failureReason: 'mentor_role_discontinued',
      });
      return res.status(403).render('login', {
        title: 'Sign In',
        error: 'Standalone Mentor accounts are no longer supported for Workspace login. Please coordinate via email or WhatsApp, or contact HR.',
      });
    }

    if (user.mustChangePassword && user.tempPasswordExpiresAt && new Date(user.tempPasswordExpiresAt) < new Date()) {
      await recordLoginAttempt({
        req,
        userId: user.id,
        identifier,
        success: false,
        failureReason: 'temp_password_expired',
      });
      return res.status(403).render('login', {
        title: 'Sign In',
        error: 'Your temporary password has expired. Please ask HR to resend your welcome credentials.',
      });
    }

    req.session.regenerate(async (regenError) => {
      if (regenError) return next(regenError);

      req.session.wsUser = { id: user.id };
      req.session.wsCsrfToken = crypto.randomBytes(32).toString('hex');

      const ipAddress = String(req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null;
      const userAgent = String((req.get && req.get('user-agent')) || '').slice(0, 255) || null;
      const [priorSuccessCount, seenDeviceCount] = await Promise.all([
        LoginHistory.count({ where: { userId: user.id, success: true } }).catch(() => 0),
        ipAddress && userAgent
          ? LoginHistory.count({ where: { userId: user.id, success: true, ipAddress, userAgent } }).catch(() => 0)
          : Promise.resolve(1),
      ]);
      if (priorSuccessCount > 0 && seenDeviceCount === 0 && user.email) {
        await enqueueEmail({
          recipientEmail: user.email,
          recipientUserId: user.id,
          templateKey: 'security_alert',
          vars: { title: 'New Device Sign-In', message: `A new sign-in to your JD WorkSpace account was detected from IP ${ipAddress || 'unknown'}.` },
          relatedType: 'user',
          relatedId: user.id,
        }).catch(() => {});
      }

      await user.update({ lastLoginAt: new Date() });
      await recordLoginAttempt({
        req,
        userId: user.id,
        identifier,
        success: true,
      });
      await recordAuditEvent({
        req,
        actorUserId: user.id,
        action: 'LOGIN_SUCCESS',
        targetType: 'user',
        targetId: user.id,
        details: { roles: user.roles.map((r) => r.slug) },
      });

      const targetPath = user.mustChangePassword
        ? `${basePath}/profile/change-password`
        : `${basePath}/dashboard`;

      req.session.save((saveError) => {
        if (saveError) return next(saveError);
        res.redirect(targetPath);
      });
    });
  } catch (error) {
    next(error);
  }
};

exports.logout = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const actorUserId = req.session?.wsUser?.id || null;

  if (actorUserId) {
    await recordAuditEvent({
      req,
      actorUserId,
      action: 'LOGOUT',
      targetType: 'user',
      targetId: actorUserId,
    });
  }

  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie(WS_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      path: '/',
    });
    res.redirect(`${basePath}/login`);
  });
};

exports.showForgotPassword = (req, res) => {
  res.render('forgot-password', {
    title: 'Forgot Password',
    notice: req.query.notice ? String(req.query.notice) : null,
    error: req.query.error ? String(req.query.error) : null,
  });
};

exports.requestPasswordReset = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const identifier = String(req.body.identifier || '').trim().toLowerCase();
  const genericMsg = 'If an active account matches that email or username, a one-time password reset link has been sent.';
  if (!identifier) {
    return res.redirect(`${basePath}/forgot-password?error=Please+enter+your+email+or+username.`);
  }
  try {
    const user = await User.findOne({
      where: { [Op.or]: [{ email: identifier }, { username: identifier }], status: 'active' },
      attributes: ['id', 'fullName', 'email', 'username'],
    });
    if (user && user.email) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      await PasswordResetToken.create({
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        createdAt: new Date(),
      });
      const resetUrl = `${getWorkspaceBaseUrl()}/reset-password?token=${rawToken}`;
      await enqueueEmail({
        recipientEmail: user.email,
        recipientUserId: user.id,
        templateKey: 'password_reset',
        vars: { fullName: user.fullName, resetUrl },
        relatedType: 'user',
        relatedId: user.id,
        triggeredBy: user.id,
        containsCredentials: true,
      }).catch(() => {});
      await recordAuditEvent({
        req,
        actorUserId: user.id,
        action: 'PASSWORD_RESET_REQUESTED',
        module: 'security',
        targetType: 'user',
        targetId: user.id,
      }).catch(() => {});
    }
    res.redirect(`${basePath}/forgot-password?notice=${encodeURIComponent(genericMsg)}`);
  } catch (error) {
    next(error);
  }
};

exports.showResetPassword = async (req, res) => {
  const token = String(req.query.token || '').trim();
  res.render('reset-password', {
    title: 'Reset Password',
    token,
    error: req.query.error ? String(req.query.error) : null,
  });
};

exports.resetPassword = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const token = String(req.body.token || '').trim();
  const newPassword = String(req.body.newPassword || '');
  const confirmPassword = String(req.body.confirmPassword || '');

  if (!token) return res.redirect(`${basePath}/forgot-password?error=Reset+token+is+missing.`);
  if (newPassword !== confirmPassword) {
    return res.redirect(`${basePath}/reset-password?token=${encodeURIComponent(token)}&error=Passwords+do+not+match.`);
  }
  const strengthError = typeof validatePasswordStrength === 'function' ? validatePasswordStrength(newPassword) : (newPassword.length < 8 ? 'Password must be at least 8 characters.' : null);
  if (strengthError) {
    return res.redirect(`${basePath}/reset-password?token=${encodeURIComponent(token)}&error=${encodeURIComponent(strengthError)}`);
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const row = await PasswordResetToken.findOne({ where: { tokenHash } });
    if (!row || row.usedAt || new Date(row.expiresAt) < new Date()) {
      return res.redirect(`${basePath}/forgot-password?error=Reset+link+is+invalid+or+expired.+Request+a+new+one.`);
    }

    const user = await User.findByPk(row.userId);
    if (!user || user.status !== 'active') {
      return res.redirect(`${basePath}/forgot-password?error=Account+is+not+active.`);
    }

    const passwordHash = await hashPassword(newPassword);
    await sequelize.transaction(async (transaction) => {
      await user.update({ passwordHash, mustChangePassword: false, tempPasswordExpiresAt: null }, { transaction });
      await row.update({ usedAt: new Date() }, { transaction });
      await sequelize.query('DELETE FROM workspace_sessions WHERE user_id = :id', { replacements: { id: user.id }, transaction });
    });

    await enqueueEmail({
      recipientEmail: user.email,
      recipientUserId: user.id,
      templateKey: 'password_changed',
      vars: { fullName: user.fullName, timestampIst: formatIstTimestamp(new Date()) },
      relatedType: 'user',
      relatedId: user.id,
      triggeredBy: user.id,
    }).catch(() => {});

    await recordAuditEvent({
      req,
      actorUserId: user.id,
      action: 'PASSWORD_RESET_COMPLETED',
      module: 'security',
      targetType: 'user',
      targetId: user.id,
    }).catch(() => {});

    res.redirect(`${basePath}/login?notice=${encodeURIComponent('Password reset successful. Sign in with your new password.')}`);
  } catch (error) {
    next(error);
  }
};
