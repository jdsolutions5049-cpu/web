const path = require('path');
const fs = require('fs');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Intern,
  Employee,
  Department,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  Document,
  Announcement,
  Notification,
} = require('../models');
const { UPLOAD_DIR } = require('../middleware/upload');
const { recordAuditEvent } = require('../services/auditService');
const { enqueueEmail } = require('../services/mailService');
const { getPmAuthorizedProjectAndMemberIds } = require('../services/projectScopeService');

const DOCUMENT_CATEGORIES = [
  'Resume',
  'Offer Letter',
  'Joining Documents',
  'Internship Agreement',
  'Project Report',
  'PPT',
  'Research Paper',
  'Task Attachments',
  'Evaluation Report',
  'Completion Documents',
  'Exit Documents',
];

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

// ==================== DOCUMENTS ====================
exports.listDocuments = async (req, res, next) => {
  try {
    const canManageAll = hasAnyRole(req, 'super_admin', 'hr');
    const where = canManageAll ? {} : { ownerUserId: req.wsUser.id };

    const [documents, users] = await Promise.all([
      Document.findAll({
        where,
        include: [
          { model: User, as: 'owner', attributes: ['id', 'fullName', 'username'] },
          { model: User, as: 'uploader', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      canManageAll
        ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] })
        : [],
    ]);

    res.render('communication/documents', {
      title: 'Private Documents',
      documents,
      users,
      categories: DOCUMENT_CATEGORIES,
      canManageAll,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.uploadDocument = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const file = req.uploadedDocument;
  if (!file) return res.redirect(`${basePath}/documents?error=No+file+uploaded.`);

  const canManageAll = hasAnyRole(req, 'super_admin', 'hr');
  const ownerUserId = canManageAll && req.body.ownerUserId ? Number(req.body.ownerUserId) : req.wsUser.id;
  const title = String(req.body.title || file.fileName).trim().slice(0, 180);
  const category = DOCUMENT_CATEGORIES.includes(req.body.category) ? req.body.category : 'Joining Documents';

  try {
    const previousCount = await Document.count({ where: { ownerUserId, category, title } });
    const doc = await Document.create({
      title,
      category,
      ownerUserId,
      uploadedBy: req.wsUser.id,
      fileName: file.fileName,
      storageKey: file.storageKey,
      mimeType: file.mimeType,
      fileSize: file.fileSize,
      versionNumber: previousCount + 1,
      verificationStatus: 'Pending',
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'DOCUMENT_UPLOADED',
      targetType: 'document',
      targetId: doc.id,
      details: { category, ownerUserId, version: doc.versionNumber },
    });

    res.redirect(`${basePath}/documents?notice=Document+uploaded+securely.`);
  } catch (error) {
    next(error);
  }
};

exports.downloadDocument = async (req, res, next) => {
  try {
    const doc = await Document.findByPk(req.params.id);
    if (!doc) {
      return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Document not found.' });
    }

    const canAccess = hasAnyRole(req, 'super_admin', 'hr') || doc.ownerUserId === req.wsUser.id;
    if (!canAccess) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You do not have permission to download this private document.',
      });
    }

    const resolvedPath = path.resolve(UPLOAD_DIR, doc.storageKey);
    if (!resolvedPath.startsWith(path.resolve(UPLOAD_DIR)) || !fs.existsSync(resolvedPath)) {
      return res.status(404).render('error', { title: 'File Missing', statusCode: 404, message: 'Document file is unavailable.' });
    }

    res.set('X-Content-Type-Options', 'nosniff');
    res.download(resolvedPath, doc.fileName);
  } catch (error) {
    next(error);
  }
};

exports.verifyDocument = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const status = req.body.status === 'Verified' ? 'Verified' : (req.body.status === 'Rejected' ? 'Rejected' : null);
  if (!status) return res.redirect(`${basePath}/documents?error=Invalid+verification+status.`);

  try {
    const doc = await Document.findByPk(req.params.id);
    if (!doc) return res.redirect(`${basePath}/documents?error=Document+not+found.`);

    await doc.update({
      verificationStatus: status,
      verifiedBy: req.wsUser.id,
      verifiedAt: new Date(),
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: `DOCUMENT_${status.toUpperCase()}`,
      targetType: 'document',
      targetId: doc.id,
    });

    res.redirect(`${basePath}/documents?notice=Document+marked+${status}.`);
  } catch (error) {
    next(error);
  }
};

