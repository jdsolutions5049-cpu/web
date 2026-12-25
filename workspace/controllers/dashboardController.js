const { Op } = require('sequelize');
const {
  User,
  Role,
  LoginHistory,
  AuditLog,
  Candidate,
  Batch,
  Intern,
  Employee,
  Department,
  Domain,
  Project,
  Client,
  ProjectMember,
  Team,
  TeamMember,
  Task,
  Sprint,
  LeaveRequest,
  AttendanceLog,
  Shift,
  UserShiftAssignment,
  DailyReport,
  Evaluation,
  Document,
  LearningProgress,
  Announcement,
  Notification,
  Meeting,
  MeetingParticipant,
  MeetingMinute,
  MeetingActionItem,
  ProjectMilestone,
  ProjectDeliverable,
  ProjectRisk,
  ApprovalRequest,
  WorkSession,
  Certificate,
  LeaveAttendanceConflict,
  InternLifecycleEvent,
  UserSkill,
  LearningResource,
} = require('../models');
const { formatIstTimestamp, formatHumanAuditAction } = require('../services/auditService');
const { computeProjectHealth } = require('./superAdminController');
const { computeTaskTrackingSummary } = require('../services/projectTrackingService');

exports.homeRedirect = (req, res) => {
  const basePath = req.baseUrl || '';
  if (req.session?.wsUser?.id) {
    return res.redirect(`${basePath}/dashboard`);
  }
  res.redirect(`${basePath}/login`);
};

exports.workspaceSearch = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 120);
    const userId = req.wsUser.id;
    const isSuperAdmin = req.wsUser.roles.includes('super_admin');
    const isHrPersonalOnly = req.wsUser.roles.includes('hr') && !req.wsUser.roles.some((r) => ['super_admin', 'project_manager'].includes(r));
    const [pmRows, tmRows, ledTeams, managedProjects] = await Promise.all([
      ProjectMember.findAll({ where: { userId }, attributes: ['projectId'] }),
      TeamMember.findAll({ where: { userId }, attributes: ['teamId'] }),
      Team.findAll({ where: { teamLeadId: userId, status: 'active' }, attributes: ['projectId'] }),
      Project.findAll({ where: { [Op.or]: [{ projectManagerId: userId }, { teamLeadId: userId }] }, attributes: ['id'] }),
    ]);
    const userTeamIds = tmRows.map((r) => r.teamId);
    const joinedTeams = userTeamIds.length
      ? await Team.findAll({ where: { id: { [Op.in]: userTeamIds }, projectId: { [Op.ne]: null } }, attributes: ['projectId'] })
      : [];
    const accessibleProjectIds = Array.from(new Set([
      ...pmRows.map((r) => Number(r.projectId)),
      ...ledTeams.map((t) => Number(t.projectId)),
      ...joinedTeams.map((t) => Number(t.projectId)),
      ...managedProjects.map((p) => Number(p.id)),
    ].filter(Boolean)));

    let tasks = [];
    let projects = [];
    let resources = [];

    if (q) {
      const taskScopeWhere = isSuperAdmin
        ? {}
        : (isHrPersonalOnly
          ? { [Op.or]: [{ assigneeUserId: userId }, { reviewerUserId: userId }] }
          : (accessibleProjectIds.length
            ? { [Op.or]: [{ assigneeUserId: userId }, { projectId: { [Op.in]: accessibleProjectIds } }] }
            : { assigneeUserId: userId }));

      const projectWhere = isSuperAdmin
        ? {}
        : (accessibleProjectIds.length ? { id: { [Op.in]: accessibleProjectIds } } : { id: -1 });

      [tasks, projects, resources] = await Promise.all([
        Task.findAll({
          where: {
            [Op.and]: [
              taskScopeWhere,
              { [Op.or]: [{ title: { [Op.like]: `%${q}%` } }, { taskCode: { [Op.like]: `%${q}%` } }] },
            ],
          },
          include: [{ model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] }],
          order: [['updatedAt', 'DESC']],
          limit: 20,
        }),
        Project.findAll({
          where: {
            [Op.and]: [
              projectWhere,
              { [Op.or]: [{ name: { [Op.like]: `%${q}%` } }, { projectCode: { [Op.like]: `%${q}%` } }] },
            ],
          },
          order: [['updatedAt', 'DESC']],
          limit: 15,
        }),
        LearningResource.findAll({
          where: { title: { [Op.like]: `%${q}%` } },
          order: [['createdAt', 'DESC']],
          limit: 10,
        }),
      ]);
    }

    res.render('search', {
      title: 'Workspace Search',
      q,
      tasks,
      projects,
      resources,
    });
  } catch (error) {
    next(error);
  }
};

const loadOwnInternRecord = async (userId) => Intern.findOne({
  where: { userId },
  include: [
    { model: Domain, as: 'domain' },
    { model: Batch, as: 'batch' },
    { model: Department, as: 'department' },
    {
      model: User,
      as: 'mentor',
      attributes: ['id', 'fullName', 'email', 'phone'],
      include: [
        {
          model: Employee,
          as: 'employeeProfile',
          attributes: ['designation', 'positionTitle'],
          include: [{ model: Department, as: 'department', attributes: ['name'] }],
          required: false,
        },
      ],
    },
  ],
});

const renderInternSection = async (req, res, next, section) => {
  try {
    const internProfile = await loadOwnInternRecord(req.wsUser.id);
    if (!internProfile) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'No active internship profile found for your account.',
      });
    }

    let internTimeline = [];
    let extensionEvents = [];
    let learningCompleted = 0;
    if (section === 'timeline') {
      internTimeline = await InternLifecycleEvent.findAll({
        where: { internId: internProfile.id },
        include: [
          { model: User, as: 'previousMentor', attributes: ['id', 'fullName'], required: false },
          { model: User, as: 'newMentor', attributes: ['id', 'fullName'], required: false },
        ],
        order: [['createdAt', 'DESC']],
        limit: 25,
      });
    } else if (section === 'details') {
      [learningCompleted, extensionEvents] = await Promise.all([
        LearningProgress.count({ where: { userId: req.wsUser.id, status: 'Completed' } }),
        InternLifecycleEvent.findAll({
          where: { internId: internProfile.id, eventType: 'duration_extended' },
          order: [['createdAt', 'DESC']],
          limit: 10,
        }),
      ]);
    }

    const titles = {
      details: 'Internship Details',
      timeline: 'Internship Timeline',
      mentor: 'My Mentor',
    };

    res.render('internship/section', {
      title: titles[section] || 'My Internship',
      section,
      internProfile,
      internTimeline,
      extensionEvents,
      learningCompleted,
    });
  } catch (error) {
    next(error);
  }
};

