const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Intern,
  Employee,
  Department,
  Batch,
  Domain,
  TeamMember,
  Team,
  ProjectMember,
  Project,
  Task,
  ProjectDeliverable,
  AttendanceLog,
  LeaveRequest,
  Document,
  Evaluation,
  Meeting,
  MeetingParticipant,
  Recognition,
  LoginHistory,
  AuditLog,
  Notification,
  ApprovalRequest,
  ApprovalHistory,
  EmailQueue,
  EmailDeliveryLog,
} = require('../models');
const { hashPassword } = require('../services/passwordService');
const { generateTemporaryPassword } = require('../services/idGenerator');
const { sendInternWelcomeEmail, sendEmployeeWelcomeEmail, enqueueEmail, resolveInvitationStatus } = require('../services/mailService');
const { recordAuditEvent, formatIstTimestamp } = require('../services/auditService');

const TEMP_PASSWORD_TTL_HOURS = Number(process.env.TEMP_PASSWORD_TTL_HOURS) || 24;
const getTempExpiry = () => new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000);

const notifyUsers = async (userIds, title, message, linkPath = '/notifications') => {
  if (!userIds.length) return;
  const now = new Date();
  await Notification.bulkCreate(
    userIds.map((userId) => ({
      userId,
      title: title.slice(0, 180),
      message: message.slice(0, 500),
      linkPath,
      isRead: false,
      createdAt: now,
    }))
  ).catch(() => {});
};

