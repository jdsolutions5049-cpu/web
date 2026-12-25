const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  TaskTicket,
  TaskTicketComment,
  Task,
  Project,
  User,
  Notification,
} = require('../models');
const { recordAuditEvent } = require('../services/auditService');
const { enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');

const TICKET_CATEGORIES = [
  'Task Requirement Clarification',
  'Technical Error',
  'Blocked / Dependency',
  'Access or Permission Issue',
  'Reference Material Issue',
  'Other Task-Related Problem',
];

const TICKET_STATUSES = [
  'Open',
  'In Progress',
  'Waiting for Intern',
  'Resolved',
  'Closed',
];

const getUserRoleSet = (req) => new Set((req.wsUser?.roles || []).map((r) => String(r).toLowerCase()));

const canAccessTicket = (req, ticket) => {
  if (!ticket || !req.wsUser) return false;
  const roles = getUserRoleSet(req);
  if (roles.has('super_admin')) return true;
  const uid = Number(req.wsUser.id);
  if (Number(ticket.raisedByUserId) === uid) return true;
  if (Number(ticket.assignedPmUserId) === uid) return true;
  if (ticket.project && Number(ticket.project.projectManagerId) === uid) return true;
  return false;
};

const canManageTicketStatus = (req, ticket) => {
  if (!ticket || !req.wsUser) return false;
  const roles = getUserRoleSet(req);
  if (roles.has('super_admin')) return true;
  const uid = Number(req.wsUser.id);
  if (roles.has('project_manager') && (Number(ticket.assignedPmUserId) === uid || (ticket.project && Number(ticket.project.projectManagerId) === uid))) {
    return true;
  }
  return false;
};

const generateTicketCode = async (transaction) => {
  const year = new Date().getFullYear();
  const count = await TaskTicket.count({ transaction });
  return `JDS-TKT-${year}-${String(count + 1).padStart(4, '0')}`;
};

exports.TICKET_CATEGORIES = TICKET_CATEGORIES;
exports.TICKET_STATUSES = TICKET_STATUSES;

exports.listTicketsPage = async (req, res, next) => {
  try {
    const roles = getUserRoleSet(req);
    const uid = Number(req.wsUser.id);
    const statusFilter = TICKET_STATUSES.includes(req.query.status) ? req.query.status : '';
    const where = {};
    if (statusFilter) where.status = statusFilter;

    if (roles.has('super_admin')) {
      // SA sees all tickets
    } else if (roles.has('project_manager')) {
      const assignedProjects = await Project.findAll({ where: { projectManagerId: uid }, attributes: ['id'] });
      const projectIds = assignedProjects.map((p) => p.id);
      where[Op.or] = [
        { raisedByUserId: uid },
        { assignedPmUserId: uid },
        ...(projectIds.length ? [{ projectId: { [Op.in]: projectIds } }] : []),
      ];
    } else {
      where.raisedByUserId = uid;
    }

    const tickets = await TaskTicket.findAll({
      where,
      include: [
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
        { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title', 'status'] },
        { model: User, as: 'raiser', attributes: ['id', 'fullName', 'username', 'email'] },
        { model: User, as: 'assignedPm', attributes: ['id', 'fullName', 'email'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    res.render('work/tickets', {
      title: 'Task Issues & Tickets',
      tickets,
      statuses: TICKET_STATUSES,
      statusFilter,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createTaskTicket = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const taskId = Number(req.params.id);
    const task = await Task.findByPk(taskId, {
      include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] }],
    });
    if (!task) {
      return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Task not found.' });
    }

    const roles = getUserRoleSet(req);
    const uid = Number(req.wsUser.id);
    const isAssignedIntern = roles.has('intern') && Number(task.assigneeUserId) === uid;
    if (!isAssignedIntern) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Only the assigned intern on this task can raise a task issue ticket.',
      });
    }

    const category = String(req.body.category || '').trim();
    const subject = String(req.body.subject || '').trim().slice(0, 180);
    const description = String(req.body.description || '').trim().slice(0, 4000);
    if (!TICKET_CATEGORIES.includes(category)) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=${encodeURIComponent('Please select a valid issue category.')}`);
    }
    if (subject.length < 3 || description.length < 10) {
      return res.redirect(`${basePath}/work/tasks/${task.id}?error=${encodeURIComponent('Subject (min 3 chars) and description (min 10 chars) are required.')}`);
    }

    const assignedPmId = task.project?.projectManagerId || null;
    const assignedPm = assignedPmId ? await User.findByPk(assignedPmId, { attributes: ['id', 'fullName', 'email'] }) : null;

    const ticket = await sequelize.transaction(async (transaction) => {
      const ticketCode = await generateTicketCode(transaction);
      return TaskTicket.create({
        ticketCode,
        projectId: task.projectId,
        taskId: task.id,
        raisedByUserId: uid,
        assignedPmUserId: assignedPm ? assignedPm.id : null,
        category,
        subject,
        description,
        status: 'Open',
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      action: 'TASK_TICKET_CREATED',
      module: 'tickets',
      targetType: 'task_ticket',
      targetId: ticket.id,
      newValue: { ticketCode: ticket.ticketCode, taskId: task.id, projectId: task.projectId, category, subject },
    }).catch(() => {});

    if (assignedPm) {
      const dedupeKey = `ticket_created_${ticket.id}_${assignedPm.id}`;
      await Notification.findOrCreate({
        where: { userId: assignedPm.id, dedupeKey },
        defaults: {
          userId: assignedPm.id,
          senderUserId: uid,
          title: `Issue Ticket ${ticket.ticketCode}: ${task.taskCode}`,
          message: `${req.wsUser.fullName} raised [${category}] "${subject}" on task ${task.taskCode}.`,
          linkPath: `/work/tickets/${ticket.id}`,
          notificationType: 'system',
          priority: 'Important',
          deliveryStatus: 'InApp',
          dedupeKey,
        },
      }).catch(() => {});
      if (assignedPm.email) {
        await enqueueEmail({
          recipientEmail: assignedPm.email,
          recipientUserId: assignedPm.id,
          templateKey: 'task_ticket_created',
          vars: {
            recipientName: assignedPm.fullName,
            ticketCode: ticket.ticketCode,
            raisedByName: req.wsUser.fullName,
            taskCode: task.taskCode,
            taskTitle: task.title,
            projectCode: task.project?.projectCode || '',
            projectName: task.project?.name || '',
            category,
            status: 'Open',
            subject,
            description,
            ticketUrl: `${getWorkspaceBaseUrl()}/work/tickets/${ticket.id}`,
          },
          relatedType: 'task_ticket',
          relatedId: ticket.id,
          triggeredBy: uid,
          idempotencyKey: dedupeKey,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/work/tickets/${ticket.id}?notice=${encodeURIComponent(`Ticket ${ticket.ticketCode} raised and assigned to your Project Manager.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.ticketDetailPage = async (req, res, next) => {
  try {
    const ticket = await TaskTicket.findByPk(req.params.id, {
      include: [
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
        { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title', 'status'] },
        { model: User, as: 'raiser', attributes: ['id', 'fullName', 'username', 'email'] },
        { model: User, as: 'assignedPm', attributes: ['id', 'fullName', 'email'] },
        {
          model: TaskTicketComment,
          as: 'comments',
          include: [{ model: User, as: 'author', attributes: ['id', 'fullName', 'username'] }],
        },
      ],
      order: [[{ model: TaskTicketComment, as: 'comments' }, 'createdAt', 'ASC']],
    });
    if (!ticket) {
      return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Ticket not found.' });
    }
    if (!canAccessTicket(req, ticket)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to view this ticket.' });
    }

    res.render('work/ticket-detail', {
      title: `${ticket.ticketCode} — ${ticket.subject}`,
      ticket,
      statuses: TICKET_STATUSES,
      canUpdateStatus: canManageTicketStatus(req, ticket),
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.replyTicket = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const ticket = await TaskTicket.findByPk(req.params.id, {
      include: [
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
        { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title'] },
        { model: User, as: 'raiser', attributes: ['id', 'fullName', 'email'] },
        { model: User, as: 'assignedPm', attributes: ['id', 'fullName', 'email'] },
      ],
    });
    if (!ticket) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Ticket not found.' });
    if (!canAccessTicket(req, ticket)) return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to reply to this ticket.' });

    const body = String(req.body.body || '').trim().slice(0, 3000);
    if (!body) return res.redirect(`${basePath}/work/tickets/${ticket.id}?error=Reply+cannot+be+empty.`);

    const comment = await TaskTicketComment.create({
      ticketId: ticket.id,
      authorUserId: req.wsUser.id,
      body,
    });

    const recipient = Number(req.wsUser.id) === Number(ticket.raisedByUserId) ? ticket.assignedPm : ticket.raiser;
    if (recipient && Number(recipient.id) !== Number(req.wsUser.id)) {
      await Notification.create({
        userId: recipient.id,
        senderUserId: req.wsUser.id,
        title: `Reply on ${ticket.ticketCode}`,
        message: `${req.wsUser.fullName} replied on ticket "${ticket.subject}".`,
        linkPath: `/work/tickets/${ticket.id}`,
        notificationType: 'system',
        priority: 'Normal',
        deliveryStatus: 'InApp',
      }).catch(() => {});
      if (recipient.email) {
        await enqueueEmail({
          recipientEmail: recipient.email,
          recipientUserId: recipient.id,
          templateKey: 'task_ticket_updated',
          vars: {
            recipientName: recipient.fullName,
            ticketCode: ticket.ticketCode,
            taskCode: ticket.task?.taskCode || '',
            projectCode: ticket.project?.projectCode || '',
            subject: ticket.subject,
            actorName: req.wsUser.fullName,
            status: ticket.status,
            updateNote: body.slice(0, 500),
            ticketUrl: `${getWorkspaceBaseUrl()}/work/tickets/${ticket.id}`,
          },
          relatedType: 'task_ticket',
          relatedId: ticket.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `ticket_reply_${comment.id}_${recipient.id}`,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/work/tickets/${ticket.id}?notice=Reply+posted.`);
  } catch (error) {
    next(error);
  }
};

exports.updateTicketStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const ticket = await TaskTicket.findByPk(req.params.id, {
      include: [
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
        { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title'] },
        { model: User, as: 'raiser', attributes: ['id', 'fullName', 'email'] },
      ],
    });
    if (!ticket) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Ticket not found.' });
    if (!canManageTicketStatus(req, ticket)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the assigned Project Manager or Super Admin may update ticket status.' });
    }

    const nextStatus = String(req.body.status || '').trim();
    if (!TICKET_STATUSES.includes(nextStatus)) {
      return res.redirect(`${basePath}/work/tickets/${ticket.id}?error=Invalid+status.`);
    }
    const prevStatus = ticket.status;
    ticket.status = nextStatus;
    if (nextStatus === 'Resolved' && !ticket.resolvedAt) ticket.resolvedAt = new Date();
    if (nextStatus === 'Closed' && !ticket.closedAt) ticket.closedAt = new Date();
    await ticket.save();

    await recordAuditEvent({
      req,
      action: 'TASK_TICKET_STATUS_UPDATED',
      module: 'tickets',
      targetType: 'task_ticket',
      targetId: ticket.id,
      oldValue: { status: prevStatus },
      newValue: { status: nextStatus },
    }).catch(() => {});

    if (ticket.raiser && Number(ticket.raiser.id) !== Number(req.wsUser.id)) {
      await Notification.create({
        userId: ticket.raiser.id,
        senderUserId: req.wsUser.id,
        title: `Ticket ${ticket.ticketCode} is now ${nextStatus}`,
        message: `${req.wsUser.fullName} updated ticket "${ticket.subject}" from ${prevStatus} to ${nextStatus}.`,
        linkPath: `/work/tickets/${ticket.id}`,
        notificationType: 'system',
        priority: 'Normal',
        deliveryStatus: 'InApp',
      }).catch(() => {});
      if (ticket.raiser.email) {
        await enqueueEmail({
          recipientEmail: ticket.raiser.email,
          recipientUserId: ticket.raiser.id,
          templateKey: 'task_ticket_updated',
          vars: {
            recipientName: ticket.raiser.fullName,
            ticketCode: ticket.ticketCode,
            taskCode: ticket.task?.taskCode || '',
            projectCode: ticket.project?.projectCode || '',
            subject: ticket.subject,
            actorName: req.wsUser.fullName,
            status: nextStatus,
            updateNote: `Status changed from ${prevStatus} to ${nextStatus}.`,
            ticketUrl: `${getWorkspaceBaseUrl()}/work/tickets/${ticket.id}`,
          },
          relatedType: 'task_ticket',
          relatedId: ticket.id,
          triggeredBy: req.wsUser.id,
          idempotencyKey: `ticket_status_${ticket.id}_${nextStatus}_${Date.now()}`,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/work/tickets/${ticket.id}?notice=${encodeURIComponent(`Ticket status updated to ${nextStatus}.`)}`);
  } catch (error) {
    next(error);
  }
};
