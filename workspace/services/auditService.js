const crypto = require('crypto');
const { LoginHistory, AuditLog } = require('../models');

const SENSITIVE_KEYS = /password|secret|token|hash|smtp_pass/i;

const sanitizeAuditObj = (val) => {
  if (val === null || val === undefined) return null;
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(sanitizeAuditObj);
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (SENSITIVE_KEYS.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = sanitizeAuditObj(v);
    }
  }
  return out;
};

const formatIstTimestamp = (dateInput = new Date()) => {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
};

const getClientIp = (req) => {
  const raw = req?.ip || req?.socket?.remoteAddress || '';
  return String(raw).slice(0, 64) || null;
};

const getUserAgent = (req) => {
  const ua = req?.get ? (req.get('user-agent') || '') : '';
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

const recordAuditEvent = async ({
  req = null,
  actorUserId = null,
  actorName = null,
  actorRole = null,
  action,
  module = null,
  targetType = null,
  targetId = null,
  details = null,
  previousValue = null,
  newValue = null,
  reason = null,
  correlationId = null,
  transaction = null,
}) => {
  try {
    const resolvedActorId = actorUserId ?? req?.wsUser?.id ?? null;
    const resolvedActorName = actorName ?? req?.wsUser?.fullName ?? null;
    const resolvedActorRole = actorRole ?? req?.wsUser?.primaryRoleSlug ?? null;
    const resolvedCorrId = correlationId || (req?.get && req.get('x-request-id')) || crypto.randomUUID().slice(0, 16);

    const created = await AuditLog.create({
      actorUserId: resolvedActorId,
      actorName: resolvedActorName ? String(resolvedActorName).slice(0, 120) : null,
      actorRole: resolvedActorRole ? String(resolvedActorRole).slice(0, 60) : null,
      action: String(action).slice(0, 80),
      module: module ? String(module).slice(0, 60) : (targetType ? String(targetType).slice(0, 60) : null),
      targetType: targetType ? String(targetType).slice(0, 60) : null,
      targetId: targetId !== null && targetId !== undefined ? String(targetId).slice(0, 64) : null,
      details: sanitizeAuditObj(details),
      previousValue: sanitizeAuditObj(previousValue),
      newValue: sanitizeAuditObj(newValue),
      reason: reason ? String(reason).slice(0, 255) : null,
      correlationId: String(resolvedCorrId).slice(0, 64),
      ipAddress: req ? getClientIp(req) : null,
      createdAt: new Date(),
    }, transaction ? { transaction } : undefined);
    return created;
  } catch (error) {
    console.error('JD WorkSpace audit_logs write failed:', error.message);
    return null;
  }
};

const HUMAN_AUDIT_LABELS = {
  PROJECT_CREATED: 'Project Created',
  PROJECT_CONTROL_UPDATE: 'Project Updated',
  PROJECT_CONTROL_PAUSE: 'Project Paused',
  PROJECT_CONTROL_RESUME: 'Project Resumed',
  PROJECT_CONTROL_COMPLETE: 'Project Completed',
  PROJECT_CONTROL_CLOSE: 'Project Archived / Closed',
  PROJECT_CONTROL_DELETE: 'Project Permanently Deleted',
  PROJECT_CONTROL_REQUEST_EXPLANATION: 'PM Explanation Requested',
  PROJECT_MANAGER_ASSIGNED: 'Project Manager Assigned',
  PROJECT_MANAGER_REPLACED: 'Project Manager Replaced',
  PROJECT_MEMBER_ADDED: 'Project Member Added',
  PROJECT_MEMBER_REMOVED: 'Project Member Removed',
  OFFICIAL_DOC_UPLOADED: 'Official Document Uploaded',
  PROJECT_RISK_CREATED: 'Risk / Issue Logged',
  PROJECT_RISK_UPDATED: 'Risk / Issue Updated',
  PROJECT_MILESTONE_CREATED: 'Milestone Created',
  PROJECT_MILESTONE_UPDATED: 'Milestone Updated',
  TASK_CREATED: 'Task Created',
  TASK_UPDATED: 'Task Updated',
  TASK_REASSIGNED: 'Task Reassigned',
  TASK_CANCELLED: 'Task Cancelled',
  DELIVERABLE_SUBMITTED: 'Deliverable Submitted',
  DELIVERABLE_REVIEWED: 'Deliverable Reviewed',
};

const formatHumanAuditAction = (action) => {
  const key = String(action || '').trim();
  if (!key) return 'Activity Recorded';
  if (HUMAN_AUDIT_LABELS[key]) return HUMAN_AUDIT_LABELS[key];
  return key
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
};

module.exports = {
  recordLoginAttempt,
  recordAuditEvent,
  formatIstTimestamp,
  formatHumanAuditAction,
};
