const crypto = require('crypto');
const { Op } = require('sequelize');
const { User, Role } = require('../models');
const { verifyPassword } = require('../services/passwordService');
const { recordLoginAttempt, recordAuditEvent } = require('../services/auditService');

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
      const statusMessage = user.status === 'pending'
        ? 'Your account is pending activation. Contact HR or an administrator.'
        : 'Your account is inactive. Contact an administrator.';
      return res.status(403).render('login', {
        title: 'Sign In',
        error: statusMessage,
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
