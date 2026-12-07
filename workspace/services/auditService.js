const { LoginHistory, AuditLog } = require('../models');

const getClientIp = (req) => {
  const raw = req.ip || req.socket?.remoteAddress || '';
  return String(raw).slice(0, 64) || null;
};

const getUserAgent = (req) => {
  const ua = req.get('user-agent') || '';
  return String(ua).slice(0, 255) || null;
};

const recordLoginAttempt = async ({ req, userId = null, identifier, success, failureReason = null }) => {
  try {
    await LoginHistory.create({
      userId,
      identifier: String(identifier || '').slice(0, 254),
      success: Boolean(success),
      failureReason: failureReason ? String(failureReason).slice(0, 100) : null,
      ipAddress: getClientIp(req),
      userAgent: getUserAgent(req),
      createdAt: new Date(),
    });
  } catch (error) {
    console.error('JD WorkSpace login_history write failed:', error.message);
  }
};

const recordAuditEvent = async ({ req = null, actorUserId = null, action, targetType = null, targetId = null, details = null }) => {
  try {
    await AuditLog.create({
      actorUserId,
      action: String(action).slice(0, 80),
      targetType: targetType ? String(targetType).slice(0, 60) : null,
      targetId: targetId !== null && targetId !== undefined ? String(targetId).slice(0, 64) : null,
      details,
      ipAddress: req ? getClientIp(req) : null,
      createdAt: new Date(),
    });
  } catch (error) {
    console.error('JD WorkSpace audit_logs write failed:', error.message);
  }
};

module.exports = {
  recordLoginAttempt,
  recordAuditEvent,
};
