const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Project,
  Task,
  Shift,
  UserShiftAssignment,
  SystemSetting,
  Holiday,
  AttendanceLog,
  AttendanceBreak,
  LeaveRequest,
  LeaveAttendanceConflict,
  TaskReassignment,
  DailyReport,
  Notification,
} = require('../models');
const { recordAuditEvent } = require('../services/auditService');
const { enqueueEmail } = require('../services/mailService');
const { getPmAuthorizedProjectAndMemberIds } = require('../services/projectScopeService');

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

const ROLE_PRECEDENCE = ['super_admin', 'hr', 'project_manager', 'team_lead', 'employee', 'intern'];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const resolveEffectiveRoleSlug = (roleSlugs) => {
  for (const slug of ROLE_PRECEDENCE) {
    if (roleSlugs.includes(slug)) return slug;
  }
  return 'employee';
};

const getMinAttendancePercent = async () => {
  const row = await SystemSetting.findByPk('min_attendance_percent');
  const val = row ? Number(row.settingValue) : 75;
  return Number.isFinite(val) && val > 0 && val <= 100 ? val : 75;
};

const enumerateDates = (startIso, endIso) => {
  const dates = [];
  const cursor = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
};

const evaluateShiftLateness = (shift, checkInDate = new Date()) => {
  if (!shift || !shift.startTime) return false;
  const [hh, mm] = String(shift.startTime).split(':').map(Number);
  const cutoff = new Date(checkInDate);
  cutoff.setHours(hh, mm + Number(shift.graceMinutes || 0), 0, 0);
  return checkInDate.getTime() > cutoff.getTime();
};
exports.evaluateShiftLateness = evaluateShiftLateness;

