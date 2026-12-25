const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  Intern,
  Department,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  Task,
  Meeting,
  MeetingParticipant,
  MeetingMinute,
  MeetingDecision,
  MeetingActionItem,
  ApprovalRequest,
  AuditLog,
  Notification,
} = require('../models');
const { recordAuditEvent, formatIstTimestamp } = require('../services/auditService');
const { enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');
const { getPmAuthorizedProjectAndMemberIds } = require('../services/projectScopeService');

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

const canScheduleForScope = async (req, { scopeType, projectId, teamId, participantIds }) => {
  const roles = req.wsUser.roles;
  if (roles.includes('super_admin')) return { allowed: true };

  if (roles.includes('hr') && ['hr_admin', 'department', 'individual'].includes(scopeType)) {
    return { allowed: true };
  }

  if (roles.includes('project_manager') && ['project', 'individual'].includes(scopeType)) {
    if (scopeType === 'project') {
      const proj = await Project.findOne({
        where: { id: Number(projectId) || 0, projectManagerId: req.wsUser.id },
      });
      if (proj) return { allowed: true };
      const member = await ProjectMember.findOne({ where: { projectId: Number(projectId) || 0, userId: req.wsUser.id } });
      if (member) return { allowed: true };
      return { allowed: false, reason: 'Project Managers can only schedule project meetings within their assigned projects.' };
    }
    return { allowed: true };
  }

  if (roles.includes('team_lead') && ['team', 'individual'].includes(scopeType)) {
    if (scopeType === 'team') {
      const team = await Team.findOne({ where: { id: Number(teamId) || 0, teamLeadId: req.wsUser.id } });
      if (team) return { allowed: true };
      return { allowed: false, reason: 'Team Leads can only schedule team meetings for teams they lead.' };
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'You do not have permission to schedule meetings for this scope.' };
};

const notifyParticipants = async (meeting, userIds, title, message, dedupePrefix) => {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (!uniqueIds.length) return;
  const now = new Date();
  const baseUrl = getWorkspaceBaseUrl();
  const users = await User.findAll({ where: { id: uniqueIds }, attributes: ['id', 'fullName', 'email'] }).catch(() => []);
  const userMap = new Map(users.map((u) => [u.id, u]));

  const tplMap = {
    meeting_invite: 'meeting_invitation',
    meeting_reschedule: 'meeting_rescheduled',
    meeting_cancel: 'meeting_cancelled',
    meeting_minutes: 'meeting_minutes_published',
  };
  const tplKey = tplMap[dedupePrefix] || 'meeting_invitation';

  for (const uid of uniqueIds) {
    await Notification.findOrCreate({
      where: { userId: uid, dedupeKey: `${dedupePrefix}_${meeting.id}_${uid}` },
      defaults: {
        userId: uid,
        senderUserId: meeting.organizerUserId,
        notificationType: 'meeting',
        priority: 'Normal',
        deliveryStatus: 'InApp',
        dedupeKey: `${dedupePrefix}_${meeting.id}_${uid}`,
        title: title.slice(0, 180),
        message: message.slice(0, 500),
        linkPath: `/meetings/${meeting.id}`,
        isRead: false,
        createdAt: now,
      },
    }).catch(() => {});

    const u = userMap.get(uid);
    if (u?.email) {
      await enqueueEmail({
        recipientEmail: u.email,
        recipientUserId: u.id,
        templateKey: tplKey,
        vars: {
          recipientName: u.fullName,
          title: meeting.title,
          meetingType: meeting.meetingType || 'Team Meeting',
          scheduledStart: formatIstTimestamp(meeting.scheduledStart),
          timezone: meeting.timezone || 'Asia/Kolkata',
          location: meeting.locationOrLink || meeting.locationType || 'TBD',
          reason: meeting.cancellationReason || message,
          meetingUrl: `${baseUrl}/meetings/${meeting.id}`,
        },
        relatedType: 'meeting',
        relatedId: meeting.id,
        triggeredBy: meeting.organizerUserId,
        idempotencyKey: `email_${dedupePrefix}_${meeting.id}_${uid}_${meeting.rescheduleCount || 0}`,
      }).catch(() => {});
    }
  }
};

const generateDecisionCode = async (transaction) => {
  const year = new Date().getFullYear();
  const prefix = `JDS-DEC-${year}-`;
  const count = await MeetingDecision.count({
    where: { decisionCode: { [Op.like]: `${prefix}%` } },
    transaction,
  });
  return `${prefix}${String(count + 1).padStart(4, '0')}`;
};

const generateTaskCode = async (transaction) => {
  const year = new Date().getFullYear();
  const prefix = `JDS-TSK-${year}-`;
  const count = await Task.count({
    where: { taskCode: { [Op.like]: `${prefix}%` } },
    transaction,
  });
  return `${prefix}${String(count + 1).padStart(4, '0')}`;
};

const MEETING_TYPES = ['Project Review', 'Sprint Planning', 'Team Meeting', 'Client Meeting', 'HR Review', 'Performance Review', 'Decision Meeting', 'One-to-One'];
const LOCATION_TYPES = ['Office Meeting Room', 'Google Meet Link', 'Zoom Link', 'Other Meeting Link', 'Physical Location'];

exports.meetingsPage = async (req, res, next) => {
  try {
    const canCreate = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    const myParticipations = await MeetingParticipant.findAll({
      where: { userId: req.wsUser.id },
      attributes: ['meetingId'],
    });
    const invitedIds = myParticipations.map((p) => p.meetingId);

    const meetingWhere = isSuperAdmin
      ? {}
      : {
        [Op.or]: [
          { organizerUserId: req.wsUser.id },
          ...(invitedIds.length ? [{ id: { [Op.in]: invitedIds } }] : []),
        ],
      };

    const [meetings, users, departments, projects, teams, allMinutes, allActionItems] = await Promise.all([
      Meeting.findAll({
        where: meetingWhere,
        include: [
          { model: User, as: 'organizer', attributes: ['id', 'fullName', 'username'] },
          { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
          { model: Team, as: 'team', attributes: ['id', 'name'] },
          { model: MeetingParticipant, as: 'participants', attributes: ['id', 'userId', 'rsvpStatus', 'attendanceStatus'] },
        ],
        order: [['scheduledStart', 'DESC']],
        limit: 100,
      }),
      canCreate ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 200 }) : [],
      canCreate ? Department.findAll({ order: [['name', 'ASC']] }) : [],
      canCreate ? Project.findAll({ order: [['name', 'ASC']], limit: 100 }) : [],
      canCreate ? Team.findAll({ order: [['name', 'ASC']], limit: 100 }) : [],
      MeetingMinute.findAll({ attributes: ['meetingId', 'isFinalized'] }),
      MeetingActionItem.findAll({
        include: [{ model: User, as: 'assignee', attributes: ['id', 'fullName'] }, { model: Meeting, as: 'meeting', attributes: ['id', 'title'] }],
        order: [['dueDate', 'ASC']],
        limit: 100,
      }),
    ]);

    const finalizedSet = new Set(allMinutes.filter((m) => m.isFinalized).map((m) => m.meetingId));
    const kpis = {
      upcoming: meetings.filter((m) => new Date(m.scheduledStart) > now && m.status !== 'Cancelled').length,
      today: meetings.filter((m) => new Date(m.scheduledStart).toISOString().slice(0, 10) === todayStr && m.status !== 'Cancelled').length,
      past: meetings.filter((m) => new Date(m.scheduledEnd) < now).length,
      awaitingRsvp: meetings.reduce((acc, m) => acc + (m.participants || []).filter((p) => p.userId === req.wsUser.id && p.rsvpStatus === 'Pending').length, 0),
      awaitingMinutes: meetings.filter((m) => (m.status === 'Awaiting Minutes' || (new Date(m.scheduledEnd) < now && m.status !== 'Cancelled')) && !finalizedSet.has(m.id)).length,
      pendingActionItems: allActionItems.filter((a) => !['Completed', 'Done'].includes(a.status)).length,
      overdueActionItems: allActionItems.filter((a) => a.dueDate && a.dueDate < todayStr && !['Completed', 'Done'].includes(a.status)).length,
    };

    res.render('communication/meetings', {
      title: 'Meetings & Minutes',
      meetings,
      users,
      departments,
      projects,
      teams,
      kpis,
      actionItems: allActionItems,
      meetingTypes: MEETING_TYPES,
      locationTypes: LOCATION_TYPES,
      viewMode: req.query.view === 'calendar' ? 'calendar' : 'list',
      canCreate,
      isSuperAdmin,
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createMeeting = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 180);
  const meetingType = MEETING_TYPES.includes(req.body.meetingType) ? req.body.meetingType : 'Team Meeting';
  const locationType = LOCATION_TYPES.includes(req.body.locationType) ? req.body.locationType : 'Google Meet Link';
  const purpose = String(req.body.purpose || '').trim().slice(0, 2000) || null;
  const timezone = String(req.body.timezone || 'Asia/Kolkata').trim().slice(0, 64) || 'Asia/Kolkata';
  const initialStatus = req.body.status === 'Draft' ? 'Draft' : 'Scheduled';
  const allowedScopes = ['company', 'department', 'project', 'team', 'mentor_intern', 'hr_admin', 'individual'];
  const scopeType = allowedScopes.includes(req.body.scopeType) ? req.body.scopeType : 'individual';

  let scheduledStart = req.body.scheduledStart ? new Date(req.body.scheduledStart) : null;
  let scheduledEnd = req.body.scheduledEnd ? new Date(req.body.scheduledEnd) : null;
  if ((!scheduledStart || Number.isNaN(scheduledStart.getTime())) && req.body.meetingDate && req.body.startTime && req.body.endTime) {
    scheduledStart = new Date(`${req.body.meetingDate}T${req.body.startTime}`);
    scheduledEnd = new Date(`${req.body.meetingDate}T${req.body.endTime}`);
  }

  const rawParticipants = req.body.participantIds;
  const participantIds = (Array.isArray(rawParticipants) ? rawParticipants : (rawParticipants ? [rawParticipants] : []))
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);

  const authCheck = await canScheduleForScope(req, {
    scopeType,
    projectId: req.body.projectId,
    teamId: req.body.teamId,
    participantIds,
  });
  if (!authCheck.allowed) {
    return res.status(403).render('error', {
      title: 'Access Denied',
      statusCode: 403,
      message: authCheck.reason,
    });
  }

  if (!title || !scheduledStart || Number.isNaN(scheduledStart.getTime()) || !scheduledEnd || Number.isNaN(scheduledEnd.getTime()) || scheduledEnd <= scheduledStart) {
    return res.redirect(`${basePath}/meetings?error=Meeting+title+and+valid+start/end+times+are+required.`);
  }

  try {
    let inviteeIds = [...participantIds];
    if (req.body.inviteAllActive === '1' && hasAnyRole(req, 'super_admin')) {
      const allActive = await User.findAll({ where: { status: 'active' }, attributes: ['id'] });
      inviteeIds = allActive.map((u) => u.id);
    } else if (scopeType === 'project' && req.body.projectId && !inviteeIds.length) {
      const members = await ProjectMember.findAll({ where: { projectId: Number(req.body.projectId) }, attributes: ['userId'] });
      inviteeIds = members.map((m) => m.userId);
    } else if (scopeType === 'team' && req.body.teamId && !inviteeIds.length) {
      const members = await TeamMember.findAll({ where: { teamId: Number(req.body.teamId) }, attributes: ['userId'] });
      inviteeIds = members.map((m) => m.userId);
    }
    inviteeIds = Array.from(new Set([req.wsUser.id, ...inviteeIds]));

    const meeting = await sequelize.transaction(async (transaction) => {
      const created = await Meeting.create({
        title,
        meetingType,
        purpose,
        scopeType,
        departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
        projectId: req.body.projectId ? Number(req.body.projectId) : null,
        teamId: req.body.teamId ? Number(req.body.teamId) : null,
        organizerUserId: req.wsUser.id,
        scheduledStart,
        scheduledEnd,
        timezone,
        locationType,
        locationOrLink: String(req.body.locationOrLink || '').trim().slice(0, 500) || null,
        agenda: String(req.body.agenda || '').trim().slice(0, 4000) || null,
        status: initialStatus,
      }, { transaction });

      await MeetingParticipant.bulkCreate(
        inviteeIds.map((uid) => ({
          meetingId: created.id,
          userId: uid,
          rsvpStatus: uid === req.wsUser.id ? 'Accepted' : 'Pending',
          rsvpAt: uid === req.wsUser.id ? new Date() : null,
          attendanceStatus: 'Unmarked',
        })),
        { transaction }
      );

      return created;
    });

    if (initialStatus !== 'Draft') {
      await notifyParticipants(
        meeting,
        inviteeIds.filter((id) => id !== req.wsUser.id),
        `Meeting Invitation: ${meeting.title}`,
        `You are invited to "${meeting.title}" (${meeting.meetingType}).`,
        'meeting_invite'
      );
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'MEETING_SCHEDULED',
      module: 'meetings',
      targetType: 'meeting',
      targetId: meeting.id,
      details: { scopeType, meetingType, participantCount: inviteeIds.length },
    });

    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Meeting+scheduled+and+invitations+sent.`);
  } catch (error) {
    next(error);
  }
};

exports.meetingDetail = async (req, res, next) => {
  try {
    const meeting = await Meeting.findByPk(req.params.id, {
      include: [
        { model: User, as: 'organizer', attributes: ['id', 'fullName', 'username'] },
        { model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] },
        { model: Team, as: 'team', attributes: ['id', 'name'] },
        { model: Department, as: 'department', attributes: ['id', 'name'] },
      ],
    });
    if (!meeting) {
      return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Meeting not found.' });
    }

    const participants = await MeetingParticipant.findAll({
      where: { meetingId: meeting.id },
      include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
      order: [['id', 'ASC']],
    });

    const isSuperAdmin = hasAnyRole(req, 'super_admin');
    const isOrganizer = meeting.organizerUserId === req.wsUser.id;
    const myParticipant = participants.find((p) => p.userId === req.wsUser.id) || null;
    if (!isSuperAdmin && !isOrganizer && !myParticipant) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not a participant of this meeting.' });
    }

    const [minutes, decisions, actionItems, activeUsers, tasks, projects, activityHistory] = await Promise.all([
      MeetingMinute.findAll({
        where: { meetingId: meeting.id },
        include: [
          { model: User, as: 'author', attributes: ['id', 'fullName'] },
          { model: User, as: 'finalizer', attributes: ['id', 'fullName'] },
        ],
        order: [['versionNumber', 'DESC']],
      }),
      MeetingDecision.findAll({
        where: { meetingId: meeting.id },
        include: [{ model: User, as: 'owner', attributes: ['id', 'fullName'] }],
        order: [['createdAt', 'DESC']],
      }),
      MeetingActionItem.findAll({
        where: { meetingId: meeting.id },
        include: [
          { model: User, as: 'assignee', attributes: ['id', 'fullName'] },
          { model: Task, as: 'linkedTask', attributes: ['id', 'taskCode', 'title', 'status'] },
        ],
        order: [['createdAt', 'ASC']],
      }),
      User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 150 }),
      Task.findAll({ attributes: ['id', 'taskCode', 'title'], order: [['id', 'DESC']], limit: 80 }),
      Project.findAll({ attributes: ['id', 'projectCode', 'name'], order: [['name', 'ASC']], limit: 80 }),
      AuditLog.findAll({ where: { targetType: 'meeting', targetId: String(meeting.id) }, order: [['createdAt', 'DESC']], limit: 25 }),
    ]);

    res.render('communication/meeting-detail', {
      title: meeting.title,
      meeting,
      participants,
      myParticipant,
      isOrganizerOrAdmin: isSuperAdmin || isOrganizer,
      minutes,
      decisions,
      actionItems,
      activeUsers,
      tasks,
      projects,
      activityHistory,
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.rsvpMeeting = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const rsvpStatus = ['Accepted', 'Declined', 'Tentative'].includes(req.body.rsvpStatus) ? req.body.rsvpStatus : null;
  if (!rsvpStatus) return res.redirect(`${basePath}/meetings/${req.params.id}?error=Invalid+RSVP+status.`);

  try {
    const participant = await MeetingParticipant.findOne({
      where: { meetingId: req.params.id, userId: req.wsUser.id },
    });
    if (!participant) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not invited to this meeting.' });
    }
    await participant.update({ rsvpStatus, rsvpAt: new Date() });
    res.redirect(`${basePath}/meetings/${req.params.id}?notice=RSVP+updated+to+${rsvpStatus}.`);
  } catch (error) {
    next(error);
  }
};

exports.markMeetingAttendance = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const participantId = Number(req.body.participantId);
  const attendanceStatus = ['Present', 'Absent', 'Excused'].includes(req.body.attendanceStatus) ? req.body.attendanceStatus : null;
  if (!participantId || !attendanceStatus) {
    return res.redirect(`${basePath}/meetings/${req.params.id}?error=Valid+participant+and+attendance+status+required.`);
  }

  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    if (meeting.organizerUserId !== req.wsUser.id && !hasAnyRole(req, 'super_admin')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only the meeting organizer or Super Admin can mark meeting attendance.' });
    }

    // Meeting attendance NEVER alters employee attendance_logs
    await MeetingParticipant.update(
      { attendanceStatus, attendanceMarkedBy: req.wsUser.id, attendanceMarkedAt: new Date() },
      { where: { id: participantId, meetingId: meeting.id } }
    );
    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Meeting+attendance+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.rescheduleMeeting = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const scheduledStart = req.body.scheduledStart ? new Date(req.body.scheduledStart) : null;
  const scheduledEnd = req.body.scheduledEnd ? new Date(req.body.scheduledEnd) : null;
  if (!scheduledStart || Number.isNaN(scheduledStart.getTime()) || !scheduledEnd || Number.isNaN(scheduledEnd.getTime()) || scheduledEnd <= scheduledStart) {
    return res.redirect(`${basePath}/meetings/${req.params.id}?error=Valid+new+start+and+end+times+are+required.`);
  }

  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    if (meeting.organizerUserId !== req.wsUser.id && !hasAnyRole(req, 'super_admin')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only organizer or Super Admin can reschedule.' });
    }
    const nextCount = Number(meeting.rescheduleCount || 0) + 1;
    await meeting.update({
      scheduledStart,
      scheduledEnd,
      status: 'Rescheduled',
      rescheduleCount: nextCount,
    });
    const parts = await MeetingParticipant.findAll({ where: { meetingId: meeting.id }, attributes: ['userId'] });
    await notifyParticipants(
      meeting,
      parts.map((p) => p.userId),
      `Meeting Rescheduled: ${meeting.title}`,
      `Meeting "${meeting.title}" was rescheduled (revision #${nextCount}).`,
      `meeting_resched_${nextCount}`
    );
    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Meeting+rescheduled.`);
  } catch (error) {
    next(error);
  }
};

exports.cancelMeeting = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const cancellationReason = String(req.body.cancellationReason || '').trim().slice(0, 255) || 'Cancelled by organizer';
  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    if (meeting.organizerUserId !== req.wsUser.id && !hasAnyRole(req, 'super_admin')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only organizer or Super Admin can cancel.' });
    }
    await meeting.update({ status: 'Cancelled', cancellationReason });
    const parts = await MeetingParticipant.findAll({ where: { meetingId: meeting.id }, attributes: ['userId'] });
    await notifyParticipants(
      meeting,
      parts.map((p) => p.userId),
      `Meeting Cancelled: ${meeting.title}`,
      `Reason: ${cancellationReason}`,
      'meeting_cancelled'
    );
    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Meeting+cancelled.`);
  } catch (error) {
    next(error);
  }
};