// ==================== APPROVAL QUEUE ====================
exports.approvalsPage = async (req, res, next) => {
  try {
    const [pendingInterns, pendingEmployees, recentReviewedInterns, recentReviewedEmployees, pendingHrLeaves, approvalRequests, approvalHistory, underReviewTasks] = await Promise.all([
      Intern.findAll({
        where: { approvalStatus: 'pending_approval' },
        include: [
          { model: User, as: 'user', attributes: ['id', 'username', 'email', 'fullName', 'status'] },
          { model: Domain, as: 'domain', attributes: ['id', 'name'] },
          { model: Batch, as: 'batch', attributes: ['id', 'batchCode', 'name'] },
          { model: Department, as: 'department', attributes: ['id', 'name'] },
          { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'ASC']],
      }),
      Employee.findAll({
        where: { approvalStatus: 'pending_approval' },
        include: [
          {
            model: User,
            as: 'user',
            attributes: ['id', 'username', 'email', 'fullName', 'status'],
            include: [{ model: Role, as: 'roles', attributes: ['slug', 'name'], through: { attributes: [] } }],
          },
          { model: Department, as: 'department', attributes: ['id', 'name'] },
          { model: User, as: 'reportingManager', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'ASC']],
      }),
      Intern.findAll({
        where: { approvalStatus: { [Op.in]: ['approved', 'rejected'] } },
        include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'status'] }],
        order: [['updatedAt', 'DESC']],
        limit: 15,
      }),
      Employee.findAll({
        where: { approvalStatus: { [Op.in]: ['approved', 'rejected'] } },
        include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'status'] }],
        order: [['updatedAt', 'DESC']],
        limit: 15,
      }),
      LeaveRequest.findAll({
        where: { status: 'Pending', applicantRoleSlug: 'hr' },
        include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
        order: [['createdAt', 'ASC']],
      }),
      ApprovalRequest.findAll({
        include: [
          { model: User, as: 'requester', attributes: ['id', 'fullName'] },
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 40,
      }),
      ApprovalHistory.findAll({
        include: [{ model: User, as: 'actor', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 30,
      }),
      Task.findAll({
        where: { status: 'Under Review' },
        include: [
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name', 'projectManagerId'] },
          { model: User, as: 'assignee', attributes: ['id', 'fullName', 'username'] },
          { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
        ],
        order: [['updatedAt', 'DESC']],
        limit: 40,
      }),
    ]);

    const pendingPmTaskReviews = (underReviewTasks || []).filter(
      (t) => t.project && t.project.projectManagerId && Number(t.assigneeUserId) === Number(t.project.projectManagerId)
    );

    res.render('admin/approvals', {
      title: 'Approval & Decision Center',
      pendingInterns,
      pendingEmployees,
      recentReviewedInterns,
      recentReviewedEmployees,
      pendingHrLeaves,
      approvalRequests,
      approvalHistory,
      pendingPmTaskReviews,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.approveIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const now = new Date();

    const result = await sequelize.transaction(async (transaction) => {
      const intern = await Intern.findByPk(req.params.id, {
        include: [
          { model: User, as: 'user' },
          { model: Domain, as: 'domain' },
          { model: Batch, as: 'batch' },
          { model: Department, as: 'department' },
          { model: User, as: 'mentor', attributes: ['id', 'fullName', 'email'] },
        ],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });

      if (!intern || !intern.user) {
        const err = new Error('Intern record not found.');
        err.status = 404;
        throw err;
      }
      if (intern.approvalStatus !== 'pending_approval') {
        const err = new Error(`Intern ${intern.internCode} is already ${intern.approvalStatus}.`);
        err.status = 409;
        throw err;
      }

      await intern.update({
        approvalStatus: 'approved',
        approvedBy: req.wsUser.id,
        approvedAt: now,
        rejectionReason: null,
        completionStatus: intern.completionStatus === 'onboarding' ? 'active' : intern.completionStatus,
      }, { transaction });

      await intern.user.update({
        status: 'active',
        passwordHash,
        mustChangePassword: true,
        tempPasswordExpiresAt: getTempExpiry(),
      }, { transaction });

      return intern;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_APPROVED',
      targetType: 'intern',
      targetId: result.id,
      details: { internCode: result.internCode, userId: result.userId },
    });

    await notifyUsers(
      [result.userId],
      'Account Approved — Welcome to JD WorkSpace',
      `Your Intern account (${result.internCode}) has been approved.`,
      '/dashboard'
    );

    const mentorDetails = result.mentor
      ? `${result.mentor.fullName} (${result.mentor.email})`
      : (result.mentorType === 'external' && result.externalMentorName
        ? `${result.externalMentorName}${result.externalMentorDesignation ? ` — ${result.externalMentorDesignation}` : ''}${result.externalMentorEmail ? ` (${result.externalMentorEmail})` : ''}`
        : null);

    const mailResult = await sendInternWelcomeEmail({
      user: result.user,
      intern: result,
      departmentName: result.department ? result.department.name : null,
      positionTitle: result.positionTitle || 'Intern',
      domainName: result.domain ? result.domain.name : null,
      batchName: result.batch ? `${result.batch.name} (${result.batch.batchCode})` : null,
      mentorDetails,
      tempPassword,
      createdBy: req.wsUser.id,
      ttlHours: TEMP_PASSWORD_TTL_HOURS,
    });

    res.redirect(`${basePath}/admin/approvals?notice=${encodeURIComponent(`Intern ${result.internCode} approved and activated (welcome email: ${mailResult.status}).`)}`);
  } catch (error) {
    if (error.status === 404 || error.status === 409) {
      return res.redirect(`${basePath}/admin/approvals?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.rejectIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const rejectionReason = String(req.body.rejectionReason || '').trim().slice(0, 500);
  if (!rejectionReason) {
    return res.redirect(`${basePath}/admin/approvals?error=Rejection+reason+is+required.`);
  }

  try {
    const intern = await sequelize.transaction(async (transaction) => {
      const record = await Intern.findByPk(req.params.id, {
        include: [{ model: User, as: 'user' }],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!record || !record.user) {
        const err = new Error('Intern record not found.');
        err.status = 404;
        throw err;
      }
      await record.update({
        approvalStatus: 'rejected',
        approvedBy: req.wsUser.id,
        approvedAt: new Date(),
        rejectionReason,
      }, { transaction });
      await record.user.update({ status: 'inactive' }, { transaction });
      return record;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_REJECTED',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, reason: rejectionReason },
    });

    const hrUsers = await User.findAll({
      include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
      attributes: ['id'],
    });
    await notifyUsers(
      hrUsers.map((u) => u.id),
      `Intern Registration Rejected (${intern.internCode})`,
      `Reason: ${rejectionReason}`,
      '/hr/interns'
    );
    if (intern.user?.email) {
      await enqueueEmail({
        recipientEmail: intern.user.email,
        recipientUserId: intern.user.id,
        templateKey: 'account_rejected',
        vars: { fullName: intern.user.fullName, reason: rejectionReason },
        relatedType: 'intern',
        relatedId: intern.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    res.redirect(`${basePath}/admin/approvals?notice=${encodeURIComponent(`Intern ${intern.internCode} rejected.`)}`);
  } catch (error) {
    if (error.status === 404) {
      return res.redirect(`${basePath}/admin/approvals?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.approveEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const now = new Date();

    const result = await sequelize.transaction(async (transaction) => {
      const employee = await Employee.findByPk(req.params.id, {
        include: [{ model: User, as: 'user' }],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });

      if (!employee || !employee.user) {
        const err = new Error('Employee record not found.');
        err.status = 404;
        throw err;
      }
      if (employee.approvalStatus !== 'pending_approval') {
        const err = new Error(`Employee ${employee.employeeCode} is already ${employee.approvalStatus}.`);
        err.status = 409;
        throw err;
      }

      await employee.update({
        approvalStatus: 'approved',
        approvedBy: req.wsUser.id,
        approvedAt: now,
        rejectionReason: null,
      }, { transaction });

      await employee.user.update({
        status: 'active',
        passwordHash,
        mustChangePassword: true,
        tempPasswordExpiresAt: getTempExpiry(),
      }, { transaction });

      return employee;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_APPROVED',
      targetType: 'employee',
      targetId: result.id,
      details: { employeeCode: result.employeeCode, userId: result.userId },
    });

    await notifyUsers(
      [result.userId],
      'Account Approved — Welcome to JD WorkSpace',
      `Your Employee account (${result.employeeCode}) has been approved.`,
      '/dashboard'
    );

    const mailResult = await sendEmployeeWelcomeEmail({
      user: result.user,
      employee: result,
      tempPassword,
      createdBy: req.wsUser.id,
      ttlHours: TEMP_PASSWORD_TTL_HOURS,
    });

    res.redirect(`${basePath}/admin/approvals?notice=${encodeURIComponent(`Employee ${result.employeeCode} approved and activated (welcome email: ${mailResult.status}).`)}`);
  } catch (error) {
    if (error.status === 404 || error.status === 409) {
      return res.redirect(`${basePath}/admin/approvals?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.rejectEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const rejectionReason = String(req.body.rejectionReason || '').trim().slice(0, 500);
  if (!rejectionReason) {
    return res.redirect(`${basePath}/admin/approvals?error=Rejection+reason+is+required.`);
  }

  try {
    const employee = await sequelize.transaction(async (transaction) => {
      const record = await Employee.findByPk(req.params.id, {
        include: [{ model: User, as: 'user' }],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!record || !record.user) {
        const err = new Error('Employee record not found.');
        err.status = 404;
        throw err;
      }
      await record.update({
        approvalStatus: 'rejected',
        approvedBy: req.wsUser.id,
        approvedAt: new Date(),
        rejectionReason,
      }, { transaction });
      await record.user.update({ status: 'inactive' }, { transaction });
      return record;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_REJECTED',
      targetType: 'employee',
      targetId: employee.id,
      details: { employeeCode: employee.employeeCode, reason: rejectionReason },
    });

    const hrUsers = await User.findAll({
      include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
      attributes: ['id'],
    });
    await notifyUsers(
      hrUsers.map((u) => u.id),
      `Employee Registration Rejected (${employee.employeeCode})`,
      `Reason: ${rejectionReason}`,
      '/hr/employees'
    );
    if (employee.user?.email) {
      await enqueueEmail({
        recipientEmail: employee.user.email,
        recipientUserId: employee.user.id,
        templateKey: 'account_rejected',
        vars: { fullName: employee.user.fullName, reason: rejectionReason },
        relatedType: 'employee',
        relatedId: employee.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    res.redirect(`${basePath}/admin/approvals?notice=${encodeURIComponent(`Employee ${employee.employeeCode} rejected.`)}`);
  } catch (error) {
    if (error.status === 404) {
      return res.redirect(`${basePath}/admin/approvals?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

// ==================== GLOBAL SEARCH & 360 PROFILE ====================
exports.globalSearch = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    let results = [];

    if (q) {
      const [userMatches, internMatches, employeeMatches] = await Promise.all([
        User.findAll({
          where: {
            [Op.or]: [
              { fullName: { [Op.like]: `%${q}%` } },
              { email: { [Op.like]: `%${q}%` } },
              { username: { [Op.like]: `%${q}%` } },
            ],
          },
          attributes: ['id'],
          limit: 30,
        }),
        Intern.findAll({
          where: { internCode: { [Op.like]: `%${q}%` } },
          attributes: ['userId'],
          limit: 30,
        }),
        Employee.findAll({
          where: { employeeCode: { [Op.like]: `%${q}%` } },
          attributes: ['userId'],
          limit: 30,
        }),
      ]);

      const idSet = new Set([
        ...userMatches.map((u) => u.id),
        ...internMatches.map((i) => i.userId),
        ...employeeMatches.map((e) => e.userId),
      ]);

      if (idSet.size) {
        results = await User.findAll({
          where: { id: { [Op.in]: Array.from(idSet) } },
          include: [
            { model: Role, as: 'roles', attributes: ['slug', 'name'], through: { attributes: [] } },
            { model: Intern, as: 'internProfile', include: [{ model: Domain, as: 'domain' }, { model: Batch, as: 'batch' }] },
            { model: Employee, as: 'employeeProfile', include: [{ model: Department, as: 'department' }] },
          ],
          order: [['fullName', 'ASC']],
        });
      }
    }

    res.render('admin/search', {
      title: 'Global User & ID Search',
      q,
      results,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.userDetail360 = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const user = await User.findByPk(req.params.id, {
      include: [
        { model: Role, as: 'roles', through: { attributes: [] } },
        {
          model: Intern,
          as: 'internProfile',
          include: [
            { model: Domain, as: 'domain' },
            { model: Batch, as: 'batch' },
            { model: Department, as: 'department' },
            { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
          ],
        },
        {
          model: Employee,
          as: 'employeeProfile',
          include: [
            { model: Department, as: 'department' },
            { model: User, as: 'reportingManager', attributes: ['id', 'fullName'] },
          ],
        },
      ],
    });
    if (!user) return res.redirect(`${basePath}/admin/search?error=User+not+found.`);

    const [
      teams, projects, managedProjects, tasks, deliverables,
      attendance, leaves, documents, evaluations,
      meetingParticipations, recognitions, logins, audits, sessionCountRows,
      latestQueue, latestLog,
    ] = await Promise.all([
      TeamMember.findAll({ where: { userId: user.id }, include: [{ model: Team, as: 'team' }] }),
      ProjectMember.findAll({
        where: { userId: user.id },
        include: [{
          model: Project,
          as: 'project',
          include: [
            { model: User, as: 'projectManager', attributes: ['id', 'fullName'] },
            { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
          ],
        }],
      }),
      Project.findAll({
        where: { [Op.or]: [{ projectManagerId: user.id }, { teamLeadId: user.id }] },
        attributes: ['id', 'projectCode', 'name', 'status', 'projectManagerId', 'teamLeadId'],
      }),
      Task.findAll({
        where: { assigneeUserId: user.id },
        include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] }],
        order: [['createdAt', 'DESC']],
        limit: 25,
      }),
      ProjectDeliverable.findAll({
        where: { submittedBy: user.id },
        include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] }],
        order: [['createdAt', 'DESC']],
        limit: 20,
      }),
      AttendanceLog.findAll({ where: { userId: user.id, isVoided: false }, order: [['attendanceDate', 'DESC']], limit: 15 }),
      LeaveRequest.findAll({ where: { userId: user.id }, order: [['createdAt', 'DESC']], limit: 15 }),
      Document.findAll({ where: { ownerUserId: user.id }, order: [['createdAt', 'DESC']], limit: 15 }),
      Evaluation.findAll({ where: { evaluateeUserId: user.id }, order: [['createdAt', 'DESC']], limit: 10 }),
      MeetingParticipant.findAll({
        where: { userId: user.id },
        include: [{ model: Meeting, as: 'meeting', attributes: ['id', 'title', 'scheduledStart', 'status', 'meetingType'] }],
        order: [['id', 'DESC']],
        limit: 15,
      }),
      Recognition.findAll({
        where: { recipientUserId: user.id },
        include: [{ model: User, as: 'awarder', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 10,
      }),
      LoginHistory.findAll({ where: { userId: user.id }, order: [['createdAt', 'DESC']], limit: 15 }),
      AuditLog.findAll({
        where: { [Op.or]: [{ actorUserId: user.id }, { targetType: 'user', targetId: String(user.id) }] },
        order: [['createdAt', 'DESC']],
        limit: 25,
      }),
      sequelize.query('SELECT COUNT(*) AS cnt FROM workspace_sessions WHERE user_id = :id AND expires_at > :now', {
        replacements: { id: user.id, now: new Date() },
        type: sequelize.QueryTypes.SELECT,
      }),
      EmailQueue.findOne({ where: { recipientUserId: user.id }, order: [['id', 'DESC']] }),
      EmailDeliveryLog.findOne({ where: { recipientUserId: user.id }, order: [['id', 'DESC']] }),
    ]);

    const emp = user.employeeProfile;
    const intern = user.internProfile;
    const accountStatusLabel = user.status === 'blocked'
      ? 'Blocked'
      : (user.status === 'pending' || emp?.approvalStatus === 'pending_approval' || intern?.approvalStatus === 'pending_approval'
        ? 'Pending Approval'
        : (user.status === 'inactive' ? 'Inactive' : 'Active'));
    const invitationStatus = resolveInvitationStatus(user, latestQueue, latestLog);
    const invitationStatusLabel = invitationStatus.label;
    const managedProjectIds = new Set(managedProjects.map((mp) => mp.id));
    const teamMemberProjects = projects.filter((pm) => pm.project && !managedProjectIds.has(pm.project.id));

    res.render('admin/user-detail', {
      title: `360° Profile — ${user.fullName}`,
      targetUser: user,
      accountStatusLabel,
      invitationStatus,
      invitationStatusLabel,
      teams,
      projects,
      teamMemberProjects,
      managedProjects,
      tasks,
      deliverables,
      attendance,
      leaves,
      documents,
      evaluations,
      meetingParticipations,
      recognitions,
      logins,
      audits,
      activeSessions: Number(sessionCountRows[0]?.cnt || 0),
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

// ==================== ACCOUNT BLOCKING, REACTIVATION & SESSION REVOCATION ====================
exports.blockUser = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const targetId = Number(req.params.id);
  const reason = String(req.body.blockedReason || '').trim().slice(0, 255);

  if (!reason) {
    return res.redirect(`${basePath}/admin/users/${targetId}?error=Blocking+reason+is+required.`);
  }
  if (targetId === req.wsUser.id) {
    return res.redirect(`${basePath}/admin/users/${targetId}?error=You+cannot+block+your+own+Super+Admin+account.`);
  }

  try {
    await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(targetId, { lock: transaction.LOCK.UPDATE, transaction });
      if (!user) {
        const err = new Error('User not found.');
        err.status = 404;
        throw err;
      }

      const prev = user.status === 'blocked' ? user.previousStatus : user.status;
      await user.update({
        previousStatus: ['active', 'inactive', 'pending'].includes(prev) ? prev : 'inactive',
        status: 'blocked',
        blockedReason: reason,
        blockedAt: new Date(),
        blockedBy: req.wsUser.id,
      }, { transaction });

      await sequelize.query('DELETE FROM workspace_sessions WHERE user_id = :id', {
        replacements: { id: user.id },
        transaction,
      });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'ACCOUNT_BLOCKED',
      targetType: 'user',
      targetId,
      details: { reason },
    });

    const blockedUser = await User.findByPk(targetId, { attributes: ['id', 'fullName', 'email'] });
    if (blockedUser?.email) {
      await enqueueEmail({
        recipientEmail: blockedUser.email,
        recipientUserId: blockedUser.id,
        templateKey: 'security_alert',
        vars: { title: 'Account Blocked', message: `Hello ${blockedUser.fullName}, your JD WorkSpace account has been blocked. Reason: ${reason}` },
        relatedType: 'user',
        relatedId: blockedUser.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    res.redirect(`${basePath}/admin/users/${targetId}?notice=Account+blocked+and+all+active+sessions+revoked.`);
  } catch (error) {
    if (error.status === 404) return res.redirect(`${basePath}/admin/search?error=User+not+found.`);
    next(error);
  }
};

exports.reactivateUser = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const targetId = Number(req.params.id);

  try {
    const restoredStatus = await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(targetId, { lock: transaction.LOCK.UPDATE, transaction });
      if (!user) {
        const err = new Error('User not found.');
        err.status = 404;
        throw err;
      }

      const nextStatus = ['active', 'inactive', 'pending'].includes(user.previousStatus)
        ? user.previousStatus
        : 'active';

      await user.update({
        status: nextStatus,
        previousStatus: null,
        blockedReason: null,
        blockedAt: null,
        blockedBy: null,
      }, { transaction });

      return nextStatus;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'ACCOUNT_REACTIVATED',
      targetType: 'user',
      targetId,
      details: { restoredStatus },
    });

    const reactivatedUser = await User.findByPk(targetId, { attributes: ['id', 'fullName', 'email'] });
    if (reactivatedUser?.email) {
      await enqueueEmail({
        recipientEmail: reactivatedUser.email,
        recipientUserId: reactivatedUser.id,
        templateKey: 'security_alert',
        vars: { title: 'Account Reactivated', message: `Hello ${reactivatedUser.fullName}, your JD WorkSpace account has been reactivated (status: ${restoredStatus}).` },
        relatedType: 'user',
        relatedId: reactivatedUser.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    res.redirect(`${basePath}/admin/users/${targetId}?notice=${encodeURIComponent(`Account unblocked and restored to '${restoredStatus}' status.`)}`);
  } catch (error) {
    if (error.status === 404) return res.redirect(`${basePath}/admin/search?error=User+not+found.`);
    next(error);
  }
};

exports.revokeUserSessions = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const targetId = Number(req.params.id);
  try {
    await sequelize.query('DELETE FROM workspace_sessions WHERE user_id = :id', {
      replacements: { id: targetId },
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'SESSIONS_REVOKED',
      targetType: 'user',
      targetId,
    });
    res.redirect(`${basePath}/admin/users/${targetId}?notice=All+active+sessions+revoked.`);
  } catch (error) {
    next(error);
  }
};

exports.initiatePasswordReset = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const targetId = Number(req.params.id);
  try {
    const user = await User.findByPk(targetId, {
      include: [
        { model: Intern, as: 'internProfile', include: [{ model: Domain, as: 'domain' }, { model: Batch, as: 'batch' }] },
        { model: Employee, as: 'employeeProfile' },
      ],
    });
    if (!user) return res.redirect(`${basePath}/admin/search?error=User+not+found.`);

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);

    await sequelize.transaction(async (transaction) => {
      await user.update({
        passwordHash,
        mustChangePassword: true,
        tempPasswordExpiresAt: getTempExpiry(),
      }, { transaction });

      await sequelize.query('DELETE FROM workspace_sessions WHERE user_id = :id', {
        replacements: { id: user.id },
        transaction,
      });
    });

    let mailStatus = 'skipped';
    if (user.internProfile) {
      const m = await sendInternWelcomeEmail({
        user,
        intern: user.internProfile,
        domainName: user.internProfile.domain?.name || null,
        batchName: user.internProfile.batch ? `${user.internProfile.batch.name} (${user.internProfile.batch.batchCode})` : null,
        tempPassword,
        createdBy: req.wsUser.id,
        ttlHours: TEMP_PASSWORD_TTL_HOURS,
      });
      mailStatus = m.status;
    } else if (user.employeeProfile) {
      const m = await sendEmployeeWelcomeEmail({
        user,
        employee: user.employeeProfile,
        tempPassword,
        createdBy: req.wsUser.id,
        ttlHours: TEMP_PASSWORD_TTL_HOURS,
      });
      mailStatus = m.status;
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'ADMIN_PASSWORD_RESET_INITIATED',
      targetType: 'user',
      targetId: user.id,
      details: { emailStatus: mailStatus },
    });

    res.redirect(`${basePath}/admin/users/${targetId}?notice=${encodeURIComponent(`Password reset initiated and sessions revoked (email: ${mailStatus}).`)}`);
  } catch (error) {
    next(error);
  }
};

// ==================== APPROVAL & DECISION CENTER REQUESTS ====================
exports.submitApprovalRequest = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const allowedTypes = ['project_scope_change', 'client_commitment_change', 'additional_spending', 'special_access'];
  const requestType = allowedTypes.includes(req.body.requestType) ? req.body.requestType : null;
  const title = String(req.body.title || '').trim().slice(0, 180);
  const description = String(req.body.description || '').trim();
  if (!requestType || !title || !description) {
    return res.redirect(`${basePath}/admin/approvals?error=Request+type,+title,+and+description+are+required.`);
  }

  try {
    const created = await sequelize.transaction(async (transaction) => {
      const reqRow = await ApprovalRequest.create({
        requestType,
        title,
        description,
        projectId: req.body.projectId ? Number(req.body.projectId) : null,
        requestedBy: req.wsUser.id,
        amountEstimate: req.body.amountEstimate ? Number(req.body.amountEstimate) : null,
        status: 'Pending',
      }, { transaction });

      await ApprovalHistory.create({
        requestType,
        requestId: reqRow.id,
        actorUserId: req.wsUser.id,
        action: 'SUBMITTED',
        previousStatus: null,
        newStatus: 'Pending',
        reason: 'Submitted for Super Admin decision',
        createdAt: new Date(),
      }, { transaction });
      return reqRow;
    });

    await recordAuditEvent({ req, action: 'APPROVAL_REQUEST_SUBMITTED', module: 'approvals', targetType: 'approval_request', targetId: created.id, newValue: { requestType, title } });
    res.redirect(`${basePath}/admin/approvals?notice=Approval+request+submitted.`);
  } catch (error) {
    next(error);
  }
};

exports.decideApprovalRequest = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const action = ['approve', 'reject', 'direct_edit_approve', 'send_back'].includes(req.body.action) ? req.body.action : null;
  const reason = String(req.body.reason || '').trim().slice(0, 500);
  if (!action) return res.redirect(`${basePath}/admin/approvals?error=Invalid+approval+action.`);
  if (['reject', 'send_back'].includes(action) && !reason) {
    return res.redirect(`${basePath}/admin/approvals?error=A+reason+is+required+when+rejecting+or+sending+back.`);
  }

  try {
    const updated = await sequelize.transaction(async (transaction) => {
      const row = await ApprovalRequest.findByPk(req.params.id, { lock: transaction.LOCK.UPDATE, transaction });
      if (!row) {
        const err = new Error('Approval request not found.');
        err.status = 404;
        throw err;
      }

      const prevStatus = row.status;
      const nextStatus = (action === 'approve' || action === 'direct_edit_approve')
        ? 'Approved'
        : (action === 'reject' ? 'Rejected' : 'Correction Requested');

      const edits = {};
      if (action === 'direct_edit_approve' || action === 'send_back') {
        if (req.body.editedTitle) edits.title = String(req.body.editedTitle).trim().slice(0, 180);
        if (req.body.editedDescription) edits.description = String(req.body.editedDescription).trim();
        if (req.body.editedAmountEstimate !== undefined && req.body.editedAmountEstimate !== '') {
          edits.amountEstimate = Number(req.body.editedAmountEstimate);
        }
      }

      await row.update({
        ...edits,
        status: nextStatus,
        decidedBy: req.wsUser.id,
        decidedAt: new Date(),
        decisionReason: reason || row.decisionReason,
      }, { transaction });

      await ApprovalHistory.create({
        requestType: row.requestType,
        requestId: row.id,
        actorUserId: req.wsUser.id,
        action: action.toUpperCase(),
        previousStatus: prevStatus,
        newStatus: nextStatus,
        reason: reason || null,
        changesJson: Object.keys(edits).length ? edits : null,
        createdAt: new Date(),
      }, { transaction });

      return { row, prevStatus, nextStatus, edits };
    });

    await recordAuditEvent({
      req,
      action: `APPROVAL_REQUEST_${action.toUpperCase()}`,
      module: 'approvals',
      targetType: 'approval_request',
      targetId: updated.row.id,
      previousValue: { status: updated.prevStatus },
      newValue: { status: updated.nextStatus, ...updated.edits },
      reason,
    });

    await notifyUsers(
      [updated.row.requestedBy],
      `Approval Request ${updated.nextStatus}: ${updated.row.title}`,
      reason ? `Decision: ${updated.nextStatus}. Reason: ${reason}` : `Decision: ${updated.nextStatus}.`,
      '/admin/approvals'
    );

    res.redirect(`${basePath}/admin/approvals?notice=${encodeURIComponent(`Request marked ${updated.nextStatus}.`)}`);
  } catch (error) {
    if (error.status === 404) return res.redirect(`${basePath}/admin/approvals?error=${encodeURIComponent(error.message)}`);
    next(error);
  }
};