// ==================== ATTENDANCE & HOLIDAYS ====================
exports.attendancePage = async (req, res, next) => {
  try {
    const canManageAttendance = hasAnyRole(req, 'super_admin', 'hr');
    const today = new Date().toISOString().slice(0, 10);
    const monthPrefix = String(req.query.month || today.slice(0, 7)).slice(0, 7);

    // Flag actual missed checkouts on past dates (distinct from open-break situations)
    await AttendanceLog.update(
      { isMissedCheckout: true },
      {
        where: {
          attendanceDate: { [Op.lt]: today },
          checkInAt: { [Op.ne]: null },
          checkOutAt: null,
          isVoided: false,
          isMissedCheckout: false,
        },
      }
    ).catch(() => {});

    const [minPercent, todayRecord, myLogs, holidays, allLogs, users, openBreaks] = await Promise.all([
      getMinAttendancePercent(),
      AttendanceLog.findOne({
        where: { userId: req.wsUser.id, attendanceDate: today, isVoided: false },
        include: [{ model: AttendanceBreak, as: 'breaks' }],
      }),
      AttendanceLog.findAll({
        where: {
          userId: req.wsUser.id,
          isVoided: false,
          attendanceDate: { [Op.like]: `${monthPrefix}%` },
        },
        order: [['attendanceDate', 'DESC']],
      }),
      Holiday.findAll({ order: [['holidayDate', 'ASC']] }),
      canManageAttendance
        ? AttendanceLog.findAll({
          where: { isVoided: false, attendanceDate: { [Op.like]: `${monthPrefix}%` } },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
          order: [['attendanceDate', 'DESC']],
          limit: 100,
        })
        : [],
      canManageAttendance
        ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] })
        : [],
      canManageAttendance
        ? AttendanceBreak.findAll({
          where: { breakEndAt: null },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
          order: [['breakStartAt', 'DESC']],
          limit: 50,
        })
        : [],
    ]);

    const workingLogs = myLogs.filter((l) => !['Holiday', 'Weekend', 'On Leave'].includes(l.status));
    const presentCount = workingLogs.filter((l) => ['Present', 'Late', 'Half Day'].includes(l.status)).length;
    const totalCount = workingLogs.length;
    const myAttendancePercent = totalCount > 0 ? Math.round((presentCount / totalCount) * 100) : 100;

    res.render('operations/attendance', {
      title: 'Attendance & Holidays',
      today,
      monthPrefix,
      minPercent,
      todayRecord,
      myLogs,
      myAttendancePercent,
      holidays,
      allLogs,
      users,
      openBreaks,
      canManageAttendance,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.checkIn = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const today = new Date().toISOString().slice(0, 10);
  const allowedModes = ['Office', 'Work From Home', 'Hybrid', 'Approved Flexible Work', 'Online', 'Offline'];
  const mode = allowedModes.includes(req.body.mode) ? req.body.mode : 'Office';

  try {
    await sequelize.transaction(async (transaction) => {
      await User.findByPk(req.wsUser.id, { lock: transaction.LOCK.UPDATE, transaction });

      const existing = await AttendanceLog.findOne({
        where: { userId: req.wsUser.id, attendanceDate: today, isVoided: false },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (existing && existing.checkInAt) {
        const err = new Error('You have already checked in today.');
        err.status = 409;
        throw err;
      }
      if (existing && existing.status === 'On Leave') {
        const err = new Error('You are marked On Leave for today.');
        err.status = 409;
        throw err;
      }

      const now = new Date();
      // Use effective assigned shift if configured; do not hardcode 10:15
      const assignment = await UserShiftAssignment.findOne({
        where: {
          userId: req.wsUser.id,
          effectiveDate: { [Op.lte]: today },
          [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }],
        },
        include: [{ model: Shift, as: 'shift' }],
        order: [['effectiveDate', 'DESC'], ['id', 'DESC']],
        transaction,
      });
      const isLate = evaluateShiftLateness(assignment?.shift, now);
      const status = isLate ? 'Late' : 'Present';

      if (existing) {
        await existing.update({ checkInAt: now, mode, status, isLate }, { transaction });
      } else {
        await AttendanceLog.create({
          userId: req.wsUser.id,
          attendanceDate: today,
          checkInAt: now,
          mode,
          status,
          isLate,
          isVoided: false,
        }, { transaction });
      }
    });

    res.redirect(`${basePath}/hr/attendance?notice=Checked+in+for+${today}.`);
  } catch (error) {
    if (error.status === 409 || error.name === 'SequelizeUniqueConstraintError') {
      const msg = error.status === 409 ? error.message : 'Attendance for today is already recorded.';
      return res.redirect(`${basePath}/hr/attendance?error=${encodeURIComponent(msg)}`);
    }
    next(error);
  }
};

exports.checkOut = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const today = new Date().toISOString().slice(0, 10);

  try {
    const record = await AttendanceLog.findOne({ where: { userId: req.wsUser.id, attendanceDate: today, isVoided: false } });
    if (!record || !record.checkInAt) {
      return res.redirect(`${basePath}/hr/attendance?error=Please+check+in+first.`);
    }
    if (record.checkOutAt) {
      return res.redirect(`${basePath}/hr/attendance?error=Already+checked+out+today.`);
    }

    const openBreak = await AttendanceBreak.findOne({
      where: { attendanceId: record.id, breakEndAt: null },
    });
    if (openBreak) {
      return res.redirect(`${basePath}/hr/attendance?error=Please+end+your+active+break+before+checking+out.`);
    }

    const now = new Date();
    const hours = Math.max(0, Number(((now - new Date(record.checkInAt)) / (1000 * 60 * 60)).toFixed(2)));
    const breakHrs = Number(record.totalBreakMinutes || 0) / 60;
    const netWorkingHours = Math.max(0, Number((hours - breakHrs).toFixed(2)));
    const nextStatus = netWorkingHours < 4 && record.status === 'Present' ? 'Half Day' : record.status;

    await record.update({ checkOutAt: now, workingHours: hours, netWorkingHours, status: nextStatus, isMissedCheckout: false });
    res.redirect(`${basePath}/hr/attendance?notice=Checked+out+(Net+${netWorkingHours}+hrs).`);
  } catch (error) {
    next(error);
  }
};

exports.startBreak = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const today = new Date().toISOString().slice(0, 10);
  try {
    const record = await AttendanceLog.findOne({ where: { userId: req.wsUser.id, attendanceDate: today, isVoided: false } });
    if (!record || !record.checkInAt || record.checkOutAt) {
      return res.redirect(`${basePath}/hr/attendance?error=You+must+be+checked+in+(and+not+checked+out)+to+start+a+break.`);
    }
    const existingOpen = await AttendanceBreak.findOne({ where: { attendanceId: record.id, breakEndAt: null } });
    if (existingOpen) {
      return res.redirect(`${basePath}/hr/attendance?error=You+already+have+an+open+break.`);
    }
    await AttendanceBreak.create({
      attendanceId: record.id,
      userId: req.wsUser.id,
      breakStartAt: new Date(),
      breakNote: String(req.body.breakNote || '').trim().slice(0, 255) || null,
    });
    res.redirect(`${basePath}/hr/attendance?notice=Break+started.`);
  } catch (error) {
    next(error);
  }
};