exports.internDetailsPage = (req, res, next) => renderInternSection(req, res, next, 'details');
exports.internTimelinePage = (req, res, next) => renderInternSection(req, res, next, 'timeline');
exports.internMentorPage = (req, res, next) => renderInternSection(req, res, next, 'mentor');

exports.dashboard = async (req, res, next) => {
  try {
    const userId = req.wsUser.id;
    const roles = req.wsUser.roles || [];
    const DASHBOARD_PRECEDENCE = ['super_admin', 'hr', 'project_manager', 'employee', 'intern'];
    let roleKey = DASHBOARD_PRECEDENCE.find((slug) => roles.includes(slug)) || null;
    if (!roleKey && roles.includes('team_lead')) {
      const hasIntern = await Intern.count({ where: { userId } });
      roleKey = hasIntern ? 'intern' : 'employee';
    }
    if (!roleKey) roleKey = 'employee';
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();

    // Universal My Day data for every role
    const [
      recentLogins,
      todayAttendance,
      currentShift,
      myTodayTasks,
      myUpcomingParticipations,
      unreadNotifications,
      unreadNotificationCount,
      todayReport,
      announcements,
    ] = await Promise.all([
      LoginHistory.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit: 5 }),
      AttendanceLog.findOne({ where: { userId, attendanceDate: today, isVoided: false } }),
      UserShiftAssignment.findOne({
        where: {
          userId,
          effectiveDate: { [Op.lte]: today },
          [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: today } }],
        },
        include: [{ model: Shift, as: 'shift' }],
        order: [['effectiveDate', 'DESC'], ['id', 'DESC']],
      }),
      Task.findAll({
        where: { assigneeUserId: userId, status: { [Op.notIn]: ['Approved', 'Completed'] } },
        include: [{ model: Project, as: 'project', attributes: ['id', 'name', 'projectCode'] }],
        order: [['dueDate', 'ASC'], ['id', 'DESC']],
        limit: 8,
      }),
      MeetingParticipant.findAll({
        where: { userId },
        include: [{
          model: Meeting,
          as: 'meeting',
          where: { scheduledStart: { [Op.gte]: now }, status: { [Op.ne]: 'Cancelled' } },
          required: true,
        }],
        order: [[{ model: Meeting, as: 'meeting' }, 'scheduledStart', 'ASC']],
        limit: 5,
      }),
      Notification.findAll({
        where: { userId, isRead: false, deletedAt: null, dismissedAt: null },
        order: [['createdAt', 'DESC']],
        limit: 5,
      }),
      Notification.count({ where: { userId, isRead: false, deletedAt: null, dismissedAt: null } }),
      DailyReport.findOne({ where: { userId, reportDate: today } }),
      Announcement.findAll({ order: [['createdAt', 'DESC']], limit: 4 }),
    ]);

    const myDay = {
      today,
      todayAttendance,
      currentShift: currentShift?.shift || null,
      tasks: myTodayTasks,
      deadlines: myTodayTasks.filter((t) => t.dueDate && t.dueDate >= today).slice(0, 5),
      upcomingMeetings: myUpcomingParticipations.map((p) => ({ meeting: p.meeting, rsvpStatus: p.rsvpStatus })),
      unreadNotifications,
      unreadNotificationCount,
      todayReport,
      announcements,
    };

    // Role-specific dashboard payloads for all 7 distinct roles
    let roleData = {};
    let metrics = null;

    if (roleKey === 'super_admin') {
      const yesterday = new Date(Date.now() - 24 * 3600 * 1000);
      const [
        totalUsers, activeUsers, inactiveUsers, allEmployees, allInterns, blockedUsers,
        hrCount, pendingInternApprovals, pendingEmployeeApprovals, pendingApprovalRequests,
        allProjects, allMilestones, allTasks, totalTeams, pendingHrLeaves,
        todayPresentCount, liveWorkingCount, recentSecurityLogins, failedLogins24h, upcomingMeetingsCount, recentAuditLogs,
        allMeetings, allMinutes, overdueActionItemsCount,
        liveStaffUsers, todayAttLogs, activeWorkSessions, activeLeavesToday,
        pendingReqRows, pendingInternRows, pendingEmpRows, pendingHrLeaveRows,
      ] = await Promise.all([
        User.count(),
        User.count({ where: { status: 'active' } }),
        User.count({ where: { status: 'inactive' } }),
        Employee.findAll({ attributes: ['id', 'userId', 'employmentStatus', 'approvalStatus'] }),
        Intern.findAll({ attributes: ['id', 'userId', 'completionStatus', 'approvalStatus'] }),
        User.count({ where: { status: 'blocked' } }),
        User.count({ include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }] }),
        Intern.count({ where: { approvalStatus: 'pending_approval' } }),
        Employee.count({ where: { approvalStatus: 'pending_approval' } }),
        ApprovalRequest.count({ where: { status: ['Pending', 'Correction Requested'] } }),
        Project.findAll({
          attributes: ['id', 'name', 'projectCode', 'status', 'priority', 'targetDate', 'progressPercent', 'projectManagerId'],
          include: [{ model: User, as: 'projectManager', attributes: ['id', 'fullName'] }],
        }),
        ProjectMilestone.findAll({ attributes: ['id', 'projectId', 'title', 'dueDate', 'status'] }),
        Task.findAll({ attributes: ['id', 'projectId', 'title', 'priority', 'status', 'dueDate'] }),
        Team.count({ where: { status: 'active' } }),
        LeaveRequest.count({ where: { status: 'Pending', applicantRoleSlug: 'hr' } }),
        AttendanceLog.count({ where: { attendanceDate: today, isVoided: false, status: ['Present', 'Late'] } }),
        WorkSession.count({ where: { endedAt: null, status: 'Working' } }),
        LoginHistory.count({ where: { success: false } }),
        LoginHistory.count({ where: { success: false, createdAt: { [Op.gte]: yesterday } } }),
        Meeting.count({ where: { scheduledStart: { [Op.gte]: now }, status: { [Op.ne]: 'Cancelled' } } }),
        AuditLog.findAll({ include: [{ model: User, as: 'actor', attributes: ['id', 'fullName'] }], order: [['createdAt', 'DESC']], limit: 8 }),
        Meeting.findAll({ where: { status: { [Op.ne]: 'Cancelled' } }, attributes: ['id', 'scheduledEnd', 'status'] }),
        MeetingMinute.findAll({ where: { isFinalized: true }, attributes: ['meetingId'] }),
        MeetingActionItem.count({ where: { dueDate: { [Op.lt]: today }, status: { [Op.notIn]: ['Completed', 'Done'] } } }),
        User.findAll({
          where: { status: 'active' },
          include: [
            { model: Role, as: 'roles', attributes: ['name', 'slug'], through: { attributes: [] } },
            { model: Employee, as: 'employeeProfile', attributes: ['designation'] },
          ],
          attributes: ['id', 'fullName', 'username'],
          order: [['fullName', 'ASC']],
          limit: 50,
        }),
        AttendanceLog.findAll({ where: { attendanceDate: today, isVoided: false } }),
        WorkSession.findAll({ where: { endedAt: null } }),
        LeaveRequest.findAll({ where: { status: 'Approved', startDate: { [Op.lte]: today }, endDate: { [Op.gte]: today } }, attributes: ['userId'] }),
        ApprovalRequest.findAll({
          where: { status: ['Pending', 'Correction Requested'] },
          include: [{ model: User, as: 'requester', attributes: ['id', 'fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 5,
        }),
        Intern.findAll({
          where: { approvalStatus: 'pending_approval' },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 4,
        }),
        Employee.findAll({
          where: { approvalStatus: 'pending_approval' },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 4,
        }),
        LeaveRequest.findAll({
          where: { status: 'Pending', applicantRoleSlug: 'hr' },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 4,
        }),
      ]);

      const activeEmployees = allEmployees.filter((e) => e.employmentStatus === 'active' && e.approvalStatus === 'approved').length;
      const activeInterns = allInterns.filter((i) => ['onboarding', 'active'].includes(i.completionStatus) && i.approvalStatus === 'approved').length;
      const convertedInterns = allInterns.filter((i) => i.completionStatus === 'converted').length;
      const totalInternProfiles = allInterns.length;
      const uniqueWorkforcePersons = new Set([
        ...allEmployees.map((e) => e.userId),
        ...allInterns.map((i) => i.userId),
      ].filter(Boolean)).size;

      const activeProjectsList = allProjects.filter((p) => !['Completed', 'Closed'].includes(p.status));
      const needsPmProjects = activeProjectsList.filter((p) => p.projectManagerId === null).length;
      const weekAhead = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      const nearingDeadlineProjects = activeProjectsList.filter((p) => p.targetDate && p.targetDate >= today && p.targetDate <= weekAhead).length;
      const finalizedMeetingIds = new Set(allMinutes.map((m) => m.meetingId));
      const meetingsAwaitingMinutesCount = allMeetings.filter((m) => (m.status === 'Awaiting Minutes' || new Date(m.scheduledEnd) < now) && !finalizedMeetingIds.has(m.id)).length;
      const overdueHighCriticalTasks = allTasks.filter((t) => t.dueDate && t.dueDate < today && ['High', 'Critical'].includes(t.priority) && !['Approved', 'Completed'].includes(t.status)).length;
      const projectHealthMap = new Map();
      const healthList = allProjects.map((p) => {
        const h = computeProjectHealth(
          p,
          allMilestones.filter((m) => m.projectId === p.id),
          allTasks.filter((t) => t.projectId === p.id),
          today
        );
        projectHealthMap.set(p.id, h);
        return h;
      });
      const delayedProjects = healthList.filter((h) => h === 'Delayed').length;
      const atRiskProjects = healthList.filter((h) => h === 'At Risk').length;
      const onTrackProjects = healthList.filter((h) => h === 'On Track').length;
      const completedProjectsHealth = healthList.filter((h) => h === 'Completed').length;
      const avgProjectProgress = activeProjectsList.length
        ? Math.round(activeProjectsList.reduce((s, p) => s + Number(p.progressPercent || 0), 0) / activeProjectsList.length)
        : 0;

      const statusColors = {
        Planned: '#64748b',
        'In Progress': '#2563eb',
        'On Hold': '#d97706',
        Completed: '#16a34a',
        Closed: '#475569',
      };
      const statusDistribution = ['Planned', 'In Progress', 'On Hold', 'Completed', 'Closed'].map((st) => ({
        status: st,
        count: allProjects.filter((p) => p.status === st).length,
        color: statusColors[st] || '#2563eb',
      }));
      const healthDistribution = [
        { health: 'On Track', count: onTrackProjects, color: '#16a34a' },
        { health: 'At Risk', count: atRiskProjects, color: '#d97706' },
        { health: 'Delayed', count: delayedProjects, color: '#dc2626' },
        { health: 'Completed', count: completedProjectsHealth, color: '#2563eb' },
      ];

      const pmMap = new Map();
      for (const p of activeProjectsList) {
        const pmKey = p.projectManagerId || 'unassigned';
        const pmName = p.projectManager ? p.projectManager.fullName : 'Unassigned';
        if (!pmMap.has(pmKey)) {
          pmMap.set(pmKey, { pmId: p.projectManagerId, name: pmName, activeProjects: 0, overdueTasks: 0, totalProgress: 0 });
        }
        const entry = pmMap.get(pmKey);
        entry.activeProjects += 1;
        entry.totalProgress += Number(p.progressPercent || 0);
        entry.overdueTasks += allTasks.filter((t) => t.projectId === p.id && t.dueDate && t.dueDate < today && !['Approved', 'Completed'].includes(t.status)).length;
      }
      const pmWorkload = Array.from(pmMap.values())
        .map((m) => ({ ...m, avgProgress: m.activeProjects ? Math.round(m.totalProgress / m.activeProjects) : 0 }))
        .sort((a, b) => b.activeProjects - a.activeProjects)
        .slice(0, 6);

      const projectLookup = new Map(allProjects.map((p) => [p.id, p]));
      const overdueTasksList = allTasks
        .filter((t) => t.dueDate && t.dueDate < today && !['Approved', 'Completed'].includes(t.status))
        .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
        .slice(0, 5)
        .map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          dueDate: t.dueDate,
          projectId: t.projectId,
          projectName: projectLookup.get(t.projectId)?.name || `Project #${t.projectId}`,
        }));

      const upcomingDeadlines = activeProjectsList
        .filter((p) => p.targetDate && p.targetDate >= today)
        .sort((a, b) => String(a.targetDate).localeCompare(String(b.targetDate)))
        .slice(0, 5)
        .map((p) => ({
          id: p.id,
          name: p.name,
          projectCode: p.projectCode,
          targetDate: p.targetDate,
          health: projectHealthMap.get(p.id) || 'On Track',
        }));

      const projectProgressInsights = activeProjectsList.slice(0, 6).map((p) => {
        const pTasks = allTasks.filter((t) => t.projectId === p.id);
        const doneTasks = pTasks.filter((t) => ['Approved', 'Completed'].includes(t.status)).length;
        return {
          id: p.id,
          name: p.name,
          projectCode: p.projectCode,
          progressPercent: Number(p.progressPercent || 0),
          taskCount: pTasks.length,
          completedTasks: doneTasks,
          health: projectHealthMap.get(p.id) || 'On Track',
        };
      });

      const attMap = new Map(todayAttLogs.map((a) => [a.userId, a]));
      const sessMap = new Map(activeWorkSessions.map((s) => [s.userId, s]));
      const leaveSet = new Set(activeLeavesToday.map((l) => l.userId));
      const monitorCounts = { working: 0, onBreak: 0, onLeave: 0, notCheckedIn: 0 };
      const monitorPeople = liveStaffUsers.map((u) => {
        const att = attMap.get(u.id);
        const sess = sessMap.get(u.id);
        let state = 'Not Checked In';
        if (leaveSet.has(u.id) || att?.status === 'On Leave') {
          state = 'On Leave';
          monitorCounts.onLeave += 1;
        } else if (sess?.status === 'On Break' || att?.status === 'On Break') {
          state = 'On Break';
          monitorCounts.onBreak += 1;
        } else if (sess?.status === 'Working' || (att?.checkInAt && !att?.checkOutAt)) {
          state = 'Working';
          monitorCounts.working += 1;
        } else {
          monitorCounts.notCheckedIn += 1;
        }
        const roleLabel = u.employeeProfile?.designation || (u.roles && u.roles[0] ? u.roles[0].name : 'Staff');
        return {
          id: u.id,
          fullName: u.fullName,
          roleLabel,
          state,
          workMode: att?.workMode || sess?.workMode || null,
          checkInAt: att?.checkInAt || null,
        };
      });
      const statePriority = { Working: 1, 'On Break': 2, 'On Leave': 3, 'Not Checked In': 4 };
      monitorPeople.sort((a, b) => (statePriority[a.state] || 9) - (statePriority[b.state] || 9));

      const formatAge = (dt) => {
        if (!dt) return '—';
        const hrs = Math.max(0, Math.floor((Date.now() - new Date(dt).getTime()) / 3600000));
        if (hrs < 1) return 'Just now';
        if (hrs < 24) return `${hrs}h waiting`;
        return `${Math.floor(hrs / 24)}d waiting`;
      };
      const pendingApprovalsList = [
        ...pendingInternRows.map((i) => ({ id: `int-${i.id}`, title: i.user?.fullName || i.internCode, type: 'Intern Onboarding', createdAt: i.createdAt, age: formatAge(i.createdAt), href: '/admin/approvals' })),
        ...pendingEmpRows.map((e) => ({ id: `emp-${e.id}`, title: e.user?.fullName || e.employeeCode, type: 'Employee Onboarding', createdAt: e.createdAt, age: formatAge(e.createdAt), href: '/admin/approvals' })),
        ...pendingHrLeaveRows.map((l) => ({ id: `hrl-${l.id}`, title: l.user?.fullName || 'HR Member', type: `${l.leaveType} Leave`, createdAt: l.createdAt, age: formatAge(l.createdAt), href: '/admin/approvals' })),
        ...pendingReqRows.map((r) => ({ id: `req-${r.id}`, title: r.requester?.fullName || r.title, type: r.requestType, createdAt: r.createdAt, age: formatAge(r.createdAt), href: '/admin/approvals' })),
      ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)).slice(0, 6);

      const portfolioAnalytics = {
        totalProjects: allProjects.length,
        statusDistribution,
        healthDistribution,
        pmWorkload,
        overdueTasksList,
        upcomingDeadlines,
        projectProgressInsights,
      };

      metrics = {
        totalUsers, activeUsers, inactiveUsers, activeEmployees, activeInterns, convertedInterns, totalInternProfiles, uniqueWorkforcePersons, blockedUsers, hrCount,
        pendingApprovals: pendingInternApprovals + pendingEmployeeApprovals + pendingApprovalRequests + pendingHrLeaves,
        activeProjects: activeProjectsList.length, avgProjectProgress, delayedProjects, atRiskProjects,
        needsPmProjects, nearingDeadlineProjects, overdueHighCriticalTasks,
        totalTeams, pendingHrLeaves, todayPresentCount, liveWorkingCount, recentSecurityLogins, failedLogins24h,
        unreadNotificationCount,
        upcomingMeetingsCount, meetingsAwaitingMinutesCount, overdueActionItemsCount,
      };
      roleData = {
        recentAuditLogs, pendingInternApprovals, pendingEmployeeApprovals, pendingApprovalRequests,
        formatIstTimestamp, formatHumanAuditAction, portfolioAnalytics,
        monitorCounts, monitorPeople: monitorPeople.slice(0, 6),
        pendingApprovalsList,
      };
    } else if (roleKey === 'hr') {
      const in15Days = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
      const [
        activeEmployees,
        activeInterns,
        totalCandidates,
        selectedCandidates,
        pendingInterns,
        pendingEmployees,
        rejectedInterns,
        rejectedEmployees,
        pendingLeaves,
        unresolvedConflicts,
        activeShifts,
        activeBatches,
        activeDomains,
        todayPresent,
        recentCandidates,
        allCandidateStatuses,
        pendingOnboardingInterns,
        pendingOnboardingEmployees,
        endingSoonInterns,
        unassignedMentorInterns,
        mentorAssignedInterns,
        issuedCertificates,
        pendingLeaveRows,
        recentHrAudits,
        hrNotifications,
      ] = await Promise.all([
        Employee.count({ where: { approvalStatus: 'approved', employmentStatus: 'active' } }),
        Intern.count({ where: { approvalStatus: 'approved', completionStatus: 'active' } }),
        Candidate.count(),
        Candidate.count({ where: { status: ['Selected', 'Joining Confirmed'] } }),
        Intern.count({ where: { approvalStatus: 'pending_approval' } }),
        Employee.count({ where: { approvalStatus: 'pending_approval' } }),
        Intern.count({ where: { approvalStatus: 'rejected' } }),
        Employee.count({ where: { approvalStatus: 'rejected' } }),
        LeaveRequest.count({ where: { status: 'Pending', applicantRoleSlug: { [Op.ne]: 'hr' } } }),
        LeaveAttendanceConflict.count({ where: { resolutionStatus: 'Pending' } }),
        Shift.count({ where: { isActive: true } }),
        Batch.count({ where: { status: 'active' } }),
        Domain.count({ where: { isActive: true } }),
        AttendanceLog.count({ where: { attendanceDate: today, isVoided: false, status: ['Present', 'Late'] } }),
        Candidate.findAll({
          include: [{ model: Department, as: 'department', attributes: ['name'], required: false }],
          order: [['createdAt', 'DESC']],
          limit: 6,
        }),
        Candidate.findAll({ attributes: ['status'] }),
        Intern.findAll({
          where: { approvalStatus: { [Op.in]: ['pending_approval', 'rejected'] } },
          include: [{ model: User, as: 'user', attributes: ['fullName', 'email'] }],
          order: [['updatedAt', 'DESC']],
          limit: 5,
        }),
        Employee.findAll({
          where: { approvalStatus: { [Op.in]: ['pending_approval', 'rejected'] } },
          include: [{ model: User, as: 'user', attributes: ['fullName', 'email'] }],
          order: [['updatedAt', 'DESC']],
          limit: 5,
        }),
        Intern.findAll({
          where: {
            approvalStatus: 'approved',
            completionStatus: 'active',
            endDate: { [Op.ne]: null, [Op.lte]: in15Days },
          },
          include: [
            { model: User, as: 'user', attributes: ['fullName'] },
            { model: User, as: 'mentor', attributes: ['fullName'] },
          ],
          order: [['endDate', 'ASC']],
          limit: 8,
        }),
        Intern.count({ where: { approvalStatus: 'approved', completionStatus: 'active', mentorUserId: null } }),
        Intern.findAll({
          where: { approvalStatus: 'approved', completionStatus: 'active', mentorUserId: { [Op.ne]: null } },
          include: [{ model: User, as: 'mentor', attributes: ['id', 'fullName'] }],
        }),
        Certificate.findAll({ where: { status: 'Issued' }, attributes: ['internId'] }),
        LeaveRequest.findAll({
          where: { status: 'Pending', applicantRoleSlug: { [Op.ne]: 'hr' } },
          include: [{ model: User, as: 'user', attributes: ['fullName'] }],
          order: [['createdAt', 'ASC']],
          limit: 5,
        }),
        AuditLog.findAll({
          where: { targetType: { [Op.in]: ['candidate', 'intern', 'employee', 'department', 'designation', 'certificate', 'leave_request', 'shift'] } },
          include: [{ model: User, as: 'actor', attributes: ['fullName'] }],
          order: [['createdAt', 'DESC']],
          limit: 6,
        }),
        Notification.findAll({
          where: { userId },
          order: [['createdAt', 'DESC']],
          limit: 5,
        }),
      ]);

      const stageCounts = {};
      for (const c of allCandidateStatuses) {
        stageCounts[c.status] = (stageCounts[c.status] || 0) + 1;
      }

      const mentorMap = new Map();
      for (const i of mentorAssignedInterns) {
        if (!i.mentor) continue;
        const prev = mentorMap.get(i.mentor.id) || { mentorName: i.mentor.fullName, count: 0 };
        prev.count += 1;
        mentorMap.set(i.mentor.id, prev);
      }

      const issuedInternIds = new Set(issuedCertificates.map((c) => Number(c.internId)));
      const eligibleForCertInterns = await Intern.findAll({
        where: { approvalStatus: 'approved', completionStatus: { [Op.in]: ['active', 'completed'] } },
        include: [{ model: User, as: 'user', attributes: ['fullName'] }],
        order: [['endDate', 'ASC']],
      });
      const pendingCertInterns = eligibleForCertInterns.filter((i) => !issuedInternIds.has(Number(i.id))).slice(0, 6);
      const activeCandidates = allCandidateStatuses.filter((c) => !['Rejected', 'Joining Confirmed'].includes(c.status)).length;

      roleData = {
        activeEmployees,
        activeInterns,
        totalCandidates,
        activeCandidates,
        selectedCandidates,
        pendingInterns,
        pendingEmployees,
        rejectedInterns,
        rejectedEmployees,
        pendingLeaves,
        unresolvedConflicts,
        activeShifts,
        activeBatches,
        activeDomains,
        todayPresent,
        recentCandidates,
        stageCounts,
        pendingOnboardingInterns,
        pendingOnboardingEmployees,
        endingSoonInterns,
        unassignedMentorInterns,
        mentorOverview: Array.from(mentorMap.values()).sort((a, b) => b.count - a.count).slice(0, 6),
        certificatesIssuedCount: issuedCertificates.length,
        pendingCertInterns,
        pendingLeaveRows,
        recentHrAudits: recentHrAudits.map((a) => ({
          id: a.id,
          actorName: a.actor ? a.actor.fullName : 'System',
          actionLabel: formatHumanAuditAction(a.action),
          timeLabel: formatIstTimestamp(a.createdAt),
        })),
        hrNotifications,
      };
    } else if (roleKey === 'project_manager') {
      const assignedProjects = await Project.findAll({
        where: { projectManagerId: userId },
        include: [
          { model: Client, as: 'client', attributes: ['id', 'companyName'] },
          {
            model: Team,
            as: 'projectTeams',
            where: { status: 'active' },
            required: false,
            include: [
              { model: User, as: 'teamLead', attributes: ['id', 'fullName'] },
              { model: TeamMember, as: 'teamMemberships', include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] },
            ],
          },
          { model: ProjectMilestone, as: 'milestones' },
          { model: ProjectMember, as: 'projectMemberships', include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] },
        ],
        order: [['updatedAt', 'DESC']],
        limit: 15,
      });
      const projIds = assignedProjects.map((p) => p.id);
      const [pmTasks, pmDeliverables, pmRaid, pmScopeRequests, approvedTeamLeaves, todayLogs] = await Promise.all([
        projIds.length
          ? Task.findAll({
              where: { projectId: { [Op.in]: projIds } },
              include: [{ model: User, as: 'assignee', attributes: ['id', 'fullName'] }],
              order: [['dueDate', 'ASC'], ['id', 'DESC']],
            })
          : [],
        projIds.length
          ? ProjectDeliverable.findAll({
              where: { projectId: { [Op.in]: projIds }, status: { [Op.in]: ['Submitted', 'Under Review'] } },
              include: [{ model: User, as: 'submitter', attributes: ['id', 'fullName'] }, { model: Task, as: 'task', attributes: ['id', 'taskCode', 'title'] }],
              order: [['createdAt', 'ASC']],
            })
          : [],
        projIds.length ? ProjectRisk.findAll({ where: { projectId: { [Op.in]: projIds }, status: { [Op.ne]: 'Closed' } } }) : [],
        projIds.length ? ApprovalRequest.findAll({ where: { projectId: { [Op.in]: projIds }, status: ['Pending', 'Correction Requested'] } }) : [],
        // PM sees ONLY approved leave dates & availability impact (never reasons or medical details)
        LeaveRequest.findAll({
          where: { status: 'Approved', endDate: { [Op.gte]: today } },
          attributes: ['id', 'userId', 'startDate', 'endDate', 'status'],
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
          limit: 12,
        }),
        AttendanceLog.findAll({ where: { attendanceDate: today, isVoided: false }, attributes: ['userId', 'status', 'mode'] }),
      ]);

      const pendingReviews = pmTasks.filter((t) => t.status === 'Under Review').length;
      const overdueTasks = pmTasks.filter((t) => t.dueDate && t.dueDate < today && !['Approved', 'Completed', 'Cancelled'].includes(t.status)).length;
      const blockedTasks = pmTasks.filter((t) => t.status === 'Blocked').length;
      const unassignedTasks = pmTasks.filter((t) => !t.assigneeUserId && !['Approved', 'Completed', 'Cancelled'].includes(t.status)).length;

      const projectCards = assignedProjects.map((p) => {
        const pTasks = pmTasks.filter((t) => t.projectId === p.id && t.status !== 'Cancelled');
        const doneTasks = pTasks.filter((t) => ['Approved', 'Completed'].includes(t.status)).length;
        const pMilestones = p.milestones || [];
        const health = computeProjectHealth(p, pMilestones, pTasks, today);
        const upcomingMs = pMilestones.filter((m) => m.status !== 'Completed' && m.dueDate).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0] || null;
        return {
          project: p,
          health,
          taskCount: pTasks.length,
          completedTasks: doneTasks,
          progressLabel: pTasks.length ? `${Math.round((doneTasks / pTasks.length) * 100)}% (${doneTasks}/${pTasks.length})` : 'No tasks created yet',
          upcomingMs,
        };
      });

      const attentionQueue = [
        ...pmTasks.filter((t) => t.dueDate && t.dueDate < today && ['High', 'Critical'].includes(t.priority) && !['Approved', 'Completed', 'Cancelled'].includes(t.status))
          .slice(0, 4).map((t) => ({ kind: 'Overdue Critical/High Task', title: `${t.taskCode} · ${t.title}`, owner: t.assignee?.fullName || 'Unassigned', deadline: t.dueDate, href: `/work/tasks/${t.id}` })),
        ...pmTasks.filter((t) => t.status === 'Blocked')
          .slice(0, 3).map((t) => ({ kind: 'Blocked Task', title: `${t.taskCode} · ${t.title}`, owner: t.assignee?.fullName || 'Unassigned', deadline: t.dueDate || 'TBD', href: `/work/tasks/${t.id}` })),
        ...pmTasks.filter((t) => !t.assigneeUserId && !['Approved', 'Completed', 'Cancelled'].includes(t.status))
          .slice(0, 3).map((t) => ({ kind: 'Unassigned Task', title: `${t.taskCode} · ${t.title}`, owner: 'Needs Assignee', deadline: t.dueDate || 'TBD', href: `/work/tasks/${t.id}` })),
        ...pmDeliverables.slice(0, 3).map((d) => ({ kind: 'Deliverable Review', title: d.title, owner: d.submitter?.fullName || 'Member', deadline: d.task?.taskCode || 'Project', href: `/projects/${d.projectId}` })),
      ].slice(0, 8);

      const teamLeadExecution = [];
      assignedProjects.forEach((p) => {
        (p.projectTeams || []).forEach((t) => {
          const tTasks = pmTasks.filter((tk) => tk.teamId === t.id && tk.status !== 'Cancelled');
          const leadOwnTasks = t.teamLeadId ? tTasks.filter((tk) => Number(tk.assigneeUserId) === Number(t.teamLeadId)) : [];
          teamLeadExecution.push({
            projectCode: p.projectCode,
            projectId: p.id,
            teamId: t.id,
            teamName: t.name,
            teamLeadName: t.teamLead ? t.teamLead.fullName : 'Unassigned',
            teamSize: (t.teamMemberships || []).length,
            assignedTasks: tTasks.length,
            completedTasks: tTasks.filter((tk) => ['Approved', 'Completed'].includes(tk.status)).length,
            overdueTasks: tTasks.filter((tk) => tk.dueDate && tk.dueDate < today && !['Approved', 'Completed'].includes(tk.status)).length,
            blockedTasks: tTasks.filter((tk) => tk.status === 'Blocked').length,
            leadOwnTotal: leadOwnTasks.length,
            leadOwnDone: leadOwnTasks.filter((tk) => ['Approved', 'Completed'].includes(tk.status)).length,
          });
        });
      });

      const attByUser = new Map(todayLogs.map((l) => [l.userId, l]));
      const leaveByUser = new Map(approvedTeamLeaves.map((l) => [l.userId, l]));
      const memberMap = new Map();
      assignedProjects.forEach((p) => {
        (p.projectMemberships || []).forEach((pm) => {
          if (pm.user && !memberMap.has(pm.user.id)) memberMap.set(pm.user.id, pm.user);
        });
      });
      const memberWorkload = Array.from(memberMap.values()).map((u) => {
        const uTasks = pmTasks.filter((t) => t.assigneeUserId === u.id && t.status !== 'Cancelled');
        const att = attByUser.get(u.id);
        const lv = leaveByUser.get(u.id);
        return {
          user: u,
          openTasks: uTasks.filter((t) => !['Approved', 'Completed'].includes(t.status)).length,
          completedTasks: uTasks.filter((t) => ['Approved', 'Completed'].includes(t.status)).length,
          overdueTasks: uTasks.filter((t) => t.dueDate && t.dueDate < today && !['Approved', 'Completed'].includes(t.status)).length,
          attendanceStatus: lv ? `On Leave (${lv.startDate} → ${lv.endDate})` : (att ? `${att.status} (${att.mode})` : 'Not Checked In'),
        };
      });

      roleData = {
        assignedProjects,
        projectCards,
        pendingReviews,
        overdueTasks,
        blockedTasks,
        unassignedTasks,
        pendingDeliverablesCount: pmDeliverables.length,
        openRaidCount: pmRaid.length,
        pendingScopeCount: pmScopeRequests.length,
        attentionQueue,
        teamLeadExecution,
        memberWorkload,
        approvedTeamLeaves,
      };
    } else if (roleKey === 'intern') {
      const [internProfile, myLeaves, learningCompleted, allMyTasks, recentNotifications] = await Promise.all([
        Intern.findOne({
          where: { userId },
          include: [
            { model: Domain, as: 'domain' },
            { model: Batch, as: 'batch' },
            { model: Department, as: 'department' },
            {
              model: User,
              as: 'mentor',
              attributes: ['id', 'fullName', 'email', 'phone'],
              include: [
                {
                  model: Employee,
                  as: 'employeeProfile',
                  attributes: ['designation', 'positionTitle'],
                  include: [{ model: Department, as: 'department', attributes: ['name'] }],
                  required: false,
                },
              ],
            },
          ],
        }),
        LeaveRequest.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit: 4 }),
        LearningProgress.count({ where: { userId, status: 'Completed' } }),
        Task.findAll({
          where: { assigneeUserId: userId },
          include: [
            { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
            { model: Team, as: 'team', attributes: ['id', 'name'] },
          ],
          order: [['dueDate', 'ASC'], ['updatedAt', 'DESC']],
        }),
        Notification.findAll({
          where: { userId, deletedAt: null, dismissedAt: null },
          order: [['createdAt', 'DESC']],
          limit: 6,
        }),
      ]);

      const taskProgress = computeTaskTrackingSummary(allMyTasks, today);
      const todoTasks = allMyTasks.filter((t) => ['Backlog', 'To Do'].includes(t.status));
      const inProgressTasksList = allMyTasks.filter((t) => ['In Progress', 'Blocked'].includes(t.status));
      const underReviewTasksList = allMyTasks.filter((t) => t.status === 'Under Review');
      const revisionTasksList = allMyTasks.filter((t) => t.status === 'Revision Required');
      const completedTasksList = allMyTasks.filter((t) => ['Approved', 'Completed'].includes(t.status));

      const meetingIds = myDay.upcomingMeetings.map((m) => m.meeting?.id).filter(Boolean);
      const participantRows = meetingIds.length
        ? await MeetingParticipant.findAll({
          where: { meetingId: { [Op.in]: meetingIds } },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
        })
        : [];
      const participantsByMeeting = new Map();
      for (const p of participantRows) {
        const arr = participantsByMeeting.get(p.meetingId) || [];
        if (p.user?.fullName) arr.push(p.user.fullName);
        participantsByMeeting.set(p.meetingId, arr);
      }

      roleData = {
        internProfile,
        myLeaves,
        learningCompleted,
        recentNotifications,
        participantsByMeeting,
        taskProgress: {
          ...taskProgress,
          pendingTasks: todoTasks.length,
        },
        taskBoard: {
          todo: todoTasks.slice(0, 6),
          inProgress: inProgressTasksList.slice(0, 6),
          underReview: underReviewTasksList.slice(0, 6),
          revisionRequired: revisionTasksList.slice(0, 6),
          completed: completedTasksList.slice(0, 6),
        },
      };
    } else {
      // Employee role
      const [employeeProfile, myLeaves, myDocs, pmRows, tmRows, ledTeams, allMyTasks, recentNotifications] = await Promise.all([
        Employee.findOne({
          where: { userId },
          include: [
            { model: Department, as: 'department' },
            { model: User, as: 'reportingManager', attributes: ['id', 'fullName'] },
          ],
        }),
        LeaveRequest.findAll({ where: { userId }, order: [['createdAt', 'DESC']], limit: 4 }),
        Document.count({ where: { ownerUserId: userId } }),
        ProjectMember.findAll({ where: { userId }, attributes: ['projectId'] }),
        TeamMember.findAll({ where: { userId }, attributes: ['teamId'] }),
        Team.findAll({ where: { teamLeadId: userId, status: 'active' }, attributes: ['projectId'] }),
        Task.findAll({
          where: { assigneeUserId: userId },
          include: [
            { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'] },
            { model: Team, as: 'team', attributes: ['id', 'name'] },
          ],
          order: [['dueDate', 'ASC'], ['updatedAt', 'DESC']],
        }),
        Notification.findAll({
          where: { userId, deletedAt: null, dismissedAt: null },
          order: [['createdAt', 'DESC']],
          limit: 6,
        }),
      ]);
      const memberProjectIds = pmRows.map((r) => r.projectId);
      const userTeamIds = tmRows.map((r) => r.teamId);
      const scopedTeamProjectIds = ledTeams.map((t) => t.projectId).filter(Boolean);
      if (userTeamIds.length) {
        const joinedTeams = await Team.findAll({ where: { id: { [Op.in]: userTeamIds }, projectId: { [Op.ne]: null } }, attributes: ['projectId'] });
        joinedTeams.forEach((t) => { if (t.projectId) scopedTeamProjectIds.push(t.projectId); });
      }
      const empProjectWhere = {
        status: ['Planning', 'In Progress', 'Under Review'],
        [Op.or]: [
          { projectManagerId: userId },
          { teamLeadId: userId },
          ...(memberProjectIds.length ? [{ id: { [Op.in]: memberProjectIds } }] : []),
          ...(scopedTeamProjectIds.length ? [{ id: { [Op.in]: scopedTeamProjectIds } }] : []),
          ...(userTeamIds.length ? [{ teamId: { [Op.in]: userTeamIds } }] : []),
        ],
      };
      const [myProjectsCount, assignedProjectsList] = await Promise.all([
        Project.count({ where: empProjectWhere, distinct: true, col: 'id' }),
        Project.findAll({
          where: empProjectWhere,
          attributes: ['id', 'projectCode', 'name', 'status', 'targetDate'],
          order: [['updatedAt', 'DESC']],
          limit: 5,
        }),
      ]);

      const taskProgress = computeTaskTrackingSummary(allMyTasks, today);
      const todoTasks = allMyTasks.filter((t) => ['Backlog', 'To Do'].includes(t.status));
      const inProgressTasksList = allMyTasks.filter((t) => ['In Progress', 'Blocked'].includes(t.status));
      const underReviewTasksList = allMyTasks.filter((t) => t.status === 'Under Review');
      const revisionTasksList = allMyTasks.filter((t) => t.status === 'Revision Required');
      const completedTasksList = allMyTasks.filter((t) => ['Approved', 'Completed'].includes(t.status));

      const meetingIds = myDay.upcomingMeetings.map((m) => m.meeting?.id).filter(Boolean);
      const participantRows = meetingIds.length
        ? await MeetingParticipant.findAll({
          where: { meetingId: { [Op.in]: meetingIds } },
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
        })
        : [];
      const participantsByMeeting = new Map();
      for (const p of participantRows) {
        const arr = participantsByMeeting.get(p.meetingId) || [];
        if (p.user?.fullName) arr.push(p.user.fullName);
        participantsByMeeting.set(p.meetingId, arr);
      }

      roleData = {
        employeeProfile,
        myLeaves,
        myDocs,
        myProjectsCount,
        assignedProjectsList,
        recentNotifications,
        participantsByMeeting,
        taskProgress: {
          ...taskProgress,
          pendingTasks: todoTasks.length,
        },
        taskBoard: {
          todo: todoTasks.slice(0, 6),
          inProgress: inProgressTasksList.slice(0, 6),
          underReview: underReviewTasksList.slice(0, 6),
          revisionRequired: revisionTasksList.slice(0, 6),
          completed: completedTasksList.slice(0, 6),
        },
      };
    }

    res.render('dashboard', {
      title: 'Dashboard',
      roleKey,
      recentLogins,
      metrics,
      roleData,
      myDay,
      internProfile: roleData.internProfile || null,
      notice: req.query.notice ? String(req.query.notice) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.projects = (req, res) => {
  res.render('projects', {
    title: 'Projects & Tasks',
  });
};

exports.listUsers = async (req, res, next) => {
  try {
    const users = await User.findAll({
      include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
      order: [['createdAt', 'DESC']],
    });
    const roles = await Role.findAll({ order: [['hierarchyLevel', 'DESC']] });

    res.render('users', {
      title: 'People & Roles',
      users,
      roles,
    });
  } catch (error) {
    next(error);
  }
};

exports.auditLogs = async (req, res, next) => {
  try {
    const moduleFilter = String(req.query.module || '').trim();
    const actionFilter = String(req.query.action || '').trim();
    const where = {};
    if (moduleFilter) where.module = moduleFilter;
    if (actionFilter) where.action = { [Op.like]: `%${actionFilter}%` };

    const [logs, logins] = await Promise.all([
      AuditLog.findAll({
        where,
        include: [{ model: User, as: 'actor', attributes: ['id', 'username', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      LoginHistory.findAll({
        include: [{ model: User, as: 'user', attributes: ['id', 'username', 'fullName'] }],
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
    ]);

    res.render('audit-logs', {
      title: 'Global Activity & Audit Trail (IST)',
      logs,
      logins,
      moduleFilter,
      actionFilter,
      formatIstTimestamp,
    });
  } catch (error) {
    next(error);
  }
};

exports.systemGovernance = async (req, res, next) => {
  try {
    const roles = await Role.findAll({ order: [['hierarchyLevel', 'DESC']] });
    res.render('system', {
      title: 'System Governance',
      roles,
    });
  } catch (error) {
    next(error);
  }
};