exports.saveMinutesVersion = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const discussionNotes = String(req.body.discussionNotes || '').trim();
  if (!discussionNotes) {
    return res.redirect(`${basePath}/meetings/${req.params.id}?error=Discussion+notes+are+required.`);
  }

  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    if (meeting.organizerUserId !== req.wsUser.id && !hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to record minutes.' });
    }

    const editMinuteId = req.body.minuteId ? Number(req.body.minuteId) : null;
    if (editMinuteId) {
      const existing = await MeetingMinute.findOne({ where: { id: editMinuteId, meetingId: meeting.id } });
      if (!existing) return res.redirect(`${basePath}/meetings/${meeting.id}?error=Minutes+version+not+found.`);
      if (existing.isFinalized) {
        return res.status(409).render('error', {
          title: 'Immutable Minutes',
          statusCode: 409,
          message: `Minutes version v${existing.versionNumber} is finalized and immutable. Create a new version instead.`,
        });
      }
      await existing.update({
        agendaSummary: String(req.body.agendaSummary || '').trim() || null,
        discussionNotes,
        followUpNotes: String(req.body.followUpNotes || '').trim() || null,
      });
      return res.redirect(`${basePath}/meetings/${meeting.id}?notice=Draft+minutes+v${existing.versionNumber}+updated.`);
    }

    const version = await sequelize.transaction(async (transaction) => {
      const maxVer = await MeetingMinute.max('versionNumber', { where: { meetingId: meeting.id }, transaction });
      return MeetingMinute.create({
        meetingId: meeting.id,
        versionNumber: (Number(maxVer) || 0) + 1,
        agendaSummary: String(req.body.agendaSummary || '').trim() || null,
        discussionNotes,
        followUpNotes: String(req.body.followUpNotes || '').trim() || null,
        isFinalized: false,
        createdBy: req.wsUser.id,
      }, { transaction });
    });

    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Minutes+version+v${version.versionNumber}+saved.`);
  } catch (error) {
    next(error);
  }
};

exports.finalizeMinutesVersion = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    if (meeting.organizerUserId !== req.wsUser.id && !hasAnyRole(req, 'super_admin')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Only organizer or Super Admin can finalize minutes.' });
    }
    const minute = await MeetingMinute.findOne({ where: { id: req.params.minId, meetingId: meeting.id } });
    if (!minute) return res.redirect(`${basePath}/meetings/${meeting.id}?error=Minutes+version+not+found.`);
    if (!minute.isFinalized) {
      await minute.update({ isFinalized: true, finalizedBy: req.wsUser.id, finalizedAt: new Date() });
    }
    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Minutes+v${minute.versionNumber}+finalized+(immutable).`);
  } catch (error) {
    next(error);
  }
};

