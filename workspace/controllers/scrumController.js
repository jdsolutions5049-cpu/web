const { Op } = require('sequelize');
const { DailyScrumUpdate, Project, Team, TeamMember, ProjectMember, Sprint, Task, User } = require('../models');
const { recordAuditEvent } = require('../services/auditService');

const getAuthorizedScrumScope = async (userId, roles = []) => {
  const isSuperAdmin = roles.includes('super_admin');
  if (isSuperAdmin) {
    const projects = await Project.findAll({ attributes: ['id', 'projectCode', 'name'], order: [['name', 'ASC']] });
    const teams = await Team.findAll({ where: { status: 'active' }, attributes: ['id', 'projectId', 'name'], order: [['name', 'ASC']] });
    return { isSuperAdmin: true, projectIds: projects.map((p) => p.id), teamIds: teams.map((t) => t.id), projects, teams };
  }
  const [ownedProjs, pmMembers, ledTeams, memTeams] = await Promise.all([
    Project.findAll({ where: { projectManagerId: userId }, attributes: ['id', 'projectCode', 'name'] }),
    ProjectMember.findAll({ where: { userId }, attributes: ['projectId'] }),
    Team.findAll({ where: { teamLeadId: userId, status: 'active' }, attributes: ['id', 'projectId', 'name'] }),
    TeamMember.findAll({ where: { userId }, attributes: ['teamId'] }),
  ]);
  const teamIdsSet = new Set(ledTeams.map((t) => Number(t.id)));
  memTeams.forEach((m) => teamIdsSet.add(Number(m.teamId)));
  const memberTeamRows = teamIdsSet.size
    ? await Team.findAll({ where: { id: { [Op.in]: Array.from(teamIdsSet) }, status: 'active' }, attributes: ['id', 'projectId', 'name'] })
    : [];
  const projectIdsSet = new Set(ownedProjs.map((p) => Number(p.id)));
  pmMembers.forEach((m) => projectIdsSet.add(Number(m.projectId)));
  memberTeamRows.forEach((t) => { if (t.projectId) projectIdsSet.add(Number(t.projectId)); });
  const projectIds = Array.from(projectIdsSet);
  const projects = projectIds.length
    ? await Project.findAll({ where: { id: { [Op.in]: projectIds } }, attributes: ['id', 'projectCode', 'name'], order: [['name', 'ASC']] })
    : [];
  const pmProjectIds = new Set(ownedProjs.map((p) => Number(p.id)));
  const pmTeams = pmProjectIds.size
    ? await Team.findAll({ where: { projectId: { [Op.in]: Array.from(pmProjectIds) }, status: 'active' }, attributes: ['id', 'projectId', 'name'] })
    : [];
  const allTeamsMap = new Map();
  [...memberTeamRows, ...pmTeams].forEach((t) => allTeamsMap.set(Number(t.id), t));
  return {
    isSuperAdmin: false,
    pmProjectIds: Array.from(pmProjectIds),
    projectIds,
    teamIds: Array.from(allTeamsMap.keys()),
    projects,
    teams: Array.from(allTeamsMap.values()),
  };
};