// ==================== ANNOUNCEMENTS & NOTIFICATIONS ====================
const isSafeNotificationUrl = (raw) => {
  const val = String(raw || '').trim();
  if (!val) return false;
  if (/^\s*(javascript|data|vbscript):/i.test(val)) return false;
  return val.startsWith('/') || /^https?:\/\//i.test(val);
};

const getScopedRecipientIds = async (req) => {
  const roles = req.wsUser.roles;
  if (roles.includes('super_admin')) {
    const users = await User.findAll({ where: { status: 'active' }, attributes: ['id'] });
    return new Set(users.map((u) => u.id));
  }
  if (roles.includes('hr')) {
    const users = await User.findAll({
      where: { status: 'active' },
      include: [{
        model: Role,
        as: 'roles',
        where: { slug: { [Op.in]: ['project_manager', 'team_lead', 'employee', 'intern'] } },
        required: true,
        through: { attributes: [] },
      }],
      attributes: ['id'],
    });
    return new Set(users.map((u) => u.id));
  }

  const allowedIds = new Set();
  if (roles.includes('project_manager')) {
    const { memberIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
    memberIds.forEach((id) => allowedIds.add(id));
  }
  if (roles.includes('team_lead')) {
    const teams = await Team.findAll({ where: { teamLeadId: req.wsUser.id }, attributes: ['id'] });
    const teamIds = teams.map((t) => t.id);
    if (teamIds.length) {
      const members = await TeamMember.findAll({ where: { teamId: { [Op.in]: teamIds } }, attributes: ['userId'] });
      members.forEach((m) => allowedIds.add(m.userId));
    }
  }
  return allowedIds;
};

exports.notificationsPage = async (req, res, next) => {
  try {
    const canPublish = hasAnyRole(req, 'super_admin', 'hr');
    const canDirectNotify = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const allowedRecipientIds = canDirectNotify ? Array.from(await getScopedRecipientIds(req)) : [];

    const [notifications, announcements, eligibleRecipients] = await Promise.all([
      Notification.findAll({
        where: { userId: req.wsUser.id, deletedAt: null, dismissedAt: null },
        include: [{ model: User, as: 'sender', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
      Announcement.findAll({
        include: [{ model: User, as: 'author', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 20,
      }),
      allowedRecipientIds.length
        ? User.findAll({
          where: { id: { [Op.in]: allowedRecipientIds }, status: 'active' },
          attributes: ['id', 'fullName', 'username'],
          order: [['fullName', 'ASC']],
          limit: 150,
        })
        : [],
    ]);

    res.render('communication/notifications', {
      title: 'Notification Center & Announcements',
      notifications,
      announcements,
      eligibleRecipients,
      canPublish,
      canDirectNotify,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.sendDirectNotification = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  if (!hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead')) {
    return res.status(403).render('error', {
      title: 'Access Denied',
      statusCode: 403,
      message: 'You are not authorized to send direct notifications.',
    });
  }

  const rawSingle = req.body.recipientUserId ? [req.body.recipientUserId] : [];
  const rawMulti = Array.isArray(req.body.recipientUserIds)
    ? req.body.recipientUserIds
    : (req.body.recipientUserIds ? [req.body.recipientUserIds] : []);
  let recipientIds = Array.from(new Set([...rawSingle, ...rawMulti].map(Number).filter((n) => Number.isFinite(n) && n > 0)));

  const title = String(req.body.title || '').trim().slice(0, 180);
  const message = String(req.body.message || '').trim().slice(0, 500);
  const priority = ['Normal', 'High', 'Important', 'Urgent'].includes(req.body.priority) ? req.body.priority : 'Normal';
  const linkPathRaw = String(req.body.linkPath || '/notifications').trim().slice(0, 255) || '/notifications';
  if (!isSafeNotificationUrl(linkPathRaw)) {
    return res.status(400).render('error', { title: 'Invalid Link', statusCode: 400, message: 'Unsafe notification URL scheme is not permitted.' });
  }

  // Parse multiple links if provided
  const rawTitles = Array.isArray(req.body.linkTitles) ? req.body.linkTitles : (req.body.linkTitles ? [req.body.linkTitles] : []);
  const rawUrls = Array.isArray(req.body.linkUrls) ? req.body.linkUrls : (req.body.linkUrls ? [req.body.linkUrls] : []);
  const linksJson = [];
  for (let i = 0; i < rawUrls.length; i += 1) {
    const u = String(rawUrls[i] || '').trim();
    if (!u) continue;
    if (!isSafeNotificationUrl(u)) {
      return res.status(400).render('error', { title: 'Invalid Link', statusCode: 400, message: 'Unsafe notification link URL scheme is not permitted.' });
    }
    linksJson.push({ title: String(rawTitles[i] || 'Open Link').trim().slice(0, 80), url: u.slice(0, 255) });
  }

  const targetScope = String(req.body.targetScope || 'direct').trim();
  const dedupeKey = req.body.dedupeKey ? String(req.body.dedupeKey).trim().slice(0, 120) : null;

  try {
    if (targetScope === 'company') {
      if (!hasAnyRole(req, 'super_admin')) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only Super Admin can send company-wide notifications.' });
      }
      const allActive = await User.findAll({ where: { status: 'active' }, attributes: ['id'] });
      recipientIds = allActive.map((u) => u.id);
    } else if (targetScope === 'team' && req.body.targetTeamId) {
      const members = await TeamMember.findAll({ where: { teamId: Number(req.body.targetTeamId) }, attributes: ['userId'] });
      recipientIds = members.map((m) => m.userId);
    } else if (targetScope === 'department' && req.body.targetDepartmentId) {
      if (!hasAnyRole(req, 'super_admin', 'hr')) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only Super Admin or HR can target a whole department.' });
      }
      const deptId = Number(req.body.targetDepartmentId);
      const [emps, ints] = await Promise.all([
        Employee.findAll({ where: { departmentId: deptId }, attributes: ['userId'] }),
        Intern.findAll({ where: { departmentId: deptId }, attributes: ['userId'] }),
      ]);
      recipientIds = Array.from(new Set([...emps.map((e) => e.userId), ...ints.map((i) => i.userId)]));
    }

    if (!recipientIds.length || !title || !message) {
      return res.redirect(`${req.body.returnTo || `${basePath}/notifications`}?error=Recipient(s),+title,+and+message+are+required.`);
    }

    const allowedIds = await getScopedRecipientIds(req);
    const unauthorizedTarget = recipientIds.find((id) => !allowedIds.has(id));
    if (unauthorizedTarget) {
      return res.status(403).render('error', {
        title: 'Out of Scope',
        statusCode: 403,
        message: 'You are not authorized to notify one or more users outside your assigned scope.',
      });
    }

    const sendEmailFlag = req.body.sendEmail === '1';
    const createdIds = [];
    for (const uid of recipientIds) {
      if (dedupeKey) {
        const existing = await Notification.findOne({ where: { userId: uid, dedupeKey } });
        if (existing) continue;
      }
      const notif = await Notification.create({
        userId: uid,
        senderUserId: req.wsUser.id,
        notificationType: recipientIds.length > 1 || ['team', 'department', 'company'].includes(targetScope) ? 'group' : 'direct',
        priority,
        deliveryStatus: 'InApp',
        dedupeKey,
        targetScope,
        linksJson: linksJson.length ? linksJson : null,
        title,
        message,
        linkPath: linkPathRaw,
        isRead: false,
        createdAt: new Date(),
      });
      createdIds.push(notif.id);

      if (sendEmailFlag) {
        const u = await User.findByPk(uid, { attributes: ['id', 'email'] });
        if (u?.email) {
          await enqueueEmail({
            recipientEmail: u.email,
            recipientUserId: u.id,
            templateKey: 'notification_email',
            vars: { priority, title, message },
            relatedType: 'notification',
            relatedId: notif.id,
            triggeredBy: req.wsUser.id,
          }).catch(() => {});
        }
      }
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'NOTIFICATION_DISPATCHED',
      module: 'notifications',
      targetType: 'notification',
      targetId: createdIds[0] || null,
      details: { recipientCount: createdIds.length, targetScope, priority, sendEmail: sendEmailFlag },
    });

    const redirectBase = req.body.returnTo || `${basePath}/notifications`;
    res.redirect(`${redirectBase}?notice=${encodeURIComponent(`Notification delivered to ${createdIds.length} recipient(s).`)}`);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${req.body.returnTo || `${basePath}/notifications`}?notice=Duplicate+notification+prevented.`);
    }
    next(error);
  }
};

exports.editNotification = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 180);
  const message = String(req.body.message || '').trim().slice(0, 500);
  if (!title || !message) {
    return res.redirect(`${basePath}/notifications?error=Title+and+message+are+required.`);
  }

  try {
    const notif = await Notification.findByPk(req.params.id);
    if (!notif || notif.deletedAt) return res.redirect(`${basePath}/notifications?error=Notification+not+found+or+already+archived.`);
    if (notif.senderUserId !== req.wsUser.id) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the original sender can edit this notification.',
      });
    }

    const prev = { title: notif.title, message: notif.message, priority: notif.priority };
    const nextPriority = ['Normal', 'High', 'Important', 'Urgent'].includes(req.body.priority) ? req.body.priority : notif.priority;
    const history = Array.isArray(notif.editHistoryJson) ? [...notif.editHistoryJson] : [];
    history.push({ ...prev, editedAt: new Date().toISOString() });

    await notif.update({
      title,
      message,
      priority: nextPriority,
      editedAt: new Date(),
      editCount: Number(notif.editCount || 0) + 1,
      editHistoryJson: history,
    });

    await recordAuditEvent({
      req,
      action: 'NOTIFICATION_EDITED',
      module: 'notifications',
      targetType: 'notification',
      targetId: notif.id,
      previousValue: prev,
      newValue: { title, message, priority: nextPriority },
    });

    res.redirect(`${req.body.returnTo || `${basePath}/notifications`}?notice=Notification+updated+(edit+history+preserved).`);
  } catch (error) {
    next(error);
  }
};

exports.deleteNotification = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const returnTo = String(req.body.returnTo || `${basePath}/admin/notifications`).startsWith('/') ? String(req.body.returnTo || `${basePath}/admin/notifications`) : `${basePath}/admin/notifications`;
  const deleteReason = String(req.body.deleteReason || '').trim().slice(0, 255) || null;
  try {
    const notif = await Notification.findByPk(req.params.id);
    if (!notif) return res.redirect(`${returnTo}?error=Notification+not+found.`);

    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    if (notif.senderUserId !== req.wsUser.id && !isSuperAdmin) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the original sender or Super Admin can delete this notification.',
      });
    }

    if (notif.deletedAt) {
      return res.redirect(`${returnTo}?notice=Notification+is+already+archived.`);
    }

    const prev = {
      title: notif.title,
      message: notif.message,
      priority: notif.priority,
      senderUserId: notif.senderUserId,
      recipientUserId: notif.userId,
      createdAt: notif.createdAt,
      editCount: notif.editCount,
    };
    const now = new Date();
    await notif.update({
      deletedAt: now,
      deletedBy: req.wsUser.id,
      deleteReason,
    });

    await recordAuditEvent({
      req,
      action: 'NOTIFICATION_DELETED',
      module: 'notifications',
      targetType: 'notification',
      targetId: notif.id,
      previousValue: prev,
      newValue: { deletedAt: now.toISOString(), deletedBy: req.wsUser.id, deleteReason },
      reason: deleteReason,
    });

    res.redirect(`${returnTo}?notice=Notification+archived+and+recorded+in+audit+history.`);
  } catch (error) {
    next(error);
  }
};

exports.dismissNotification = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const notif = await Notification.findByPk(req.params.id);
    if (!notif) return res.redirect(`${basePath}/notifications?error=Notification+not+found.`);
    if (notif.userId !== req.wsUser.id) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'You can only dismiss notifications from your own inbox.',
      });
    }
    if (!notif.dismissedAt) {
      await notif.update({ dismissedAt: new Date(), isRead: true, readAt: notif.readAt || new Date() });
      await recordAuditEvent({
        req,
        action: 'NOTIFICATION_DISMISSED',
        module: 'notifications',
        targetType: 'notification',
        targetId: notif.id,
        newValue: { dismissedBy: req.wsUser.id },
      });
    }
    res.redirect(`${basePath}/notifications?notice=Notification+dismissed+from+your+inbox.`);
  } catch (error) {
    next(error);
  }
};

exports.adminNotificationControlPage = async (req, res, next) => {
  try {
    const [users, teams, departments, sentNotifications, archivedNotifications] = await Promise.all([
      User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 200 }),
      Team.findAll({ where: { status: 'active' }, order: [['name', 'ASC']] }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Notification.findAll({
        where: { senderUserId: { [Op.ne]: null }, deletedAt: null },
        include: [
          { model: User, as: 'sender', attributes: ['id', 'fullName'] },
          { model: User, as: 'user', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 60,
      }),
      Notification.findAll({
        where: { deletedAt: { [Op.ne]: null } },
        include: [
          { model: User, as: 'sender', attributes: ['id', 'fullName'] },
          { model: User, as: 'user', attributes: ['id', 'fullName'] },
          { model: User, as: 'deletedByUser', attributes: ['id', 'fullName'] },
        ],
        order: [['deletedAt', 'DESC']],
        limit: 60,
      }),
    ]);

    res.render('admin/notifications', {
      title: 'Notification Control Center',
      users,
      teams,
      departments,
      sentNotifications,
      archivedNotifications,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createAnnouncement = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 180);
  const body = String(req.body.body || '').trim().slice(0, 3000);
  const audience = ['All', 'Interns', 'Employees'].includes(req.body.audience) ? req.body.audience : 'All';
  const priority = ['Normal', 'Important', 'Urgent'].includes(req.body.priority) ? req.body.priority : 'Normal';

  if (!title || !body) {
    return res.redirect(`${basePath}/notifications?error=Title+and+message+are+required.`);
  }

  try {
    const announcement = await Announcement.create({
      title,
      body,
      audience,
      priority,
      createdBy: req.wsUser.id,
    });

    const roleFilter = audience === 'Interns'
      ? ['intern']
      : (audience === 'Employees' ? ['super_admin', 'hr', 'project_manager', 'team_lead', 'employee'] : null);

    const recipients = await User.findAll({
      where: { status: 'active' },
      include: roleFilter
        ? [{ model: Role, as: 'roles', where: { slug: { [Op.in]: roleFilter } }, required: true, through: { attributes: [] } }]
        : [],
      attributes: ['id'],
    });

    if (recipients.length) {
      const now = new Date();
      await Notification.bulkCreate(
        recipients.map((u) => ({
          userId: u.id,
          title: `[${priority}] ${title}`,
          message: body.slice(0, 480),
          linkPath: '/notifications',
          isRead: false,
          createdAt: now,
        }))
      );
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'ANNOUNCEMENT_PUBLISHED',
      targetType: 'announcement',
      targetId: announcement.id,
      details: { audience, priority, recipientCount: recipients.length },
    });

    res.redirect(`${basePath}/notifications?notice=Announcement+published+to+${recipients.length}+users.`);
  } catch (error) {
    next(error);
  }
};

exports.markNotificationRead = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    await Notification.update(
      { isRead: true, readAt: new Date() },
      { where: { id: req.params.id, userId: req.wsUser.id } }
    );
    res.redirect(`${basePath}/notifications`);
  } catch (error) {
    next(error);
  }
};

exports.markAllRead = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    await Notification.update(
      { isRead: true, readAt: new Date() },
      { where: { userId: req.wsUser.id, isRead: false } }
    );
    res.redirect(`${basePath}/notifications?notice=All+notifications+marked+read.`);
  } catch (error) {
    next(error);
  }
};

exports.deleteAllMyNotifications = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const deletedCount = await sequelize.transaction(async (transaction) => {
      return Notification.destroy({
        where: { userId: req.wsUser.id },
        transaction,
      });
    });
    await recordAuditEvent({
      req,
      action: 'NOTIFICATIONS_BULK_DELETED',
      module: 'notifications',
      targetType: 'user',
      targetId: req.wsUser.id,
      newValue: { deletedCount },
    }).catch(() => {});
    res.redirect(`${basePath}/notifications?notice=${encodeURIComponent(`Deleted ${deletedCount} notification(s).`)}`);
  } catch (error) {
    next(error);
  }
};