exports.endBreak = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const today = new Date().toISOString().slice(0, 10);
  try {
    await sequelize.transaction(async (transaction) => {
      const record = await AttendanceLog.findOne({
        where: { userId: req.wsUser.id, attendanceDate: today, isVoided: false },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!record) {
        const err = new Error('Attendance record not found for today.');
        err.status = 404;
        throw err;
      }
      const openBreak = await AttendanceBreak.findOne({
        where: { attendanceId: record.id, breakEndAt: null },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!openBreak) {
        const err = new Error('No open break found.');
        err.status = 404;
        throw err;
      }
      const now = new Date();
      const mins = Math.max(1, Math.round((now - new Date(openBreak.breakStartAt)) / 60000));
      await openBreak.update({ breakEndAt: now, durationMinutes: mins }, { transaction });
      const totalMins = await AttendanceBreak.sum('durationMinutes', { where: { attendanceId: record.id }, transaction });
      await record.update({ totalBreakMinutes: Number(totalMins) || mins }, { transaction });
    });
    res.redirect(`${basePath}/hr/attendance?notice=Break+ended+and+total+break+time+updated.`);
  } catch (error) {
    if (error.status === 404) return res.redirect(`${basePath}/hr/attendance?error=${encodeURIComponent(error.message)}`);
    next(error);
  }
};

exports.correctOpenBreak = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const correctionNote = String(req.body.correctionNote || '').trim().slice(0, 255);
  const durationMinutes = Math.max(1, Math.min(480, Number(req.body.durationMinutes) || 15));
  if (!correctionNote) return res.redirect(`${basePath}/hr/attendance?error=Correction+note+is+required.`);

  try {
    await sequelize.transaction(async (transaction) => {
      const brk = await AttendanceBreak.findByPk(req.params.id, { lock: transaction.LOCK.UPDATE, transaction });
      if (!brk) {
        const err = new Error('Break record not found.');
        err.status = 404;
        throw err;
      }
      const endAt = new Date(new Date(brk.breakStartAt).getTime() + durationMinutes * 60000);
      await brk.update({
        breakEndAt: endAt,
        durationMinutes,
        correctedBy: req.wsUser.id,
        correctionNote,
      }, { transaction });

      const att = await AttendanceLog.findByPk(brk.attendanceId, { lock: transaction.LOCK.UPDATE, transaction });
      if (att) {
        const totalMins = Number(await AttendanceBreak.sum('durationMinutes', { where: { attendanceId: att.id }, transaction })) || 0;
        const netWorkingHours = att.workingHours != null
          ? Math.max(0, Number((Number(att.workingHours) - totalMins / 60).toFixed(2)))
          : att.netWorkingHours;
        await att.update({ totalBreakMinutes: totalMins, netWorkingHours }, { transaction });
      }
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'OPEN_BREAK_CORRECTED',
      targetType: 'attendance_break',
      targetId: req.params.id,
      details: { durationMinutes, correctionNote },
    });
    res.redirect(`${basePath}/hr/attendance?notice=Open+break+corrected+with+audit+trail.`);
  } catch (error) {
    if (error.status === 404) return res.redirect(`${basePath}/hr/attendance?error=${encodeURIComponent(error.message)}`);
    next(error);
  }
};