exports.scrumPage = async (req, res, next) => {
  try {
    const scope = await getAuthorizedScrumScope(req.wsUser.id, req.wsUser.roles || []);
    const selectedDate = String(req.query.date || new Date().toISOString().slice(0, 10)).trim();
    const selectedTeamId = req.query.teamId ? Number(req.query.teamId) : null;
    if (selectedTeamId && !scope.teamIds.includes(selectedTeamId)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to view Daily Scrum updates for that team.' });
    }

    const [sprints, myTasks, updates] = await Promise.all([
      scope.projectIds.length
        ? Sprint.findAll({ where: { projectId: { [Op.in]: scope.projectIds }, status: { [Op.in]: ['Planned', 'Active'] } }, attributes: ['id', 'projectId', 'sprintCode', 'name'], order: [['startDate', 'DESC']] })
        : [],
      Task.findAll({
        where: { assigneeUserId: req.wsUser.id, status: { [Op.notIn]: ['Completed', 'Cancelled'] } },
        attributes: ['id', 'projectId', 'taskCode', 'title'],
        order: [['id', 'DESC']],
        limit: 50,
      }),
      (scope.teamIds.length || scope.projectIds.length)
        ? DailyScrumUpdate.findAll({
          where: {
            scrumDate: selectedDate,
            ...(selectedTeamId
              ? { teamId: selectedTeamId }
              : (scope.isSuperAdmin
                ? {}
                : {
                  [Op.or]: [
                    { userId: req.wsUser.id },
                    ...(scope.teamIds.length ? [{ teamId: { [Op.in]: scope.teamIds } }] : []),
                    ...(scope.pmProjectIds?.length ? [{ projectId: { [Op.in]: scope.pmProjectIds } }] : []),
                  ],
                })),
          },
          order: [['updatedAt', 'DESC']],
        })
        : [],
    ]);

    const userIds = Array.from(new Set(updates.map((u) => Number(u.userId))));
    const taskIds = Array.from(new Set(updates.map((u) => Number(u.linkedTaskId)).filter(Boolean)));
    const [users, linkedTasks] = await Promise.all([
      userIds.length ? User.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'fullName', 'username'] }) : [],
      taskIds.length ? Task.findAll({ where: { id: { [Op.in]: taskIds } }, attributes: ['id', 'taskCode', 'title'] }) : [],
    ]);
    const userMap = new Map(users.map((u) => [Number(u.id), u]));
    const taskMap = new Map(linkedTasks.map((t) => [Number(t.id), t]));
    const projMap = new Map(scope.projects.map((p) => [Number(p.id), p]));
    const teamMap = new Map(scope.teams.map((t) => [Number(t.id), t]));

    res.render('work/scrum', {
      title: 'Daily Scrum Updates',
      scope,
      selectedDate,
      selectedTeamId,
      sprints,
      myTasks,
      updates,
      userMap,
      taskMap,
      projMap,
      teamMap,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.submitScrumUpdate = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const scope = await getAuthorizedScrumScope(req.wsUser.id, req.wsUser.roles || []);
    const projectId = Number(req.body.projectId);
    const teamId = req.body.teamId ? Number(req.body.teamId) : null;
    const sprintId = req.body.sprintId ? Number(req.body.sprintId) : null;
    const linkedTaskId = req.body.linkedTaskId ? Number(req.body.linkedTaskId) : null;
    const scrumDate = String(req.body.scrumDate || new Date().toISOString().slice(0, 10)).trim();
    const yesterday = String(req.body.yesterday || '').trim().slice(0, 3000);
    const todayText = String(req.body.today || '').trim().slice(0, 3000);
    const blockers = String(req.body.blockers || '').trim().slice(0, 2000) || null;

    if (!projectId || !scope.projectIds.includes(projectId)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not authorized to submit a Daily Scrum update for this project.' });
    }
    if (teamId && !scope.teamIds.includes(teamId)) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You are not an active member of the selected team.' });
    }
    if (!yesterday || !todayText) {
      return res.redirect(`${basePath}/work/scrum?date=${encodeURIComponent(scrumDate)}&error=Yesterday+and+Today+updates+are+required.`);
    }
    if (linkedTaskId) {
      const tk = await Task.findOne({ where: { id: linkedTaskId, projectId } });
      if (!tk) return res.redirect(`${basePath}/work/scrum?date=${encodeURIComponent(scrumDate)}&error=Linked+task+does+not+belong+to+this+project.`);
    }

    const existing = await DailyScrumUpdate.findOne({
      where: { userId: req.wsUser.id, projectId, teamId: teamId || null, sprintId: sprintId || null, scrumDate },
    });
    let record;
    if (existing) {
      record = await existing.update({ projectId, yesterday, today: todayText, blockers, linkedTaskId });
    } else {
      record = await DailyScrumUpdate.create({
        userId: req.wsUser.id,
        projectId,
        teamId,
        sprintId,
        scrumDate,
        yesterday,
        today: todayText,
        blockers,
        linkedTaskId,
      });
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: existing ? 'DAILY_SCRUM_UPDATED' : 'DAILY_SCRUM_SUBMITTED',
      module: 'tasks',
      targetType: 'daily_scrum_update',
      targetId: record.id,
      newValue: { projectId, teamId, sprintId, scrumDate, linkedTaskId },
    });

    res.redirect(`${basePath}/work/scrum?date=${encodeURIComponent(scrumDate)}&notice=${encodeURIComponent(existing ? 'Daily Scrum update saved.' : 'Daily Scrum update submitted.')}`);
  } catch (error) {
    next(error);
  }
};