exports.createDecision = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 200);
  const decisionText = String(req.body.decisionText || '').trim();
  if (!title || !decisionText) {
    return res.redirect(`${basePath}/meetings/${req.params.id}?error=Decision+title+and+details+are+required.`);
  }

  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    if (meeting.organizerUserId !== req.wsUser.id && !hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to record decisions.' });
    }

    const supersedeId = req.body.supersedeDecisionId ? Number(req.body.supersedeDecisionId) : null;
    await sequelize.transaction(async (transaction) => {
      const decisionCode = await generateDecisionCode(transaction);
      const created = await MeetingDecision.create({
        meetingId: meeting.id,
        minutesId: req.body.minutesId ? Number(req.body.minutesId) : null,
        decisionCode,
        title,
        decisionText,
        scopeType: meeting.projectId ? 'project' : 'company',
        projectId: meeting.projectId || null,
        ownerUserId: req.body.ownerUserId ? Number(req.body.ownerUserId) : req.wsUser.id,
        status: 'Active',
        createdBy: req.wsUser.id,
      }, { transaction });

      if (supersedeId) {
        await MeetingDecision.update(
          { status: 'Superseded', supersededByDecisionId: created.id },
          { where: { id: supersedeId, status: 'Active' }, transaction }
        );
      }
    });

    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Decision+recorded+in+Decision+Register.`);
  } catch (error) {
    next(error);
  }
};

exports.decisionsRegisterPage = async (req, res, next) => {
  try {
    const isGlobal = hasAnyRole(req, 'super_admin', 'hr');
    const q = String(req.query.q || '').trim();
    const statusFilter = ['Active', 'Superseded', 'Withdrawn', 'Revoked'].includes(req.query.status) ? req.query.status : '';
    const scopeFilter = isGlobal && ['company', 'department', 'project'].includes(req.query.scopeType) ? req.query.scopeType : (!isGlobal ? 'project' : '');
    const projectFilter = req.query.projectId ? Number(req.query.projectId) : null;
    const where = {};
    if (statusFilter) where.status = statusFilter;
    if (scopeFilter) where.scopeType = scopeFilter;

    let projectWhere = {};
    let userWhere = { status: 'active' };
    let allowedMeetingIds = null;
    if (!isGlobal) {
      const [{ projectIds, memberIds }, myParticipations, myOrganized] = await Promise.all([
        getPmAuthorizedProjectAndMemberIds(req.wsUser.id),
        MeetingParticipant.findAll({ where: { userId: req.wsUser.id }, attributes: ['meetingId'] }),
        Meeting.findAll({ where: { organizerUserId: req.wsUser.id }, attributes: ['id'] }),
      ]);
      allowedMeetingIds = Array.from(new Set([
        ...myParticipations.map((p) => p.meetingId),
        ...myOrganized.map((m) => m.id),
      ]));
      const scopeOr = [];
      if (projectFilter && projectIds.includes(projectFilter)) {
        scopeOr.push({ scopeType: 'project', projectId: projectFilter });
      } else if (projectIds.length) {
        scopeOr.push({ scopeType: 'project', projectId: { [Op.in]: projectIds } });
      }
      if (!projectFilter && allowedMeetingIds.length) {
        scopeOr.push({ meetingId: { [Op.in]: allowedMeetingIds } });
      }
      where[Op.and] = [{ [Op.or]: scopeOr.length ? scopeOr : [{ id: -1 }] }];
      projectWhere = { id: { [Op.in]: projectIds.length ? projectIds : [-1] } };
      userWhere = { status: 'active', id: { [Op.in]: memberIds.length ? memberIds : [req.wsUser.id] } };
    } else if (projectFilter) {
      where.projectId = projectFilter;
    }

    if (q) {
      where[Op.or] = [
        { decisionCode: { [Op.like]: `%${q}%` } },
        { title: { [Op.like]: `%${q}%` } },
        { decisionText: { [Op.like]: `%${q}%` } },
        { rationale: { [Op.like]: `%${q}%` } },
      ];
    }

    const activeWhere = isGlobal
      ? { status: 'Active' }
      : { status: 'Active', ...(where[Op.and] ? { [Op.and]: where[Op.and] } : {}) };

    const [decisions, activeDecisions, projects, departments, meetings, approvalRequests, users] = await Promise.all([
      MeetingDecision.findAll({
        where,
        include: [
          { model: Meeting, as: 'meeting', attributes: ['id', 'title', 'scheduledStart'] },
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
          { model: Department, as: 'department', attributes: ['id', 'name'] },
          { model: User, as: 'owner', attributes: ['id', 'fullName'] },
          { model: MeetingDecision, as: 'supersededBy', attributes: ['id', 'decisionCode', 'title'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 120,
      }),
      MeetingDecision.findAll({ where: activeWhere, attributes: ['id', 'decisionCode', 'title'], order: [['createdAt', 'DESC']], limit: 80 }),
      Project.findAll({ where: projectWhere, attributes: ['id', 'projectCode', 'name'], order: [['name', 'ASC']], limit: 100 }),
      isGlobal ? Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }) : Promise.resolve([]),
      Meeting.findAll({
        where: isGlobal ? {} : {
          [Op.or]: [
            ...(projectWhere.id ? [{ projectId: projectWhere.id }] : []),
            ...(allowedMeetingIds && allowedMeetingIds.length ? [{ id: { [Op.in]: allowedMeetingIds } }] : []),
          ],
        },
        attributes: ['id', 'title', 'scheduledStart'],
        order: [['scheduledStart', 'DESC']],
        limit: 60,
      }),
      isGlobal ? ApprovalRequest.findAll({ where: { status: 'Approved' }, attributes: ['id', 'title', 'requestType'], order: [['createdAt', 'DESC']], limit: 60 }) : Promise.resolve([]),
      User.findAll({ where: userWhere, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']], limit: 150 }),
    ]);

    res.render('communication/decisions', {
      title: 'Decision Register',
      decisions,
      activeDecisions,
      projects,
      departments,
      meetings,
      approvalRequests,
      users,
      q,
      statusFilter,
      scopeFilter,
      projectFilter,
      canRecord: hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead'),
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.recordStandaloneDecision = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  if (!hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead')) {
    return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to record decisions.' });
  }
  const title = String(req.body.title || '').trim().slice(0, 200);
  const decisionText = String(req.body.decisionText || '').trim();
  if (!title || !decisionText) {
    return res.redirect(`${basePath}/decisions?error=Decision+title+and+final+decision+are+required.`);
  }

  try {
    const isGlobal = hasAnyRole(req, 'super_admin', 'hr');
    const supersedeId = req.body.supersedeDecisionId ? Number(req.body.supersedeDecisionId) : null;
    const requestedScope = ['company', 'department', 'project'].includes(req.body.scopeType) ? req.body.scopeType : 'company';
    const requestedProjectId = req.body.projectId ? Number(req.body.projectId) : null;
    if (!isGlobal) {
      const { projectIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      if (requestedScope !== 'project' || !requestedProjectId || !projectIds.includes(requestedProjectId)) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Project Managers can only record project-scoped decisions for assigned projects.' });
      }
    }
    const scopeType = requestedScope;
    const created = await sequelize.transaction(async (transaction) => {
      const decisionCode = await generateDecisionCode(transaction);
      const dec = await MeetingDecision.create({
        meetingId: req.body.meetingId ? Number(req.body.meetingId) : null,
        approvalRequestId: req.body.approvalRequestId ? Number(req.body.approvalRequestId) : null,
        decisionCode,
        title,
        statement: String(req.body.statement || '').trim() || null,
        contextProblem: String(req.body.contextProblem || '').trim() || null,
        optionsConsidered: String(req.body.optionsConsidered || '').trim() || null,
        decisionText,
        rationale: String(req.body.rationale || '').trim() || null,
        scopeType,
        departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
        projectId: req.body.projectId ? Number(req.body.projectId) : null,
        ownerUserId: req.body.ownerUserId ? Number(req.body.ownerUserId) : req.wsUser.id,
        decisionAt: new Date(),
        effectiveDate: req.body.effectiveDate || null,
        affectedPeople: String(req.body.affectedPeople || '').trim().slice(0, 500) || null,
        referenceLinks: String(req.body.referenceLinks || '').trim() || null,
        followUpActions: String(req.body.followUpActions || '').trim() || null,
        status: 'Active',
        createdBy: req.wsUser.id,
      }, { transaction });

      if (supersedeId) {
        await MeetingDecision.update(
          { status: 'Superseded', supersededByDecisionId: dec.id },
          { where: { id: supersedeId, status: 'Active' }, transaction }
        );
      }
      return dec;
    });

    await recordAuditEvent({
      req,
      action: 'DECISION_RECORDED',
      module: 'decisions',
      targetType: 'decision',
      targetId: created.id,
      newValue: { decisionCode: created.decisionCode, title: created.title, scopeType, supersedeId },
    }).catch(() => {});

    if (created.ownerUserId) {
      const owner = await User.findByPk(created.ownerUserId, { attributes: ['id', 'email'] });
      if (owner?.email) {
        await enqueueEmail({
          recipientEmail: owner.email,
          recipientUserId: owner.id,
          templateKey: 'decision_published',
          vars: {
            decisionCode: created.decisionCode,
            title: created.title,
            scopeType: created.scopeType,
            decisionText: created.decisionText,
            decisionUrl: `${getWorkspaceBaseUrl()}/decisions/${created.id}`,
          },
          relatedType: 'decision',
          relatedId: created.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }

    res.redirect(`${basePath}/decisions/${created.id}?notice=${encodeURIComponent(`Decision ${created.decisionCode} recorded.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.decisionDetailPage = async (req, res, next) => {
  try {
    const decision = await MeetingDecision.findByPk(req.params.id, {
      include: [
        { model: Meeting, as: 'meeting', attributes: ['id', 'title', 'scheduledStart'] },
        { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
        { model: Department, as: 'department', attributes: ['id', 'name'] },
        { model: ApprovalRequest, as: 'approvalRequest', attributes: ['id', 'title', 'requestType'] },
        { model: User, as: 'owner', attributes: ['id', 'fullName', 'username'] },
        { model: User, as: 'creator', attributes: ['id', 'fullName'] },
        { model: MeetingDecision, as: 'supersededBy', attributes: ['id', 'decisionCode', 'title'] },
      ],
    });
    if (!decision) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Decision not found.' });

    const [supersedes, history] = await Promise.all([
      MeetingDecision.findAll({ where: { supersededByDecisionId: decision.id }, attributes: ['id', 'decisionCode', 'title'] }),
      AuditLog.findAll({ where: { targetType: 'decision', targetId: String(decision.id) }, order: [['createdAt', 'DESC']], limit: 25 }),
    ]);

    res.render('communication/decision-detail', {
      title: `Decision ${decision.decisionCode}`,
      decision,
      supersedes,
      history,
      canManage: hasAnyRole(req, 'super_admin') || decision.ownerUserId === req.wsUser.id || decision.createdBy === req.wsUser.id,
      formatIstTimestamp,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.updateDecisionStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const nextStatus = ['Active', 'Superseded', 'Withdrawn'].includes(req.body.status) ? req.body.status : null;
  if (!nextStatus) return res.redirect(`${basePath}/decisions/${req.params.id}?error=Invalid+status.`);
  try {
    const decision = await MeetingDecision.findByPk(req.params.id);
    if (!decision) return res.redirect(`${basePath}/decisions?error=Decision+not+found.`);
    if (!hasAnyRole(req, 'super_admin') && decision.ownerUserId !== req.wsUser.id && decision.createdBy !== req.wsUser.id) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to update this decision.' });
    }
    const prevStatus = decision.status;
    await decision.update({ status: nextStatus });
    await recordAuditEvent({
      req,
      action: 'DECISION_STATUS_UPDATED',
      module: 'decisions',
      targetType: 'decision',
      targetId: decision.id,
      previousValue: { status: prevStatus },
      newValue: { status: nextStatus },
      reason: String(req.body.reason || '').trim().slice(0, 255) || null,
    }).catch(() => {});
    res.redirect(`${basePath}/decisions/${decision.id}?notice=${encodeURIComponent(`Decision status updated to ${nextStatus}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.createActionItem = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 200);
  if (!title) return res.redirect(`${basePath}/meetings/${req.params.id}?error=Action+item+title+is+required.`);

  try {
    const meeting = await Meeting.findByPk(req.params.id);
    if (!meeting) return res.redirect(`${basePath}/meetings?error=Meeting+not+found.`);
    const assigneeId = req.body.assigneeUserId ? Number(req.body.assigneeUserId) : null;
    await MeetingActionItem.create({
      meetingId: meeting.id,
      title,
      description: String(req.body.description || '').trim() || null,
      assigneeUserId: assigneeId,
      dueDate: req.body.dueDate || null,
      projectId: req.body.projectId ? Number(req.body.projectId) : meeting.projectId,
      status: 'Open',
      createdBy: req.wsUser.id,
    });
    if (assigneeId) {
      const assignee = await User.findByPk(assigneeId, { attributes: ['id', 'fullName', 'email'] });
      if (assignee?.email) {
        await enqueueEmail({
          recipientEmail: assignee.email,
          recipientUserId: assignee.id,
          templateKey: 'meeting_action_item',
          vars: {
            recipientName: assignee.fullName,
            actionTitle: title,
            meetingTitle: meeting.title,
            dueDate: req.body.dueDate || 'TBD',
            meetingUrl: `${getWorkspaceBaseUrl()}/meetings/${meeting.id}`,
          },
          relatedType: 'meeting',
          relatedId: meeting.id,
          triggeredBy: req.wsUser.id,
        }).catch(() => {});
      }
    }
    res.redirect(`${basePath}/meetings/${meeting.id}?notice=Action+item+added.`);
  } catch (error) {
    next(error);
  }
};

exports.linkActionItemToTask = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const taskId = Number(req.body.taskId);
  if (!taskId) return res.redirect(`${basePath}/meetings/${req.params.id}?error=Select+a+task+to+link.`);
  try {
    await MeetingActionItem.update(
      { linkedTaskId: taskId },
      { where: { id: req.params.itemId, meetingId: req.params.id } }
    );
    res.redirect(`${basePath}/meetings/${req.params.id}?notice=Action+item+linked+to+task.`);
  } catch (error) {
    next(error);
  }
};

exports.convertActionItemToTask = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const outcome = await sequelize.transaction(async (transaction) => {
      const item = await MeetingActionItem.findOne({
        where: { id: req.params.itemId, meetingId: req.params.id },
        lock: transaction.LOCK.UPDATE,
        transaction,
      });
      if (!item) {
        const err = new Error('Action item not found.');
        err.status = 404;
        throw err;
      }

      // Idempotency: repeated requests never create duplicate tasks
      if (item.linkedTaskId) {
        const existingTask = await Task.findByPk(item.linkedTaskId, { transaction });
        return { task: existingTask, alreadyConverted: true };
      }

      const projectId = item.projectId || (req.body.projectId ? Number(req.body.projectId) : null);
      if (!projectId) {
        const err = new Error('A project must be associated before converting an action item into a task.');
        err.status = 400;
        throw err;
      }

      const taskCode = await generateTaskCode(transaction);
      const task = await Task.create({
        taskCode,
        title: item.title,
        description: item.description,
        projectId,
        assigneeUserId: item.assigneeUserId || req.wsUser.id,
        assignedBy: req.wsUser.id,
        dueDate: item.dueDate || null,
        status: 'To Do',
      }, { transaction });

      await item.update({ linkedTaskId: task.id, projectId }, { transaction });
      return { task, alreadyConverted: false };
    });

    const msg = outcome.alreadyConverted
      ? `Action item is already linked to task ${outcome.task?.taskCode || ''}.`
      : `Action item converted to task ${outcome.task.taskCode}.`;
    res.redirect(`${basePath}/meetings/${req.params.id}?notice=${encodeURIComponent(msg)}`);
  } catch (error) {
    if (error.status === 400 || error.status === 404) {
      return res.redirect(`${basePath}/meetings/${req.params.id}?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};