exports.correctAttendance = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const userId = Number(req.body.userId);
  const attendanceDate = String(req.body.attendanceDate || '').trim();
  const status = String(req.body.status || '').trim();
  const correctionNote = String(req.body.correctionNote || '').trim().slice(0, 255);
  const allowedStatuses = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'];

  if (!userId || !attendanceDate || !allowedStatuses.includes(status) || !correctionNote) {
    return res.redirect(`${basePath}/hr/attendance?error=User,+date,+status,+and+correction+reason+are+required.`);
  }

  try {
    const record = await sequelize.transaction(async (transaction) => {
      const targetUser = await User.findByPk(userId, { lock: transaction.LOCK.UPDATE, transaction });
      if (!targetUser) {
        const err = new Error('Target user not found.');
        err.status = 404;
        throw err;
      }

      const existing = await AttendanceLog.findOne({
        where: { userId, attendanceDate, isVoided: false },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (existing) {
        await existing.update({
          status,
          isLate: status === 'Late',
          correctedBy: req.wsUser.id,
          correctionNote,
        }, { transaction });
        return existing;
      }

      return AttendanceLog.create({
        userId,
        attendanceDate,
        status,
        isLate: status === 'Late',
        correctedBy: req.wsUser.id,
        correctionNote,
        isVoided: false,
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'ATTENDANCE_CORRECTED',
      targetType: 'attendance_log',
      targetId: record.id,
      details: { userId, attendanceDate, status, correctionNote },
    });

    res.redirect(`${basePath}/hr/attendance?notice=Attendance+updated+with+audit+trail.`);
  } catch (error) {
    if (error.status === 404 || error.name === 'SequelizeUniqueConstraintError') {
      const msg = error.status === 404 ? error.message : 'An active attendance record already exists for that user and date.';
      return res.redirect(`${basePath}/hr/attendance?error=${encodeURIComponent(msg)}`);
    }
    next(error);
  }
};

exports.createHoliday = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const holidayDate = String(req.body.holidayDate || '').trim();
  const name = String(req.body.name || '').trim().slice(0, 120);
  if (!holidayDate || !name) {
    return res.redirect(`${basePath}/hr/attendance?error=Holiday+date+and+name+are+required.`);
  }

  try {
    await Holiday.create({
      holidayDate,
      name,
      description: String(req.body.description || '').trim().slice(0, 255) || null,
      createdBy: req.wsUser.id,
    });
    res.redirect(`${basePath}/hr/attendance?notice=Holiday+added.`);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${basePath}/hr/attendance?error=A+holiday+already+exists+on+that+date.`);
    }
    next(error);
  }
};

// ==================== CONFIRMED LEAVE APPROVAL & REASSIGNMENT ====================
exports.leavesPage = async (req, res, next) => {
  try {
    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    const isHr = hasAnyRole(req, 'hr');
    const isManagerViewer = hasAnyRole(req, 'project_manager', 'team_lead');

    const [myLeaves, hrQueue, superAdminHrQueue, teamLeaveView, conflicts, affectedTasks, teamMembers] = await Promise.all([
      LeaveRequest.findAll({
        where: { userId: req.wsUser.id },
        include: [{ model: User, as: 'reviewer', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
      }),
      isHr
        ? LeaveRequest.findAll({
          where: { applicantRoleSlug: { [Op.notIn]: ['hr', 'super_admin'] } },
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName', 'username'] },
            { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
          ],
          order: [['createdAt', 'DESC']],
          limit: 60,
        })
        : [],
      isSuperAdmin
        ? LeaveRequest.findAll({
          where: isHr ? { applicantRoleSlug: 'hr' } : {},
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName', 'username'] },
            { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
          ],
          order: [['createdAt', 'DESC']],
          limit: 60,
        })
        : [],
      isManagerViewer && !isHr && !isSuperAdmin
        ? LeaveRequest.findAll({
          where: { status: 'Approved' },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
          order: [['startDate', 'DESC']],
          limit: 40,
        })
        : [],
      isHr || isSuperAdmin
        ? LeaveAttendanceConflict.findAll({
          where: { resolutionStatus: 'Pending' },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
          order: [['conflictDate', 'DESC']],
        })
        : [],
      isManagerViewer || isHr || isSuperAdmin
        ? Task.findAll({
          where: { status: { [Op.notIn]: ['Approved', 'Completed'] }, assigneeUserId: { [Op.ne]: null } },
          include: [
            { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
            { model: User, as: 'assignee', attributes: ['id', 'fullName'] },
          ],
          order: [['dueDate', 'ASC']],
          limit: 50,
        })
        : [],
      isManagerViewer || isHr || isSuperAdmin
        ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] })
        : [],
    ]);

    const approvalQueue = isSuperAdmin && !isHr ? superAdminHrQueue : (isHr && isSuperAdmin ? [...superAdminHrQueue, ...hrQueue] : hrQueue);

    res.render('operations/leaves', {
      title: 'Leave Management',
      myLeaves,
      approvalQueue,
      teamLeaveView,
      conflicts,
      affectedTasks,
      teamMembers,
      isSuperAdmin,
      isHr,
      isManagerViewer,
      canApproveAny: isSuperAdmin || isHr,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.applyLeave = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const leaveType = ['Casual', 'Sick', 'Academic', 'Emergency', 'Unpaid'].includes(req.body.leaveType)
    ? req.body.leaveType
    : 'Casual';
  const startDate = String(req.body.startDate || '').trim();
  const endDate = String(req.body.endDate || '').trim();
  const reason = String(req.body.reason || '').trim().slice(0, 1000);

  if (!startDate || !endDate || !reason || endDate < startDate) {
    return res.redirect(`${basePath}/hr/leaves?error=Valid+start+date,+end+date,+and+reason+are+required.`);
  }

  const diffDays = Math.max(1, Math.round((new Date(endDate) - new Date(startDate)) / (1000 * 60 * 60 * 24)) + 1);
  // Server-side multi-role precedence (ignore any client-supplied role)
  const effectiveRoleSlug = resolveEffectiveRoleSlug(req.wsUser.roles);

  try {
    let status = 'Pending';
    let assignedApproverId = null;

    if (effectiveRoleSlug === 'super_admin') {
      status = 'Recorded';
    } else if (effectiveRoleSlug === 'hr') {
      const sa = await User.findOne({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'super_admin' }, required: true, through: { attributes: [] } }],
        attributes: ['id'],
      });
      assignedApproverId = sa ? sa.id : null;
    } else {
      const hr = await User.findOne({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
        attributes: ['id'],
      });
      assignedApproverId = hr ? hr.id : null;
    }

    const leave = await LeaveRequest.create({
      userId: req.wsUser.id,
      leaveType,
      startDate,
      endDate,
      totalDays: diffDays,
      reason,
      status,
      assignedApproverId,
      applicantRoleSlug: effectiveRoleSlug,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: status === 'Recorded' ? 'SUPER_ADMIN_LEAVE_RECORDED' : 'LEAVE_APPLIED',
      targetType: 'leave_request',
      targetId: leave.id,
      details: { leaveType, startDate, endDate, applicantRoleSlug: effectiveRoleSlug, status },
    });

    if (status === 'Pending' && req.wsUser.email) {
      const approver = assignedApproverId ? await User.findByPk(assignedApproverId, { attributes: ['fullName', 'email'] }) : null;
      await enqueueEmail({
        recipientEmail: req.wsUser.email,
        recipientUserId: req.wsUser.id,
        templateKey: 'leave_confirmation',
        vars: {
          fullName: req.wsUser.fullName,
          leaveType,
          dates: `${startDate} to ${endDate}`,
          approverName: approver?.fullName || 'HR / Super Admin',
        },
        relatedType: 'leave_request',
        relatedId: leave.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
      if (approver?.email) {
        await enqueueEmail({
          recipientEmail: approver.email,
          recipientUserId: assignedApproverId,
          templateKey: 'notification_email',
          vars: {
            priority: 'Normal',
            title: `Leave Approval Needed: ${req.wsUser.fullName}`,
            message: `${req.wsUser.fullName} requested ${leaveType} leave (${startDate} to ${endDate}).`,
          },
          relatedType: 'leave_request',
          relatedId: leave.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }

    const msg = status === 'Recorded'
      ? 'Super+Admin+leave+recorded+(self-declared).'
      : 'Leave+request+submitted+to+designated+approver.';
    res.redirect(`${basePath}/hr/leaves?notice=${msg}`);
  } catch (error) {
    next(error);
  }
};

exports.decideLeave = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const decision = req.body.decision === 'Approved' ? 'Approved' : (req.body.decision === 'Rejected' ? 'Rejected' : null);
  if (!decision) return res.redirect(`${basePath}/hr/leaves?error=Invalid+decision.`);

  const isSuperAdmin = hasAnyRole(req, 'super_admin');
  const isHr = hasAnyRole(req, 'hr');

  // PM and Team Lead must NEVER approve leaves
  if (!isSuperAdmin && !isHr) {
    return res.status(403).render('error', {
      title: 'Access Denied',
      statusCode: 403,
      message: 'Project Managers and Team Leads cannot approve or reject leave requests.',
    });
  }

  try {
    const outcome = await sequelize.transaction(async (transaction) => {
      const leave = await LeaveRequest.findByPk(req.params.id, {
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!leave) {
        const err = new Error('Leave request not found.');
        err.status = 404;
        throw err;
      }

      if (leave.userId === req.wsUser.id) {
        const err = new Error('You cannot approve or reject your own leave request.');
        err.status = 403;
        throw err;
      }

      if (leave.applicantRoleSlug === 'hr' && !isSuperAdmin) {
        const err = new Error('Only Super Admin can approve HR leave requests.');
        err.status = 403;
        throw err;
      }

      if (leave.applicantRoleSlug !== 'hr' && !isHr && !isSuperAdmin) {
        const err = new Error('Only HR can approve this leave request.');
        err.status = 403;
        throw err;
      }

      if (leave.status !== 'Pending') {
        const err = new Error(`Leave request is already ${leave.status}.`);
        err.status = 409;
        throw err;
      }

      // Serialize attendance generation against concurrent checkIn / correctAttendance for this user
      await User.findByPk(leave.userId, { lock: transaction.LOCK.UPDATE, transaction });

      await leave.update({
        status: decision,
        reviewedBy: req.wsUser.id,
        reviewedAt: new Date(),
        reviewNote: String(req.body.reviewNote || '').trim().slice(0, 255) || null,
      }, { transaction });

      let createdLeaveRows = 0;
      let conflictCount = 0;

      if (decision === 'Approved') {
        const allDates = enumerateDates(leave.startDate, leave.endDate);
        const [holidays, shiftAssignments] = await Promise.all([
          Holiday.findAll({ where: { holidayDate: { [Op.in]: allDates } }, transaction }),
          UserShiftAssignment.findAll({
            where: {
              userId: leave.userId,
              effectiveDate: { [Op.lte]: leave.endDate },
              [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: leave.startDate } }],
            },
            include: [{ model: Shift, as: 'shift' }],
            order: [['effectiveDate', 'DESC'], ['id', 'DESC']],
            transaction,
          }),
        ]);

        const holidaySet = new Set(holidays.map((h) => h.holidayDate));

        for (const d of allDates) {
          if (holidaySet.has(d)) continue;

          const shiftAssignment = shiftAssignments.find((a) => a.effectiveDate <= d && (!a.endDate || a.endDate >= d));
          if (!shiftAssignment || !shiftAssignment.shift) {
            await LeaveAttendanceConflict.findOrCreate({
              where: { leaveRequestId: leave.id, conflictDate: d },
              defaults: {
                leaveRequestId: leave.id,
                userId: leave.userId,
                conflictDate: d,
                conflictType: 'missing_shift',
                existingAttendanceId: null,
                existingStatus: 'Missing Effective Shift',
                resolutionStatus: 'Pending',
                createdAt: new Date(),
              },
              transaction,
            });
            conflictCount += 1;
            continue;
          }

          const workingDays = new Set(shiftAssignment.shift.workingDays || []);
          const dayName = WEEKDAY_NAMES[new Date(`${d}T00:00:00Z`).getUTCDay()];
          if (!workingDays.has(dayName)) continue;

          const existingAtt = await AttendanceLog.findOne({
            where: { userId: leave.userId, attendanceDate: d, isVoided: false },
            lock: transaction.LOCK.UPDATE,
            transaction,
          });

          if (existingAtt) {
            await LeaveAttendanceConflict.findOrCreate({
              where: { leaveRequestId: leave.id, conflictDate: d },
              defaults: {
                leaveRequestId: leave.id,
                userId: leave.userId,
                conflictDate: d,
                conflictType: 'existing_attendance',
                existingAttendanceId: existingAtt.id,
                existingStatus: existingAtt.status,
                resolutionStatus: 'Pending',
                createdAt: new Date(),
              },
              transaction,
            });
            conflictCount += 1;
          } else {
            await AttendanceLog.create({
              userId: leave.userId,
              attendanceDate: d,
              status: 'On Leave',
              mode: 'Offline',
              sourceLeaveRequestId: leave.id,
              isVoided: false,
            }, { transaction });
            createdLeaveRows += 1;
          }
        }
      }

      return { leave, createdLeaveRows, conflictCount };
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: `LEAVE_${decision.toUpperCase()}`,
      targetType: 'leave_request',
      targetId: outcome.leave.id,
      details: {
        targetUserId: outcome.leave.userId,
        createdLeaveRows: outcome.createdLeaveRows,
        conflictCount: outcome.conflictCount,
      },
    });

    await Notification.create({
      userId: outcome.leave.userId,
      title: `Leave Request ${decision}`,
      message: `Your leave (${outcome.leave.startDate} to ${outcome.leave.endDate}) was ${decision.toLowerCase()}.`,
      linkPath: '/hr/leaves',
      isRead: false,
      createdAt: new Date(),
    }).catch(() => {});

    const applicant = await User.findByPk(outcome.leave.userId, { attributes: ['id', 'fullName', 'email'] });
    if (applicant?.email) {
      await enqueueEmail({
        recipientEmail: applicant.email,
        recipientUserId: applicant.id,
        templateKey: 'leave_decision',
        vars: {
          fullName: applicant.fullName,
          decision,
          dates: `${outcome.leave.startDate} to ${outcome.leave.endDate}`,
          actorName: req.wsUser.fullName,
          reason: remarks || '',
        },
        relatedType: 'leave_request',
        relatedId: outcome.leave.id,
        triggeredBy: req.wsUser.id,
      }).catch(() => {});
    }

    const noticeMsg = outcome.conflictCount > 0
      ? `Leave ${decision.toLowerCase()}. ${outcome.conflictCount} attendance conflict(s) flagged for HR review.`
      : `Leave ${decision.toLowerCase()}.`;
    res.redirect(`${basePath}/hr/leaves?notice=${encodeURIComponent(noticeMsg)}`);
  } catch (error) {
    if (error.status === 403) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: error.message });
    }
    if (error.status === 404 || error.status === 409 || error.name === 'SequelizeUniqueConstraintError') {
      const msg = error.name === 'SequelizeUniqueConstraintError'
        ? 'Leave approval conflicted with an existing attendance record. Please retry.'
        : error.message;
      return res.redirect(`${basePath}/hr/leaves?error=${encodeURIComponent(msg)}`);
    }
    next(error);
  }
};

exports.reverseOrCancelLeave = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const reversalNote = String(req.body.reversalNote || '').trim().slice(0, 255) || 'Cancelled/Reversed';
  const isSuperAdmin = hasAnyRole(req, 'super_admin');
  const isHr = hasAnyRole(req, 'hr');

  try {
    const voidedCount = await sequelize.transaction(async (transaction) => {
      const leave = await LeaveRequest.findByPk(req.params.id, {
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!leave) {
        const err = new Error('Leave request not found.');
        err.status = 404;
        throw err;
      }

      const isOwnerPending = leave.userId === req.wsUser.id && leave.status === 'Pending';
      const canReverseApproved = leave.status === 'Approved' && (isSuperAdmin || (isHr && leave.applicantRoleSlug !== 'hr'));

      if (!isOwnerPending && !canReverseApproved) {
        const err = new Error('You do not have permission to cancel or reverse this leave.');
        err.status = 403;
        throw err;
      }

      const now = new Date();
      let voided = 0;
      if (leave.status === 'Approved') {
        const [affected] = await AttendanceLog.update(
          {
            isVoided: true,
            reversedBy: req.wsUser.id,
            reversedAt: now,
            reversalReason: reversalNote,
          },
          {
            where: { sourceLeaveRequestId: leave.id, isVoided: false },
            transaction,
          }
        );
        voided = affected;
      }

      await leave.update({
        status: 'Cancelled',
        cancelledAt: now,
        reversedBy: req.wsUser.id,
        reversalNote,
      }, { transaction });

      return voided;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'LEAVE_REVERSED_OR_CANCELLED',
      targetType: 'leave_request',
      targetId: req.params.id,
      details: { voidedAttendanceRows: voidedCount, reversalNote },
    });

    res.redirect(`${basePath}/hr/leaves?notice=${encodeURIComponent(`Leave cancelled/reversed (${voidedCount} leave attendance row(s) voided non-destructively).`)}`);
  } catch (error) {
    if (error.status === 403) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: error.message });
    }
    if (error.status === 404) {
      return res.redirect(`${basePath}/hr/leaves?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.resolveConflict = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const resolutionStatus = ['Resolved', 'Ignored'].includes(req.body.resolutionStatus) ? req.body.resolutionStatus : 'Resolved';
  try {
    const conflict = await LeaveAttendanceConflict.findByPk(req.params.id);
    if (!conflict) return res.redirect(`${basePath}/hr/leaves?error=Conflict+not+found.`);
    await conflict.update({
      resolutionStatus,
      resolvedBy: req.wsUser.id,
      resolvedAt: new Date(),
      resolutionNote: String(req.body.resolutionNote || '').trim().slice(0, 255) || null,
    });
    res.redirect(`${basePath}/hr/leaves?notice=Attendance+conflict+marked+${resolutionStatus}.`);
  } catch (error) {
    next(error);
  }
};

exports.reassignAffectedTask = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const taskId = Number(req.body.taskId);
  const toUserId = Number(req.body.toUserId);
  const leaveRequestId = req.body.leaveRequestId ? Number(req.body.leaveRequestId) : null;
  const reason = String(req.body.reason || '').trim().slice(0, 255);

  if (!taskId || !toUserId || !reason) {
    return res.redirect(`${basePath}/hr/leaves?error=Task,+new+assignee,+and+reason+are+required.`);
  }

  try {
    await sequelize.transaction(async (transaction) => {
      const task = await Task.findByPk(taskId, {
        include: [{ model: Project, as: 'project', attributes: ['id', 'projectManagerId', 'teamLeadId'] }],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!task) {
        const err = new Error('Task not found.');
        err.status = 404;
        throw err;
      }

      const isGlobal = hasAnyRole(req, 'super_admin');
      const isProjectOwner = task.project && (task.project.projectManagerId === req.wsUser.id || task.project.teamLeadId === req.wsUser.id);
      if (!isGlobal && !isProjectOwner && !hasAnyRole(req, 'project_manager', 'team_lead')) {
        const err = new Error('You do not have permission to reassign this task.');
        err.status = 403;
        throw err;
      }

      const fromUserId = task.assigneeUserId;
      await task.update({ assigneeUserId: toUserId }, { transaction });
      await TaskReassignment.create({
        taskId: task.id,
        fromUserId,
        toUserId,
        reassignedBy: req.wsUser.id,
        leaveRequestId,
        reason,
        createdAt: new Date(),
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'TASK_REASSIGNED_FOR_LEAVE',
      targetType: 'task',
      targetId: taskId,
      details: { toUserId, leaveRequestId, reason },
    });

    res.redirect(`${basePath}/hr/leaves?notice=Task+reassigned+with+audit+history.`);
  } catch (error) {
    if (error.status === 403) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: error.message });
    }
    if (error.status === 404) {
      return res.redirect(`${basePath}/hr/leaves?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

// ==================== DAILY STAND-UP REPORTS ====================
exports.reportsPage = async (req, res, next) => {
  try {
    const canReviewReports = hasAnyRole(req, 'super_admin', 'project_manager', 'team_lead');
    const isGlobal = hasAnyRole(req, 'super_admin');
    const today = new Date().toISOString().slice(0, 10);

    let teamReportWhere = {};
    let projectWhere = {};
    if (!isGlobal && canReviewReports) {
      const { projectIds, memberIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      const orConds = [];
      if (projectIds.length) orConds.push({ projectId: { [Op.in]: projectIds } });
      if (memberIds.length) orConds.push({ userId: { [Op.in]: memberIds } });
      teamReportWhere = orConds.length ? { [Op.or]: orConds } : { userId: req.wsUser.id };
      projectWhere = { id: { [Op.in]: projectIds.length ? projectIds : [-1] } };
    } else if (!isGlobal) {
      teamReportWhere = { userId: req.wsUser.id };
    }

    const [myReports, teamReports, projects] = await Promise.all([
      DailyReport.findAll({
        where: { userId: req.wsUser.id },
        include: [
          { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
          { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
        ],
        order: [['reportDate', 'DESC']],
        limit: 30,
      }),
      canReviewReports
        ? DailyReport.findAll({
          where: teamReportWhere,
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName', 'username'] },
            { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
            { model: User, as: 'reviewer', attributes: ['id', 'fullName'] },
          ],
          order: [['reportDate', 'DESC']],
          limit: 50,
        })
        : [],
      Project.findAll({ where: projectWhere, attributes: ['id', 'name', 'projectCode'], order: [['name', 'ASC']] }),
    ]);

    res.render('operations/reports', {
      title: 'Daily & Weekly Reports',
      today,
      myReports,
      teamReports,
      projects,
      canReviewReports,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.submitDailyReport = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const reportDate = String(req.body.reportDate || new Date().toISOString().slice(0, 10)).trim();
  const completedYesterday = String(req.body.completedYesterday || '').trim().slice(0, 3000);
  const workingToday = String(req.body.workingToday || '').trim().slice(0, 3000);

  if (!completedYesterday || !workingToday) {
    return res.redirect(`${basePath}/work/reports?error=Please+answer+what+you+completed+yesterday+and+your+plan+for+today.`);
  }

  try {
    const existing = await DailyReport.findOne({ where: { userId: req.wsUser.id, reportDate } });
    const payload = {
      projectId: req.body.projectId ? Number(req.body.projectId) : null,
      workMode: ['Office', 'Work From Home', 'Hybrid', 'Approved Flexible Work'].includes(req.body.workMode) ? req.body.workMode : 'Office',
      morningPlan: String(req.body.morningPlan || '').trim().slice(0, 3000) || null,
      availabilityStatus: ['Available', 'In Focus', 'On Break', 'On Leave', 'Offline'].includes(req.body.availabilityStatus) ? req.body.availabilityStatus : 'Available',
      completedYesterday,
      workingToday,
      blockers: String(req.body.blockers || '').trim().slice(0, 2000) || null,
      hoursSpent: req.body.hoursSpent ? Number(req.body.hoursSpent) : null,
      pendingActivities: String(req.body.pendingActivities || '').trim().slice(0, 2000) || null,
    };

    if (existing) {
      await existing.update(payload);
    } else {
      await DailyReport.create({ userId: req.wsUser.id, reportDate, ...payload });
    }

    res.redirect(`${basePath}/work/reports?notice=Daily+stand-up+report+saved.`);
  } catch (error) {
    next(error);
  }
};

exports.reviewDailyReport = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const reviewerComment = String(req.body.reviewerComment || '').trim().slice(0, 2000);
  if (!reviewerComment) {
    return res.redirect(`${basePath}/work/reports?error=Feedback+comment+cannot+be+empty.`);
  }

  try {
    const report = await DailyReport.findByPk(req.params.id);
    if (!report) return res.redirect(`${basePath}/work/reports?error=Report+not+found.`);

    await report.update({
      reviewerComment,
      reviewedBy: req.wsUser.id,
      reviewedAt: new Date(),
    });

    res.redirect(`${basePath}/work/reports?notice=Feedback+added+to+daily+report.`);
  } catch (error) {
    next(error);
  }
};
