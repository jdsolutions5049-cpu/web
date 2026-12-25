require('dotenv').config();
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');
const workspaceApp = require('../app');
const { sequelize } = require('../config/database');
const {
  User, Role, UserRole, Employee, Intern, Project, ProjectMember, Team, TeamMember,
  Task, TaskReassignment, ProjectOfficialDocument, ProjectDocumentGrant,
  ProjectDocumentAccessLog, ProjectConversation, ProjectConversationParticipant,
  ProjectMessage, ProjectRisk, ApprovalRequest, EmailQueue, Notification, AuditLog,
} = require('../models');
const { hashPassword } = require('../services/passwordService');

const request = (port, method, reqPath, { headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
    let data = '';
    res.on('data', (c) => { data += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
  });
  req.on('error', reject);
  if (body) req.write(body);
  req.end();
});

const extractCookie = (setCookie) => (setCookie || []).map((c) => c.split(';')[0]).join('; ');
const extractCsrf = (html) => (html.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1] || '';

const run = async () => {
  await sequelize.authenticate();
  const app = express();
  app.use('/workspace', workspaceApp);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  const suffix = Date.now().toString().slice(-6);
  const pwHash = await hashPassword('PmEcosystem!Test2026');
  const createdUserIds = [];
  let projA = null;
  let projB = null;
  let projC = null;
  let autoProj = null;

  const mkUser = async (uname, fullName, roleSlugs) => {
    const u = await User.create({
      username: uname,
      email: `${uname}@example.test`,
      fullName,
      passwordHash: pwHash,
      status: 'active',
      mustChangePassword: false,
    });
    createdUserIds.push(u.id);
    for (const slug of roleSlugs) {
      const role = await Role.findOne({ where: { slug } });
      if (role) await UserRole.create({ userId: u.id, roleId: role.id });
    }
    if (roleSlugs.includes('employee') && !roleSlugs.includes('super_admin')) {
      await Employee.create({
        userId: u.id,
        employeeCode: `PM-EMP-${u.id}`,
        designation: 'Software Engineer',
        employmentStatus: 'active',
        approvalStatus: 'approved',
      });
    }
    return u;
  };

  const loginAs = async (username) => {
    const lp = await request(port, 'GET', '/workspace/login');
    const csrf = extractCsrf(lp.body);
    const cookie = extractCookie(lp.headers['set-cookie']);
    const res = await request(port, 'POST', '/workspace/login', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${encodeURIComponent(csrf)}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent('PmEcosystem!Test2026')}`,
    });
    assert.strictEqual(res.status, 302, `Login failed for ${username}`);
    const authCookie = extractCookie(res.headers['set-cookie']) || cookie;
    const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: authCookie } });
    return { cookie: authCookie, csrf: extractCsrf(dash.body) || csrf, dashBody: dash.body };
  };

  try {
    const owner = await mkUser(`pm_own_${suffix}`, 'Owner Test', ['super_admin']);
    const pm = await mkUser(`pm_mgr_${suffix}`, 'PM Test', ['employee', 'project_manager']);
    const tl1 = await mkUser(`pm_tl1_${suffix}`, 'TL One', ['employee', 'team_lead']);
    const tl2 = await mkUser(`pm_tl2_${suffix}`, 'TL Two', ['employee', 'team_lead']);
    const tl3 = await mkUser(`pm_tl3_${suffix}`, 'TL Three', ['employee', 'team_lead']);
    const dev1 = await mkUser(`pm_dev1_${suffix}`, 'Dev One', ['employee']);
    const qa1 = await mkUser(`pm_qa1_${suffix}`, 'QA One', ['employee']);
    const outsider = await mkUser(`pm_out_${suffix}`, 'Outsider Emp', ['employee']);

    projA = await Project.create({
      projectCode: `PM-A-${suffix}`,
      name: `PM Alpha ${suffix}`,
      category: 'Software Development',
      projectScope: 'Internal',
      status: 'In Progress',
      priority: 'High',
      projectManagerId: pm.id,
      createdBy: owner.id,
    });
    projB = await Project.create({
      projectCode: `PM-B-${suffix}`,
      name: `PM Beta ${suffix}`,
      category: 'Cloud',
      projectScope: 'Client',
      status: 'In Progress',
      priority: 'Medium',
      projectManagerId: owner.id,
      createdBy: owner.id,
    });
    await ProjectMember.create({ projectId: projB.id, userId: outsider.id, roleInProject: 'Engineer' });

    const saSess = await loginAs(owner.username);
    const pmSess = await loginAs(pm.username);
    const tl1Sess = await loginAs(tl1.username);
    const dev1Sess = await loginAs(dev1.username);
    const qa1Sess = await loginAs(qa1.username);
    const outSess = await loginAs(outsider.username);

    assert(pmSess.dashBody.includes('Project Delivery &amp; Team Operations'), 'PM dashboard must render');

    // 1. PM creates 3 teams & appoints 3 Team Leads (plus TL1 on a 2nd team)
    for (const [tName, tlUser] of [['Development Team', tl1], ['Data Team', tl2], ['QA Team', tl3]]) {
      const tRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${pmSess.csrf}&name=${encodeURIComponent(tName)}&teamLeadId=${tlUser.id}&description=Scoped+team`,
      });
      assert.strictEqual(tRes.status, 302);
    }
    const devTeam = await Team.findOne({ where: { projectId: projA.id, name: 'Development Team' } });
    const dataTeam = await Team.findOne({ where: { projectId: projA.id, name: 'Data Team' } });
    const qaTeam = await Team.findOne({ where: { projectId: projA.id, name: 'QA Team' } });
    assert(devTeam && dataTeam && qaTeam, 'All 3 project teams must exist');
    assert.strictEqual(devTeam.teamLeadId, tl1.id);

    // Appoint TL1 onto Data Team as well (one TL can lead two permitted teams)
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${dataTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${tl1.id}`,
    });
    await dataTeam.reload();
    assert.strictEqual(dataTeam.teamLeadId, tl1.id, 'TL1 should now lead Data Team');
    assert(await EmailQueue.findOne({ where: { recipientUserId: tl1.id, templateKey: 'team_lead_appointed' } }), 'Team Lead appointment email must be queued');

    // 2. PM adds dev1 to Development Team and qa1 to QA Team
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${dev1.id}&roleInTeam=Backend+Dev`,
    });
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${qa1.id}&roleInTeam=QA+Engineer`,
    });
    assert(await EmailQueue.findOne({ where: { recipientUserId: dev1.id, templateKey: 'team_membership_changed' } }), 'Team membership email must be queued');

    // 3. PM creates & assigns task; Team Lead CANNOT create/reassign tasks or add members (403)
    const tlCreateTask = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&projectId=${projA.id}&title=Unauthorized+TL+Task`,
    });
    assert.strictEqual(tlCreateTask.status, 403, 'Team Lead must NOT create independent tasks by default');

    const tlAddMember = await request(port, 'POST', `/workspace/projects/${projA.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&userId=${outsider.id}`,
    });
    assert.strictEqual(tlAddMember.status, 403, 'Team Lead must NOT add project members');

    const pmTaskRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&teamId=${devTeam.id}&assigneeUserId=${dev1.id}&title=Build+API&priority=High&dueDate=2026-12-30&instructions=Use+Express&acceptanceCriteria=All+tests+pass`,
    });
    assert.strictEqual(pmTaskRes.status, 302);
    const task = await Task.findOne({ where: { projectId: projA.id, title: 'Build API' } });
    assert(task && task.teamId === devTeam.id && task.teamLeadUserId === tl1.id, 'Task must record team & Team Lead');
    assert(await EmailQueue.findOne({ where: { recipientUserId: dev1.id, templateKey: 'task_assigned' } }), 'Assignee must receive task_assigned email');

    // Team Lead cannot reassign task
    const tlReassign = await request(port, 'POST', `/workspace/work/tasks/${task.id}/reassign`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&toUserId=${qa1.id}&reason=TL+attempt`,
    });
    assert.strictEqual(tlReassign.status, 403, 'Team Lead must NOT reassign tasks by default');

    // PM reassigns task -> cancels old reminders + notifies both old and new assignee
    await task.update({ reminder24hSentAt: new Date() });
    await request(port, 'POST', `/workspace/work/tasks/${task.id}/reassign`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&toUserId=${qa1.id}&reason=Handover+to+QA`,
    });
    await task.reload();
    assert.strictEqual(task.assigneeUserId, qa1.id);
    assert.strictEqual(task.reminder24hSentAt, null, 'Obsolete reminders must be reset on reassignment');
    assert(await EmailQueue.findOne({ where: { recipientUserId: qa1.id, templateKey: 'task_reassigned' } }));

    // 4. Audience-Based Official Documents (SelectedTeam & PrivateDraft)
    const teamDoc = await ProjectOfficialDocument.create({
      projectId: projA.id,
      title: 'Dev Team Architecture',
      fileType: 'PDF',
      fileName: 'dev-arch.pdf',
      storageKey: `test-dev-arch-${suffix}.pdf`,
      mimeType: 'application/pdf',
      fileSize: 128,
      versionNumber: 1,
      visibility: 'ProjectTeam',
      audienceType: 'SelectedTeam',
      teamId: devTeam.id,
      uploadedBy: pm.id,
    });
    const privDoc = await ProjectOfficialDocument.create({
      projectId: projA.id,
      title: 'PM Private Draft',
      fileType: 'PDF',
      fileName: 'priv.pdf',
      storageKey: `test-priv-${suffix}.pdf`,
      mimeType: 'application/pdf',
      fileSize: 128,
      versionNumber: 1,
      visibility: 'AdminAndPM',
      audienceType: 'PrivateDraft',
      uploadedBy: pm.id,
    });
    // Create physical dummy files in OFFICIAL_DOC_DIR so download test checks auth + file
    const { OFFICIAL_DOC_DIR } = require('../middleware/upload');
    fs.mkdirSync(OFFICIAL_DOC_DIR, { recursive: true });
    fs.writeFileSync(path.join(OFFICIAL_DOC_DIR, teamDoc.storageKey), '%PDF-1.4\n%test');
    fs.writeFileSync(path.join(OFFICIAL_DOC_DIR, privDoc.storageKey), '%PDF-1.4\n%test');

    const devTeamDocRes = await request(port, 'GET', `/workspace/projects/official-docs/${teamDoc.id}/download`, { headers: { Cookie: dev1Sess.cookie } });
    assert.strictEqual(devTeamDocRes.status, 200, 'Dev team member must download SelectedTeam doc');
    const qaTeamDocRes = await request(port, 'GET', `/workspace/projects/official-docs/${teamDoc.id}/download`, { headers: { Cookie: qa1Sess.cookie } });
    assert.strictEqual(qaTeamDocRes.status, 403, 'QA member outside SelectedTeam must get 403');
    const devPrivDocRes = await request(port, 'GET', `/workspace/projects/official-docs/${privDoc.id}/download`, { headers: { Cookie: dev1Sess.cookie } });
    assert.strictEqual(devPrivDocRes.status, 403, 'PrivateDraft must return 403 to non-uploader');

    // 5. Project Messaging: Project Chat + Cross-project DM block + Member Removal Revocation
    const msgPage = await request(port, 'GET', `/workspace/work/messages?projectId=${projA.id}`, { headers: { Cookie: dev1Sess.cookie } });
    assert.strictEqual(msgPage.status, 200);
    const projChat = await ProjectConversation.findOne({ where: { projectId: projA.id, conversationType: 'project_chat' } });
    assert(projChat, 'Default Project Team Chat must exist');

    const crossDm = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: outSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${outSess.csrf}&projectId=${projA.id}&peerUserId=${dev1.id}`,
    });
    assert.strictEqual(crossDm.status, 403, 'Cross-project DM must be denied');

    // Member removal revokes document and chat access
    await request(port, 'POST', `/workspace/projects/${projA.id}/members/${dev1.id}/remove`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    const removedDocRes = await request(port, 'GET', `/workspace/projects/official-docs/${teamDoc.id}/download`, { headers: { Cookie: dev1Sess.cookie } });
    assert.strictEqual(removedDocRes.status, 403, 'Removed member must lose document access');
    const removedChatSend = await request(port, 'POST', `/workspace/work/messages/${projChat.id}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: dev1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${dev1Sess.csrf}&body=After+removal`,
    });
    assert.strictEqual(removedChatSend.status, 403, 'Removed member must lose project chat access');

    // 6. RAID & Scope Change Request
    await request(port, 'POST', `/workspace/projects/${projA.id}/raid`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&itemType=Dependency&severity=High&title=API+Gateway+Key`,
    });
    assert(await ProjectRisk.findOne({ where: { projectId: projA.id, itemType: 'Dependency', title: 'API Gateway Key' } }));

    await request(port, 'POST', `/workspace/projects/${projA.id}/scope-change`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&requestType=project_scope_change&title=Add+OAuth2&description=Client+requested+SSO&timelineImpact=%2B3+days`,
    });
    assert(await ApprovalRequest.findOne({ where: { projectId: projA.id, requestType: 'project_scope_change', status: 'Pending' } }));

    // 7. PM-UAT-GAP-001: Super Admin Project Allocation Email, In-App Notification & PM Replacement
    const pm2 = await mkUser(`pm_mgr2_${suffix}`, 'PM Two', ['employee', 'project_manager']);
    const pm2Sess = await loginAs(pm2.username);

    const createProjC = await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&name=${encodeURIComponent(`AllocProj ${suffix}`)}&category=Web+Development&projectScope=Internal&projectManagerId=${pm.id}&priority=High&status=In+Progress&targetDate=2026-12-31&objective=Deliver+portal`,
    });
    assert.strictEqual(createProjC.status, 302);
    projC = await Project.findOne({ where: { name: `AllocProj ${suffix}` } });
    assert(projC, 'Super Admin project creation must succeed');

    // Retry createProjectControl with identical name (idempotency check — no duplicate email/notification)
    await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&name=${encodeURIComponent(`AllocProj ${suffix}`)}&category=Web+Development&projectScope=Internal&projectManagerId=${pm.id}&priority=High&status=In+Progress&targetDate=2026-12-31&objective=Deliver+portal`,
    });

    const allocEmails = await EmailQueue.findAll({ where: { relatedType: 'project', relatedId: projC.id, recipientUserId: pm.id, templateKey: 'project_assigned' } });
    assert.strictEqual(allocEmails.length, 1, 'Exactly one allocation email must be queued even after retry');
    assert.strictEqual(allocEmails[0].idempotencyKey, `prj_alloc_${projC.id}_${pm.id}`);

    const allocNotifs = await Notification.findAll({ where: { userId: pm.id, dedupeKey: `prj_alloc_${projC.id}_${pm.id}` } });
    assert.strictEqual(allocNotifs.length, 1, 'Exactly one allocation in-app notification must exist');
    assert.strictEqual(allocNotifs[0].linkPath, `/projects/${projC.id}`, 'In-app linkPath must point to PM-accessible /projects/:id');
    assert(!allocNotifs[0].linkPath.includes('/admin/projects/'), 'PM notification must never expose /admin/projects/:id');

    // Authorized PM can open /workspace/projects/:id; unauthorized PM2 and unassigned user get 403
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/${projC.id}`, { headers: { Cookie: pmSess.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/${projC.id}`, { headers: { Cookie: pm2Sess.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/${projC.id}`, { headers: { Cookie: outSess.cookie } })).status, 403);

    // PM Notification Center shows the unread allocation notification
    const pmNotifPage = await request(port, 'GET', '/workspace/notifications', { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(pmNotifPage.status, 200);
    assert(pmNotifPage.body.includes(projC.projectCode), 'PM notification center must show allocated project');

    // Updating priority without changing PM must NOT trigger another allocation email/notification
    await request(port, 'POST', `/workspace/admin/projects/${projC.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&projectManagerId=${pm.id}&priority=Critical`,
    });
    assert.strictEqual(await EmailQueue.count({ where: { relatedType: 'project', relatedId: projC.id, templateKey: 'project_assigned' } }), 1);

    // PM replacement notifies outgoing PM (without project link) and incoming PM2 (with /projects/:id link)
    await request(port, 'POST', `/workspace/admin/projects/${projC.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&projectManagerId=${pm2.id}&priority=Critical`,
    });
    const inNotif = await Notification.findOne({ where: { userId: pm2.id, dedupeKey: `prj_pm_replace_in_${projC.id}_${pm.id}_${pm2.id}` } });
    const outNotif = await Notification.findOne({ where: { userId: pm.id, dedupeKey: `prj_pm_replace_out_${projC.id}_${pm.id}_${pm2.id}` } });
    assert(inNotif && inNotif.linkPath === `/projects/${projC.id}`, 'Incoming PM must receive /projects/:id link');
    assert(outNotif && outNotif.linkPath === '/projects', 'Outgoing PM must receive /projects list link, not removed project link');
    assert(await EmailQueue.findOne({ where: { relatedId: projC.id, recipientUserId: pm2.id, templateKey: 'project_assigned' } }));
    assert(await EmailQueue.findOne({ where: { relatedId: projC.id, recipientUserId: pm.id, templateKey: 'project_update' } }));
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/${projC.id}`, { headers: { Cookie: pm2Sess.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/${projC.id}`, { headers: { Cookie: pmSess.cookie } })).status, 403, 'Outgoing PM must lose access after replacement');

    // PM-UAT Governance & Scoping Enforcement
    const pmCreateProjRes = await request(port, 'POST', '/workspace/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&name=Unauthorized+PM+Proj`,
    });
    assert.strictEqual(pmCreateProjRes.status, 403, 'PM must receive 403 on POST /workspace/projects');

    const pmCreateClientRes = await request(port, 'POST', '/workspace/work/clients', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&companyName=Unauthorized+Co&contactName=NoOne`,
    });
    assert.strictEqual(pmCreateClientRes.status, 403, 'PM must receive 403 on POST /workspace/work/clients');

    const pmCreateTeamRes = await request(port, 'POST', '/workspace/work/teams', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&name=Unauthorized+Global+Team`,
    });
    assert.strictEqual(pmCreateTeamRes.status, 403, 'PM must receive 403 on POST /workspace/work/teams');

    const pmAnnounceRes = await request(port, 'POST', '/workspace/notifications/announcements', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&title=Global&body=Test&audience=All`,
    });
    assert.strictEqual(pmAnnounceRes.status, 403, 'PM must receive 403 on company-wide announcements');

    const pmCsvRes = await request(port, 'GET', '/workspace/analytics/export?dataset=interns', {
      headers: { Cookie: pmSess.cookie },
    });
    assert.strictEqual(pmCsvRes.status, 403, 'PM must receive 403 on global HR CSV export');

    const pmSelfRemoveRes = await request(port, 'POST', `/workspace/projects/${projA.id}/members/${pm.id}/remove`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    assert.strictEqual(pmSelfRemoveRes.status, 403, 'PM must receive 403 when attempting self-removal');

    // Unassigned task saves as Backlog (Draft) without sending assignment email
    const draftTaskRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&title=Unassigned+Backlog+Draft+Task`,
    });
    assert.strictEqual(draftTaskRes.status, 302);
    const draftTask = await Task.findOne({ where: { projectId: projA.id, title: 'Unassigned Backlog Draft Task' } });
    assert(draftTask && draftTask.status === 'Backlog' && !draftTask.assigneeUserId, 'Unassigned task must save as Backlog draft');

    // Scoped PM pages render 200 without errors
    for (const pmGetPath of ['/workspace/work/availability', '/workspace/ops/risks', '/workspace/decisions', '/workspace/work/time-logs', '/workspace/work/reports', '/workspace/analytics', '/workspace/profile']) {
      const r = await request(port, 'GET', pmGetPath, { headers: { Cookie: pmSess.cookie } });
      assert.strictEqual(r.status, 200, `Expected 200 for PM on ${pmGetPath}`);
    }

    // PM project-scoped direct notification works for active assigned member (qa1), blocks removed/out-of-scope user (403)
    const directOk = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&recipientUserId=${qa1.id}&title=Project+Sync&message=Check+task+board&priority=Normal`,
    });
    assert.strictEqual(directOk.status, 302, `PM must be able to send direct notification to assigned project member, got ${directOk.status}`);
    const pmDirectNotif = await Notification.findOne({ where: { userId: qa1.id, senderUserId: pm.id, title: 'Project Sync' } });
    assert(pmDirectNotif, 'Project-scoped direct notification must persist in DB');

    const directBlocked = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&recipientUserId=${outsider.id}&title=Out+Of+Scope&message=Should+fail&priority=Normal`,
    });
    assert.strictEqual(directBlocked.status, 403, 'PM must receive 403 when notifying out-of-scope user');

    // Full Attendance Consistency: check-in -> break start -> break end -> check-out -> dashboard & attendance page agree
    const { AttendanceLog, AttendanceBreak } = require('../models');
    const ciRes = await request(port, 'POST', '/workspace/hr/attendance/check-in', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&mode=Office`,
    });
    assert.strictEqual(ciRes.status, 302);
    const bsRes = await request(port, 'POST', '/workspace/hr/attendance/break/start', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&breakNote=Short+tea`,
    });
    assert.strictEqual(bsRes.status, 302);
    const beRes = await request(port, 'POST', '/workspace/hr/attendance/break/end', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    assert.strictEqual(beRes.status, 302);
    const coRes = await request(port, 'POST', '/workspace/hr/attendance/check-out', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    assert.strictEqual(coRes.status, 302);
    const todayStr = new Date().toISOString().slice(0, 10);
    const pmAttRow = await AttendanceLog.findOne({ where: { userId: pm.id, attendanceDate: todayStr, isVoided: false } });
    assert(pmAttRow && pmAttRow.checkInAt && pmAttRow.checkOutAt && pmAttRow.netWorkingHours !== null, 'Check-in/break/check-out must persist full attendance row');
    const [pmDashRes, pmAttPageRes] = await Promise.all([
      request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: pmSess.cookie } }),
      request(port, 'GET', '/workspace/hr/attendance', { headers: { Cookie: pmSess.cookie } }),
    ]);
    assert.strictEqual(pmDashRes.status, 200);
    assert.strictEqual(pmAttPageRes.status, 200);
    assert(pmDashRes.body.includes(pmAttRow.status), 'Dashboard My Day must reflect persisted attendance status');
    assert(pmAttPageRes.body.includes('Monthly Attendance: <strong>100%</strong>'), 'Attendance page monthly percentage must reflect 100% for checked-in working day');
    await AttendanceBreak.destroy({ where: { attendanceId: pmAttRow.id } });
    await pmAttRow.destroy();

    // Forged projectId & cross-project / admin RBAC rejection tests
    const forgedTaskRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projB.id}&title=Forged+Project+Task`,
    });
    assert.strictEqual(forgedTaskRes.status, 403, 'Forged projectId on task creation must return 403');

    const forgedRiskRes = await request(port, 'POST', '/workspace/ops/risks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projB.id}&title=Forged+Project+Risk&itemType=Risk`,
    });
    assert.strictEqual(forgedRiskRes.status, 403, 'Forged projectId on risk creation must return 403');

    const forgedDecRes = await request(port, 'POST', '/workspace/decisions', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&scopeType=project&projectId=${projB.id}&title=Forged+Dec&decisionText=Unauthorized`,
    });
    assert.strictEqual(forgedDecRes.status, 403, 'Forged projectId on decision creation must return 403');

    const forgedSprintRes = await request(port, 'POST', '/workspace/work/sprints', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projB.id}&name=Forged+Sprint&startDate=2026-12-14&endDate=2026-12-28`,
    });
    assert.strictEqual(forgedSprintRes.status, 403, 'Forged projectId on sprint creation must return 403');

    for (const blockedPath of ['/workspace/analytics/export?dataset=employees', '/workspace/analytics/export?dataset=certificates', '/workspace/admin/projects', '/workspace/admin/users']) {
      const br = await request(port, 'GET', blockedPath, { headers: { Cookie: pmSess.cookie } });
      assert.strictEqual(br.status, 403, `PM must receive 403 on ${blockedPath}`);
    }

    // Milestone with description + GET /workspace/work/tasks renders cascading team/member metadata
    const msRes = await request(port, 'POST', `/workspace/projects/${projA.id}/milestones`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&title=Beta+Release&description=All+API+endpoints+tested&dueDate=2026-12-30`,
    });
    assert.strictEqual(msRes.status, 302);
    const tasksPageRes = await request(port, 'GET', '/workspace/work/tasks', { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(tasksPageRes.status, 200);
    assert(tasksPageRes.body.includes('wsTaskTeamSelect') && tasksPageRes.body.includes('wsTaskAssigneeSelect'), 'Tasks page must include cascading Team->Assignee selectors');

    // Strict PM Member & Team Lead Eligibility + Duplicate/Same-Name/Inactive/Forged Enforcement
    const inactiveUser = await mkUser(`pm_inact_${suffix}`, 'Inactive Emp', ['employee']);
    await inactiveUser.update({ status: 'inactive' });
    const sameNameA = await mkUser(`pm_sna_${suffix}`, 'Aditi SameName', ['employee']);
    const sameNameB = await mkUser(`pm_snb_${suffix}`, 'Aditi SameName', ['employee']);

    const pdRes = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(pdRes.status, 200);
    const addMemberFormMatch = pdRes.body.match(/action="[^"]*\/members"[\s\S]*?<select name="userId" required>([\s\S]*?)<\/select>/);
    assert(addMemberFormMatch, 'Add Project Member dropdown must render');
    const addMemberOpts = addMemberFormMatch[1];
    assert(!addMemberOpts.includes(`value="${owner.id}"`), 'Super Admin must be excluded from Add Project Member dropdown');
    assert(!addMemberOpts.includes(`value="${pm.id}"`), 'Assigned PM must be excluded from Add Project Member dropdown');
    assert(!addMemberOpts.includes(`value="${qa1.id}"`), 'Existing active project member must be excluded from Add Project Member dropdown');
    assert(!addMemberOpts.includes(`value="${inactiveUser.id}"`), 'Inactive user must be excluded from Add Project Member dropdown');
    assert(addMemberOpts.includes(`value="${sameNameA.id}"`) && addMemberOpts.includes(`value="${sameNameB.id}"`), 'Same-name users with distinct canonical User IDs must both appear');
    assert.strictEqual((addMemberOpts.match(new RegExp(`value="${sameNameA.id}"`, 'g')) || []).length, 1, 'One canonical User ID must produce exactly one dropdown option');

    // Server-side rejections for forged Super Admin / PM-as-lead / inactive / duplicate member
    const forgedSaMember = await request(port, 'POST', `/workspace/projects/${projA.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${owner.id}&roleInProject=Developer`,
    });
    assert.strictEqual(forgedSaMember.status, 403, 'Forged Super Admin ID in addProjectMember must return 403');

    const forgedInactiveMember = await request(port, 'POST', `/workspace/projects/${projA.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${inactiveUser.id}&roleInProject=Developer`,
    });
    assert.strictEqual(forgedInactiveMember.status, 400, 'Inactive user in addProjectMember must return 400');

    const dupProjMember = await request(port, 'POST', `/workspace/projects/${projA.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${qa1.id}&roleInProject=Developer`,
    });
    assert.strictEqual(dupProjMember.status, 409, 'Duplicate active project membership must return 409');

    const pmSelfLead = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${pm.id}`,
    });
    assert.strictEqual(pmSelfLead.status, 403, 'PM appointing self as Team Lead must return 403');

    const saAsLead = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${owner.id}`,
    });
    assert.strictEqual(saAsLead.status, 403, 'Super Admin as Team Lead must return 403');

    // Multi-team membership within same project remains supported
    const multiTeamRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${qa1.id}&roleInTeam=QA+Liaison`,
    });
    assert.strictEqual(multiTeamRes.status, 302, 'Legitimate multi-team membership in same project must be supported');

    // Pre-Team-Lead Security & Workflow Closure Assertions
    // 1. Team Lead in-app heads-up notification on team task creation (no assignment email to TL)
    const tlHeadsUp = await Notification.findOne({ where: { userId: tl1.id, dedupeKey: `task_tl_heads_up_${task.id}_${tl1.id}` } });
    assert(tlHeadsUp, 'Primary Team Lead must receive operational in-app heads-up notification on team task creation');
    const tlAssignEmail = await EmailQueue.findOne({ where: { relatedType: 'task', relatedId: task.id, recipientUserId: tl1.id, templateKey: 'task_assigned' } });
    assert.strictEqual(tlAssignEmail, null, 'Team Lead must not receive employee task_assigned email');

    // 2. Task status authorization: PM, TL, Employee, Super Admin, cross-project & cross-team 403
    const tl3Sess = await loginAs(tl3.username);
    const qaTaskRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&teamId=${qaTeam.id}&assigneeUserId=${qa1.id}&title=QA+Scoped+Task`,
    });
    assert.strictEqual(qaTaskRes.status, 302);
    const qaTask = await Task.findOne({ where: { projectId: projA.id, title: 'QA Scoped Task' } });
    const projBTask = await Task.create({
      taskCode: `TSK-B-${suffix}`,
      title: 'Other PM Project Task',
      projectId: projB.id,
      assigneeUserId: outsider.id,
      priority: 'Medium',
      status: 'To Do',
      createdBy: owner.id,
    });

    // PM updates assigned project task -> 302; PM updates projB task -> 403
    const pmUpdOwn = await request(port, 'POST', `/workspace/work/tasks/${qaTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(pmUpdOwn.status, 302, 'PM must be able to update task status in assigned project');
    const pmUpdOther = await request(port, 'POST', `/workspace/work/tasks/${projBTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved`,
    });
    assert.strictEqual(pmUpdOther.status, 403, 'PM must receive 403 when updating another PM project task');

    // TL1 (Visibility & Communication Only) cannot modify another member's task status -> 403; TL3 -> 403
    const tl1UpdOther = await request(port, 'POST', `/workspace/work/tasks/${task.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(tl1UpdOther.status, 403, 'Team Lead must receive 403 when trying to update another member task status');
    const tl3UpdOtherTeam = await request(port, 'POST', `/workspace/work/tasks/${task.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl3Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl3Sess.csrf}&status=Approved`,
    });
    assert.strictEqual(tl3UpdOtherTeam.status, 403, 'Team Lead must receive 403 on another team task');

    // Employee updates own permitted task -> 302; Employee updates another user's task -> 403
    const qaOwnUpd = await request(port, 'POST', `/workspace/work/tasks/${qaTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(qaOwnUpd.status, 302, 'Employee must be able to update own permitted task');
    const qaOtherUpd = await request(port, 'POST', `/workspace/work/tasks/${projBTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(qaOtherUpd.status, 403, 'Employee must receive 403 on another user task');

    // Super Admin retains global control -> 302
    const saUpdTask = await request(port, 'POST', `/workspace/work/tasks/${projBTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(saUpdTask.status, 302, 'Super Admin must retain global task status control');

    // 3. editTask in-app notification only when values actually change
    const editRes = await request(port, 'POST', `/workspace/work/tasks/${qaTask.id}/edit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&priority=Critical`,
    });
    assert.strictEqual(editRes.status, 302);
    const editNotifCount1 = await Notification.count({ where: { userId: qa1.id, title: `Task Updated: ${qaTask.taskCode}` } });
    assert.strictEqual(editNotifCount1, 1, 'editTask must create in-app notification on material change');
    await request(port, 'POST', `/workspace/work/tasks/${qaTask.id}/edit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&priority=Critical`,
    });
    const editNotifCount2 = await Notification.count({ where: { userId: qa1.id, title: `Task Updated: ${qaTask.taskCode}` } });
    assert.strictEqual(editNotifCount2, 1, 'Unchanged editTask retry must not send duplicate notification');

    // 4. Deliverable review authorization, AuditLog, and deduplicated submitter notification
    const { ProjectDeliverable } = require('../models');
    const delivA = await ProjectDeliverable.create({
      deliverableCode: `DLV-A-${suffix}`,
      projectId: projA.id,
      taskId: qaTask.id,
      submittedBy: qa1.id,
      deliverableType: 'GitHub Link',
      title: 'QA API PR',
      externalUrl: 'https://github.com/jdsolutions/demo/pull/1',
      status: 'Submitted',
    });
    const delivB = await ProjectDeliverable.create({
      deliverableCode: `DLV-B-${suffix}`,
      projectId: projB.id,
      submittedBy: outsider.id,
      deliverableType: 'GitHub Link',
      title: 'Other Project PR',
      externalUrl: 'https://github.com/jdsolutions/demo/pull/2',
      status: 'Submitted',
    });
    const revOk = await request(port, 'POST', `/workspace/work/deliverables/${delivA.id}/review`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved&reviewNote=Looks+solid`,
    });
    assert.strictEqual(revOk.status, 302, 'Assigned PM must be able to review deliverable');
    const revCross = await request(port, 'POST', `/workspace/work/deliverables/${delivB.id}/review`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved`,
    });
    assert.strictEqual(revCross.status, 403, 'Cross-project deliverable review must return 403');
    const delivAudit = await AuditLog.findOne({ where: { action: 'DELIVERABLE_REVIEWED', targetType: 'project_deliverable', targetId: delivA.id } });
    assert(delivAudit, 'Deliverable review must record AuditLog');
    const delivNotif = await Notification.findOne({ where: { userId: qa1.id, dedupeKey: `deliv_rev_${delivA.id}_Approved_Submitted` } });
    assert(delivNotif, 'Deliverable review must notify submitter in-app');
    await ProjectDeliverable.destroy({ where: { id: [delivA.id, delivB.id] } });

    // 5. Risk creation AuditLog
    const riskOkRes = await request(port, 'POST', '/workspace/ops/risks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&itemType=Risk&title=API+Latency+Risk&severity=High`,
    });
    assert.strictEqual(riskOkRes.status, 302);
    const createdRisk = await ProjectRisk.findOne({ where: { projectId: projA.id, title: 'API Latency Risk' } });
    assert(createdRisk);
    const riskAudit = await AuditLog.findOne({ where: { action: 'PROJECT_RISK_CREATED', targetType: 'project_risk', targetId: createdRisk.id } });
    assert(riskAudit, 'Risk creation must record PROJECT_RISK_CREATED AuditLog');

    // 6. Event-Level Super Admin updateProjectControl PM In-App Notification (repeated changes vs unchanged retry)
    const { Op } = require('sequelize');
    const emailBeforeSaUpd = await EmailQueue.count({ where: { relatedType: 'project', relatedId: projA.id } });
    const notifCountBeforeSa = await Notification.count({ where: { userId: pm.id, dedupeKey: { [Op.like]: 'prj_sa_upd_evt_%' } } });

    // 1st deadline change -> +1 notification
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&targetDate=2027-01-15`,
    });
    assert.strictEqual(await Notification.count({ where: { userId: pm.id, dedupeKey: { [Op.like]: 'prj_sa_upd_evt_%' } } }), notifCountBeforeSa + 1, 'Deadline change #1 must create 1 notification');
    const qaMemberSaNotifs = await Notification.count({ where: { userId: qa1.id, dedupeKey: { [Op.like]: 'prj_sa_upd_evt_%' } } });
    assert.strictEqual(qaMemberSaNotifs, 0, 'Unrelated project members must not receive SA project update notification');
    assert.strictEqual(await EmailQueue.count({ where: { relatedType: 'project', relatedId: projA.id } }), emailBeforeSaUpd, 'Approved SA update notification must be in-app only (no email)');

    // Retry identical deadline -> +0 notifications
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&targetDate=2027-01-15`,
    });
    assert.strictEqual(await Notification.count({ where: { userId: pm.id, dedupeKey: { [Op.like]: 'prj_sa_upd_evt_%' } } }), notifCountBeforeSa + 1, 'Unchanged retry must not duplicate notification');

    // 2nd legitimate deadline change (back & forth) -> +1 new notification
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&targetDate=2027-02-01`,
    });
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&targetDate=2027-01-15`,
    });
    assert.strictEqual(await Notification.count({ where: { userId: pm.id, dedupeKey: { [Op.like]: 'prj_sa_upd_evt_%' } } }), notifCountBeforeSa + 3, 'Separate legitimate deadline changes must each create a notification');

    // Hold (pause), Resume, and multi-field update (status + targetDate in 1 request = 1 consolidated notification)
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=pause`,
    });
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=resume`,
    });
    await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&actionType=update&status=Under+Review&targetDate=2027-03-10`,
    });
    assert.strictEqual(await Notification.count({ where: { userId: pm.id, dedupeKey: { [Op.like]: 'prj_sa_upd_evt_%' } } }), notifCountBeforeSa + 6, 'Multi-field change must create 1 consolidated notification');

    // 7. Team Lead Individual Execution, Self-Approval Prevention & Cross-Team Task URL Isolation
    const tlDirectTaskRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&teamId=${devTeam.id}&assigneeUserId=${tl1.id}&title=TL+Direct+Execution+Task&priority=High`,
    });
    assert.strictEqual(tlDirectTaskRes.status, 302, 'PM must be able to assign execution task directly to Team Lead');
    const tlOwnTask = await Task.findOne({ where: { projectId: projA.id, title: 'TL Direct Execution Task' } });
    assert(tlOwnTask && Number(tlOwnTask.assigneeUserId) === Number(tl1.id) && Number(tlOwnTask.teamLeadUserId) === Number(tl1.id));
    assert(await Notification.findOne({ where: { userId: tl1.id, dedupeKey: `task_assigned_${tlOwnTask.id}_${tl1.id}` } }), 'Team Lead must receive task_assigned in-app notification');
    assert.strictEqual(await Notification.findOne({ where: { userId: tl1.id, dedupeKey: `task_tl_heads_up_${tlOwnTask.id}_${tl1.id}` } }), null, 'Team Lead must not get duplicate heads-up notification for own task');

    // TL can update own task to In Progress (302), CANNOT self-approve own task (403)
    const tlOwnProgress = await request(port, 'POST', `/workspace/work/tasks/${tlOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(tlOwnProgress.status, 302, 'Team Lead must be able to progress own assigned task');
    const tlSelfApprove = await request(port, 'POST', `/workspace/work/tasks/${tlOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&status=Approved`,
    });
    assert.strictEqual(tlSelfApprove.status, 403, 'Team Lead must NOT self-approve their own assigned task');

    // TL cannot approve own submitted deliverable (403)
    const tlSelfDeliv = await ProjectDeliverable.create({
      deliverableCode: `DLV-TL-${suffix}`,
      projectId: projA.id,
      taskId: tlOwnTask.id,
      submittedBy: tl1.id,
      deliverableType: 'GitHub Link',
      title: 'TL Own PR',
      externalUrl: 'https://github.com/jdsolutions/demo/pull/99',
      status: 'Submitted',
    });
    const tlDelivSelfRev = await request(port, 'POST', `/workspace/work/deliverables/${tlSelfDeliv.id}/review`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&status=Approved`,
    });
    assert.strictEqual(tlDelivSelfRev.status, 403, 'Team Lead must NOT approve their own deliverable');
    await tlSelfDeliv.destroy();

    // TL3 (qaTeam) cannot view devTeam task via direct URL (403)
    const tl3ViewOther = await request(port, 'GET', `/workspace/work/tasks/${tlOwnTask.id}`, { headers: { Cookie: tl3Sess.cookie } });
    assert.strictEqual(tl3ViewOther.status, 403, 'Team Lead must receive 403 when accessing another team task URL');

    // PM Dashboard distinguishes Lead Own vs Team Tasks
    const pmDashLeadCheck = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(pmDashLeadCheck.status, 200);
    assert(pmDashLeadCheck.body.includes('Lead Own (Done/Total)'), 'PM Dashboard must distinguish Lead Own tasks from Team Tasks');

    // 8. Dynamic Team Lead Appointment, Replacement, Removal & Immediate Session Refresh
    const dynEmp = qa1;
    const dynIntern = dev1;
    const internRole = await Role.findOne({ where: { slug: 'intern' } });
    if (internRole) await dynIntern.setRoles([internRole]);
    await Employee.destroy({ where: { userId: dynIntern.id } });
    const dynInternProfile = await Intern.create({
      userId: dynIntern.id,
      internCode: `PM-INT-${dynIntern.id}`,
      domain: 'Web Development',
      phone: '9999999999',
      joiningDate: '2026-12-01',
      approvalStatus: 'approved',
      completionStatus: 'active',
    });
    const dynEmpHashBefore = dynEmp.passwordHash;
    const dynEmpSess = qa1Sess;
    const dynInternSess = dev1Sess;
    // Refresh dashBody before appointments
    dynEmpSess.dashBody = (await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: dynEmpSess.cookie } })).body;
    dynInternSess.dashBody = (await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: dynInternSess.cookie } })).body;

    // Without appointment -> no My Team in dashboard, 403 on /work/my-team
    assert(!dynEmpSess.dashBody.includes('/work/my-team'), 'Employee without appointment must not see My Team');
    assert(!dynInternSess.dashBody.includes('/work/my-team'), 'Intern without appointment must not see My Team');
    assert.strictEqual((await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: dynEmpSess.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: dynInternSess.cookie } })).status, 403);

    // Appoint Employee (dynEmp) to qaTeam (302), while Intern (dynIntern) must be REJECTED (403)
    const appEmpRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${dynEmp.id}`,
    });
    assert.strictEqual(appEmpRes.status, 302);
    const appIntRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${dynIntern.id}`,
    });
    assert.strictEqual(appIntRes.status, 403, 'Intern submitted via direct POST to appointTeamLead must be rejected with 403');
    const createIntTeamRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&name=Invalid+Intern+Lead+Team&teamLeadId=${dynIntern.id}`,
    });
    assert.strictEqual(createIntTeamRes.status, 403, 'Intern submitted via createProjectTeam must be rejected with 403');
    const dynEmpRow = await User.unscoped().findByPk(dynEmp.id, { attributes: ['id', 'passwordHash'] });
    assert.strictEqual(dynEmpRow.passwordHash, dynEmpHashBefore, 'Password hash must remain unchanged on appointment');

    // Existing active sessions immediately see My Team (200) scoped only to appointed teams
    const empDashAfterApp = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: dynEmpSess.cookie } });
    assert(empDashAfterApp.body.includes('/work/my-team'), 'Existing Employee session must immediately see My Team after appointment');
    const empMyTeamRes = await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: dynEmpSess.cookie } });
    assert.strictEqual(empMyTeamRes.status, 200);
    assert(empMyTeamRes.body.includes('QA Team') && !empMyTeamRes.body.includes('Development Team'), 'Employee TL must see only appointed qaTeam');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/my-team?teamId=${devTeam.id}`, { headers: { Cookie: dynEmpSess.cookie } })).status, 403, 'Accessing unappointed teamId must return 403');
    assert.strictEqual((await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: dynInternSess.cookie } })).status, 403, 'Intern must remain blocked from /work/my-team');

    // 8B. Employee-Only Primary Team Lead Eligibility & Project Member Preservation
    const uniq8B = `${suffix}_${Math.floor(Math.random() * 10000)}`;
    const mentorOnly = await mkUser(`pm_mnt_${uniq8B}`, 'Mentor Only Test', ['mentor']);
    const inactiveEmp = await mkUser(`pm_inact_${uniq8B}`, 'Inactive Emp Test', ['employee']);
    await Employee.update({ employmentStatus: 'terminated' }, { where: { userId: inactiveEmp.id } });
    const convInternUser = await mkUser(`pm_conv_${uniq8B}`, 'Converted Intern Emp', ['intern', 'employee']);
    await Intern.create({
      userId: convInternUser.id,
      internCode: `PM-CINT-${convInternUser.id}`,
      domain: 'Web Development',
      phone: '9999999998',
      joiningDate: '2026-10-01',
      endDate: '2026-11-30',
      approvalStatus: 'approved',
      completionStatus: 'converted',
    });
    await Employee.update({ convertedFromInternId: dynInternProfile.id }, { where: { userId: convInternUser.id } });

    const projDetailRes = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(projDetailRes.status, 200);
    const tlSelectMatch = projDetailRes.body.match(/<select name="teamLeadId"[^>]*>([\s\S]*?)<\/select>/);
    assert(tlSelectMatch, 'Primary Team Lead dropdown must exist on PM project detail');
    const tlOptionsHtml = tlSelectMatch[1];
    assert(tlOptionsHtml.includes(`value="${dynEmp.id}"`), 'Active Employee must appear in Primary Team Lead dropdown');
    assert(tlOptionsHtml.includes(`value="${convInternUser.id}"`), 'Converted Intern with active Employee profile must appear in Primary Team Lead dropdown');
    assert(!tlOptionsHtml.includes(`value="${dynIntern.id}"`), 'Active Intern must NOT appear in Primary Team Lead dropdown');
    assert(!tlOptionsHtml.includes(`value="${mentorOnly.id}"`), 'Mentor-only account must NOT appear in Primary Team Lead dropdown');
    assert(!tlOptionsHtml.includes(`value="${inactiveEmp.id}"`), 'Inactive/terminated Employee must NOT appear in Primary Team Lead dropdown');

    const memSelectMatch = projDetailRes.body.match(/<select name="userId" required>([\s\S]*?)<\/select>/);
    assert(memSelectMatch, 'Add Project Member dropdown must exist');
    assert(memSelectMatch[1].includes(`value="${dynIntern.id}"`), 'Active Intern must remain eligible in Add Project Member dropdown');
    const addIntProjRes = await request(port, 'POST', `/workspace/projects/${projA.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&userId=${dynIntern.id}&roleInProject=Contributor`,
    });
    assert.strictEqual(addIntProjRes.status, 302, 'Active Intern must remain addable as Project Member');

    const mentorLeadRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${mentorOnly.id}`,
    });
    assert.strictEqual(mentorLeadRes.status, 403, 'Mentor-only account must be rejected as Primary Team Lead');
    const inactiveLeadRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${inactiveEmp.id}`,
    });
    assert.strictEqual(inactiveLeadRes.status, 403, 'Inactive/terminated Employee must be rejected as Primary Team Lead');
    const convLeadRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${convInternUser.id}`,
    });
    assert.strictEqual(convLeadRes.status, 302, 'Converted Intern with active Employee profile must be appointable as Primary Team Lead');
    // Restore dynEmp as qaTeam lead for the multi-appointment/removal assertions below
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${dynEmp.id}`,
    });

    // Multiple appointments: appoint dynEmp to dataTeam as well -> remove qaTeam -> dataTeam stays active
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${dataTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${dynEmp.id}`,
    });
    assert.strictEqual((await request(port, 'GET', `/workspace/work/my-team?teamId=${dataTeam.id}`, { headers: { Cookie: dynEmpSess.cookie } })).status, 200);

    const remQaRes = await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${qaTeam.id}/team-lead/remove`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    assert.strictEqual(remQaRes.status, 302);
    assert.strictEqual((await request(port, 'GET', `/workspace/work/my-team?teamId=${qaTeam.id}`, { headers: { Cookie: dynEmpSess.cookie } })).status, 403, 'Removed team appointment must immediately return 403');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/my-team?teamId=${dataTeam.id}`, { headers: { Cookie: dynEmpSess.cookie } })).status, 200, 'Other active appointment (dataTeam) must remain intact');

    // Remove last appointment (dataTeam) -> My Team disappears & /work/my-team returns 403, while User & TeamMember stay intact!
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${dataTeam.id}/team-lead/remove`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    const empDashAfterRem = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: dynEmpSess.cookie } });
    assert(!empDashAfterRem.body.includes('/work/my-team'), 'My Team must vanish immediately after last appointment removed');
    assert.strictEqual((await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: dynEmpSess.cookie } })).status, 403, 'Direct /work/my-team access after last removal must return 403');
    await dynEmp.reload();
    assert.strictEqual(dynEmp.status, 'active', 'Team Lead removal must NOT deactivate Employee account');
    assert(await TeamMember.findOne({ where: { teamId: dataTeam.id, userId: dynEmp.id } }), 'Team Lead removal must NOT delete TeamMember record');
    assert(await AuditLog.findOne({ where: { action: 'TEAM_LEAD_REMOVED', targetType: 'team', targetId: dataTeam.id } }), 'Team Lead removal must record TEAM_LEAD_REMOVED AuditLog');
    assert(await Notification.findOne({ where: { userId: dynEmp.id, title: `Team Lead Appointment Ended: ${dataTeam.name}` } }), 'Removed Team Lead must receive end-of-appointment notification');

    // PM cannot manage Team Lead appointments outside assigned project
    const otherProjTeam = await Team.create({ teamCode: `TM-B-${suffix}`, name: 'Beta Team', projectId: projB.id, projectManagerId: owner.id, status: 'active' });
    const crossRemRes = await request(port, 'POST', `/workspace/projects/${projB.id}/teams/${otherProjTeam.id}/team-lead/remove`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    assert.strictEqual(crossRemRes.status, 403, 'PM must receive 403 managing appointments outside assigned projects');
    await otherProjTeam.destroy();

    // 9. Legacy global team_lead role does NOT render 7th standalone dashboard or grant unscoped access
    // Remove tl1's remaining appointment on devTeam so tl1 has no active Team.teamLeadId
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/team-lead/remove`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}`,
    });
    const tlDashRes = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: tl1Sess.cookie } });
    assert.strictEqual(tlDashRes.status, 200);
    assert(!tlDashRes.body.includes('Sprint &amp; Team Execution'), 'Legacy 7th Team Lead dashboard must NOT render');
    assert(!tlDashRes.body.includes('/work/my-team'), 'Legacy global team_lead role without active appointment must not show My Team');
    assert.strictEqual((await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: tl1Sess.cookie } })).status, 403, 'Legacy global team_lead role without active appointment must return 403');
    // Intern cannot be appointed Primary Team Lead and must not see My Team on dashboard
    const intDashRes = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: dynInternSess.cookie } });
    assert.strictEqual(intDashRes.status, 200);
    assert(!intDashRes.body.includes('/work/my-team'), 'Intern must NOT see My Team on dashboard');

    // 10. Automatic Project Status, Progress & Super Admin Live Visibility
    const { ProjectMilestone } = require('../models');
    autoProj = await Project.create({
      projectCode: `PM-AUTO-${suffix}`,
      name: `Auto Tracking ${suffix}`,
      category: 'Web Development',
      projectScope: 'Internal',
      status: 'Planning',
      priority: 'High',
      projectManagerId: pm.id,
      createdBy: owner.id,
    });
    await ProjectMember.create({ projectId: autoProj.id, userId: pm.id, roleInProject: 'Project Manager' });
    await ProjectMember.create({ projectId: autoProj.id, userId: qa1.id, roleInProject: 'QA Engineer' });

    // Unassigned Backlog draft keeps Planning (0%)
    const draftRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${autoProj.id}&title=Auto+Draft`,
    });
    assert.strictEqual(draftRes.status, 302);
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'Planning');
    assert.strictEqual(Number(autoProj.progressPercent), 0);

    // First assigned task transitions Planning -> In Progress (0%), logs 1 AuditLog
    await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${autoProj.id}&assigneeUserId=${qa1.id}&title=Auto+Task+1`,
    });
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'In Progress');
    assert.strictEqual(Number(autoProj.progressPercent), 0);
    assert.strictEqual(await AuditLog.count({ where: { action: 'PROJECT_AUTO_STATUS_UPDATED', targetType: 'project', targetId: String(autoProj.id) } }), 1);

    // Second assigned task does NOT duplicate PROJECT_AUTO_STATUS_UPDATED audit log
    await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${autoProj.id}&assigneeUserId=${qa1.id}&title=Auto+Task+2`,
    });
    assert.strictEqual(await AuditLog.count({ where: { action: 'PROJECT_AUTO_STATUS_UPDATED', targetType: 'project', targetId: String(autoProj.id) } }), 1);

    const t1 = await Task.findOne({ where: { projectId: autoProj.id, title: 'Auto Task 1' } });
    const t2 = await Task.findOne({ where: { projectId: autoProj.id, title: 'Auto Task 2' } });

    // Under Review is NOT completed (0%) — submit real evidence so Approval Evidence Guard allows approval
    await request(port, 'POST', `/workspace/work/tasks/${t1.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: new URLSearchParams({
        _csrf: qa1Sess.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/workspace',
        prUrl: 'https://github.com/jdsolutions/workspace/pull/99',
        submissionNotes: 'Auto progress test submission',
      }).toString(),
    });
    await autoProj.reload();
    assert.strictEqual(Number(autoProj.progressPercent), 0);

    // Approved updates progress to 50%; Revision Required / Blocked keep 50%
    await request(port, 'POST', `/workspace/work/tasks/${t1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved`,
    });
    await request(port, 'POST', `/workspace/work/tasks/${t2.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Blocked`,
    });
    await autoProj.reload();
    assert.strictEqual(Number(autoProj.progressPercent), 50);

    // Super Admin & PM views display the same calculated progress (50%) and status (In Progress)
    const [pmAutoView, saAutoView] = await Promise.all([
      request(port, 'GET', `/workspace/projects/${autoProj.id}`, { headers: { Cookie: pmSess.cookie } }),
      request(port, 'GET', `/workspace/admin/projects/${autoProj.id}`, { headers: { Cookie: saSess.cookie } }),
    ]);
    assert.strictEqual(pmAutoView.status, 200);
    assert.strictEqual(saAutoView.status, 200);
    assert(pmAutoView.body.includes('50% (1/2 eligible tasks)'), 'PM Project Detail must show 50% (1/2 eligible tasks)');
    assert(saAutoView.body.includes('50%'), 'Super Admin Project Control must show 50%');

    // Manual progressPercent tamper rejected (400)
    const manualTamper = await request(port, 'POST', `/workspace/projects/${autoProj.id}/progress`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Completed&progressPercent=99`,
    });
    assert.strictEqual(manualTamper.status, 400);
    await autoProj.reload();
    assert.strictEqual(Number(autoProj.progressPercent), 50);

    // Pending milestone prevents Completed even when t2 is Cancelled (t1=1/1)
    const msAuto = await ProjectMilestone.create({ projectId: autoProj.id, title: 'Final Signoff', status: 'Pending' });
    await request(port, 'POST', `/workspace/work/tasks/${t2.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Cancelled`,
    });
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'In Progress', 'Pending milestone must keep project In Progress');
    await request(port, 'POST', `/workspace/projects/${autoProj.id}/milestones/${msAuto.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Completed`,
    });
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'Completed', 'Completing remaining milestone must auto-complete project');
    assert.strictEqual(Number(autoProj.progressPercent), 100);

    // Explicit Hold is not overridden by new task; Resume recalculates to In Progress (50%)
    await request(port, 'POST', `/workspace/projects/${autoProj.id}/progress`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&actionType=hold`,
    });
    await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${autoProj.id}&assigneeUserId=${qa1.id}&title=Auto+Task+3`,
    });
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'On Hold', 'Hold must not be overridden by task activity');
    assert.strictEqual(Number(autoProj.progressPercent), 50);

    await request(port, 'POST', `/workspace/projects/${autoProj.id}/progress`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&actionType=resume`,
    });
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'In Progress', 'Resume must restore calculated In Progress state');

    // Closed project cannot be reactivated by task completion
    await request(port, 'POST', `/workspace/projects/${autoProj.id}/progress`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&actionType=close`,
    });
    const t3 = await Task.findOne({ where: { projectId: autoProj.id, title: 'Auto Task 3' } });
    await request(port, 'POST', `/workspace/work/tasks/${t3.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Completed`,
    });
    await autoProj.reload();
    assert.strictEqual(autoProj.status, 'Closed', 'Closed project must never reactivate via task completion');

    // 11. Super Admin -> PM Task Assignment, Submission, Approvals Center & Absolute Self-Approval Prevention
    const saAssignPmRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&projectId=${projA.id}&assigneeUserId=${pm.id}&title=PM+Executive+Architecture+Spec&priority=High&dueDate=2027-01-20`,
    });
    assert.strictEqual(saAssignPmRes.status, 302, 'Super Admin must be able to assign task directly to assigned PM');
    const pmOwnTask = await Task.findOne({ where: { projectId: projA.id, title: 'PM Executive Architecture Spec' } });
    assert(pmOwnTask && Number(pmOwnTask.assigneeUserId) === Number(pm.id) && Number(pmOwnTask.reviewerUserId) === Number(owner.id), 'PM task must assign PM as assignee and SA as independent reviewer');
    assert(await Notification.findOne({ where: { userId: pm.id, dedupeKey: `task_assigned_${pmOwnTask.id}_${pm.id}` } }), 'PM must receive task_assigned notification');

    // PM sees task in My Work & task detail hides Reviewer Decision & Status
    const pmTasksView = await request(port, 'GET', '/workspace/work/tasks', { headers: { Cookie: pmSess.cookie } });
    assert(pmTasksView.body.includes(pmOwnTask.taskCode), 'PM must see SA-assigned task in My Work');
    const pmTaskDet = await request(port, 'GET', `/workspace/work/tasks/${pmOwnTask.id}`, { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(pmTaskDet.status, 200);
    assert(!pmTaskDet.body.includes('Reviewer Decision &amp; Status'), 'PM must NOT see Reviewer Decision & Status form on own assigned task');
    assert(pmTaskDet.body.includes('Workflow Actions') && pmTaskDet.body.includes('Start Task'), 'PM must see context-aware Workflow Actions on own assigned To Do task');
    assert(!pmTaskDet.body.includes('Update Status</button>'), 'Generic manual Update Status dropdown must not be rendered for assignees');

    // PM can progress own task (In Progress), CANNOT edit/reassign/change reviewer/self-approve
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=In+Progress`,
    })).status, 302);
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/edit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&priority=Low&reviewerUserId=${pm.id}`,
    })).status, 403, 'PM must receive 403 editing or manipulating reviewer on own task');
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/reassign`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&toUserId=${qa1.id}`,
    })).status, 403, 'PM must receive 403 reassigning own SA-assigned task');
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved`,
    })).status, 403, 'PM must NEVER self-approve own task (403)');

    // PM cannot approve own deliverable
    const pmSelfDeliv = await ProjectDeliverable.create({
      deliverableCode: `DLV-PM-${suffix}`,
      projectId: projA.id,
      taskId: pmOwnTask.id,
      submittedBy: pm.id,
      deliverableType: 'PDF',
      title: 'PM Self Deliverable',
      externalUrl: 'https://github.com/jdsolutions/demo/pull/55',
      status: 'Submitted',
    });
    assert.strictEqual((await request(port, 'POST', `/workspace/work/deliverables/${pmSelfDeliv.id}/review`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved`,
    })).status, 403, 'PM must NEVER approve own deliverable (403)');
    await pmSelfDeliv.destroy();

    // PM submits work -> Under Review -> SA Approval Center + deduplicated SA notification
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&githubRepoUrl=https://github.com/jdsolutions/arch&prUrl=https://github.com/jdsolutions/arch/pull/1`,
    })).status, 302);
    // Retry submit does not duplicate unread SA notification
    await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&githubRepoUrl=https://github.com/jdsolutions/arch&prUrl=https://github.com/jdsolutions/arch/pull/1`,
    });
    assert.strictEqual(await Notification.count({ where: { userId: owner.id, title: `Review Requested: ${pmOwnTask.taskCode}`, isRead: false } }), 1);

    const saApprovals = await request(port, 'GET', '/workspace/admin/approvals', { headers: { Cookie: saSess.cookie } });
    assert.strictEqual(saApprovals.status, 200);
    assert(saApprovals.body.includes(pmOwnTask.taskCode), 'Submitted PM task must appear in Super Admin Approval Center');

    // SA requests Revision Required -> PM resubmits -> SA approves (302)
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&status=Revision+Required&reviewFeedback=Add+sequence+diagram`,
    })).status, 302);
    await pmOwnTask.reload();
    assert.strictEqual(pmOwnTask.status, 'Revision Required');

    await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&githubRepoUrl=https://github.com/jdsolutions/arch&prUrl=https://github.com/jdsolutions/arch/pull/2`,
    });
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${pmOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${saSess.csrf}&status=Approved&reviewFeedback=Approved+by+Owner`,
    })).status, 302);
    await pmOwnTask.reload();
    assert.strictEqual(pmOwnTask.status, 'Approved');

    // Normal PM final approval of team member submission still works
    await request(port, 'POST', `/workspace/work/tasks/${qaTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&githubRepoUrl=https://github.com/jdsolutions/qa-done&prUrl=https://github.com/jdsolutions/qa-done/pull/1`,
    });
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${qaTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Approved`,
    })).status, 302, 'PM must retain final approval authority for Employee/Intern/TL submissions');

    // 12. Project Brief, Team Lead Review Center, Private Task Guard & AuroraWork Task UI
    const briefRes = await request(port, 'POST', `/workspace/projects/${projA.id}/brief`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&description=Core+Enterprise+Delivery&objective=Deliver+v2&scopeExclusions=No+legacy+import&functionalRequirements=Role+based+tasks&nonFunctionalRequirements=99.9+uptime&expectedDeliverables=API+and+UI&acceptanceCriteria=All+8+suites+pass`,
    });
    assert.strictEqual(briefRes.status, 302);
    const pmProjDetailAfterBrief = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: pmSess.cookie } });
    assert(pmProjDetailAfterBrief.body.includes('Core Enterprise Delivery') && pmProjDetailAfterBrief.body.includes('No legacy import') && pmProjDetailAfterBrief.body.includes('All 8 suites pass'), 'Project Overview must display Brief, Scope Exclusions & Acceptance Criteria');

    // Intern member sees Project Brief, does NOT see Open button on private tasks in project detail
    const intProjDetail = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: dynInternSess.cookie } });
    assert.strictEqual(intProjDetail.status, 200);
    assert(intProjDetail.body.includes('Core Enterprise Delivery'), 'Intern member must see Project Brief');
    assert(intProjDetail.body.includes('Private Task'), 'Unauthorized tasks in Project Tasks tab must show Private Task instead of misleading Open button');

    // Appoint tl1 on devTeam, verify Team Lead Review Center sections & Reviewer dropdown exclusion
    await request(port, 'POST', `/workspace/projects/${projA.id}/teams/${devTeam.id}/team-lead`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&teamLeadId=${tl1.id}`,
    });
    const tlReviewCenter = await request(port, 'GET', '/workspace/work/my-team', { headers: { Cookie: tl1Sess.cookie } });
    assert.strictEqual(tlReviewCenter.status, 200);
    assert(tlReviewCenter.body.includes('Team Member Tasks (Read-Only Visibility)') && tlReviewCenter.body.includes('Current Sprints (Read-Only)') && tlReviewCenter.body.includes('Daily Scrum'), 'Team Lead My Team page must render read-only visibility, sprints & Daily Scrum link');
    assert(!tlReviewCenter.body.includes('Under Review Queue') && !tlReviewCenter.body.includes('Request Revision'), 'Team Lead My Team page must NOT expose formal Review/Revision controls');

    const tasksBoardRes = await request(port, 'GET', '/workspace/work/tasks?view=board', { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(tasksBoardRes.status, 200);
    assert(tasksBoardRes.body.includes('Task Delivery Summary') && tasksBoardRes.body.includes('Done (Approved / Completed)'), 'Tasks Board must render AuroraWork-inspired summary and grouped Done view');
    const revSelectMatch = tasksBoardRes.body.match(/<select name="reviewerUserId">([\s\S]*?)<\/select>/);
    assert(revSelectMatch && !revSelectMatch[1].includes(dynIntern.fullName) && !revSelectMatch[1].includes('m2_'), 'Reviewer dropdown must exclude Interns and m2 test accounts');

    const tasksListRes = await request(port, 'GET', '/workspace/work/tasks?view=list', { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(tasksListRes.status, 200);
    assert(tasksListRes.body.includes('<th>Updated At</th>'), 'Tasks List View must include Updated At column');

    // 13. Context-Aware Task Workflow Transitions & Forbidden Arbitrary Assignee Transitions
    await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&teamId=${qaTeam.id}&assigneeUserId=${qa1.id}&title=Workflow+Transition+Task&priority=Medium&dueDate=2027-01-25`,
    });
    const wfTask = await Task.findOne({ where: { projectId: projA.id, title: 'Workflow Transition Task' } });
    assert(wfTask && wfTask.status === 'To Do', 'Fresh workflow task must start in To Do');
    const wfStartRes = await request(port, 'POST', `/workspace/work/tasks/${wfTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(wfStartRes.status, 302, 'Start Task must transition To Do -> In Progress');
    const wfBadDone = await request(port, 'POST', `/workspace/work/tasks/${wfTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=Completed`,
    });
    assert.strictEqual(wfBadDone.status, 403, 'Assignee must receive 403 when attempting Completed');
    const wfBlockRes = await request(port, 'POST', `/workspace/work/tasks/${wfTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=Blocked&blockedReason=Waiting+for+API+key`,
    });
    assert.strictEqual(wfBlockRes.status, 302, 'Report Blocker with reason must transition In Progress -> Blocked');
    const wfResumeRes = await request(port, 'POST', `/workspace/work/tasks/${wfTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=In+Progress`,
    });
    assert.strictEqual(wfResumeRes.status, 302, 'Resume Task must transition Blocked -> In Progress');
    await request(port, 'POST', `/workspace/work/tasks/${wfTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&submissionUrl=https://example.test/wf-v2`,
    });
    const wfBadBack = await request(port, 'POST', `/workspace/work/tasks/${wfTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=To+Do`,
    });
    assert.strictEqual(wfBadBack.status, 403, 'Assignee cannot transition Under Review -> To Do');

    // 14. Prevent Empty & Notes-Only Task Submissions
    await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&teamId=${qaTeam.id}&assigneeUserId=${qa1.id}&title=Evidence+Required+Task&priority=High&dueDate=2027-01-30`,
    });
    const evTask = await Task.findOne({ where: { projectId: projA.id, title: 'Evidence Required Task' } });
    await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=In+Progress`,
    });
    const notifBeforeEmpty = await Notification.count({ where: { userId: pm.id } });
    const emailBeforeEmpty = await EmailQueue.count({ where: { recipientUserId: pm.id } });

    const emptySubRes = await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}`,
    });
    assert.strictEqual(emptySubRes.status, 400, 'Empty task submission must be rejected with 400');

    const notesOnlySubRes = await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&submissionNotes=Completed+all+work+locally`,
    });
    assert.strictEqual(notesOnlySubRes.status, 400, 'Notes-only submission must be rejected with 400');

    const badUrlSubRes = await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&prUrl=not-a-valid-url`,
    });
    assert.strictEqual(badUrlSubRes.status, 400, 'Invalid/incomplete URL submission must be rejected with 400');

    await evTask.reload();
    assert.strictEqual(evTask.status, 'In Progress', 'Task status must remain In Progress after rejected submissions');
    assert.strictEqual(await ProjectDeliverable.count({ where: { taskId: evTask.id } }), 0, 'No empty ProjectDeliverable may be created');
    assert.strictEqual(await Notification.count({ where: { userId: pm.id } }), notifBeforeEmpty, 'No Notification may be sent on rejected empty submission');
    assert.strictEqual(await EmailQueue.count({ where: { recipientUserId: pm.id } }), emailBeforeEmpty, 'No Email may be queued on rejected empty submission');

    const validPrSubRes = await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&prUrl=https://github.com/jdsolutions/workspace/pull/42&submissionNotes=PR+ready+for+review`,
    });
    assert.strictEqual(validPrSubRes.status, 302, 'Valid GitHub PR submission must succeed');
    await evTask.reload();
    assert.strictEqual(evTask.status, 'Under Review');
    assert.strictEqual(await ProjectDeliverable.count({ where: { taskId: evTask.id } }), 1);

    // PM requests revision -> valid resubmission preserves Task ID and creates version 2
    await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&status=Revision+Required&reviewFeedback=Add+unit+tests`,
    });
    const validResubRes = await request(port, 'POST', `/workspace/work/tasks/${evTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&prUrl=https://github.com/jdsolutions/workspace/pull/43&submissionNotes=Added+tests`,
    });
    assert.strictEqual(validResubRes.status, 302);
    await evTask.reload();
    assert.strictEqual(evTask.status, 'Under Review');
    assert.strictEqual(await ProjectDeliverable.count({ where: { taskId: evTask.id } }), 2, 'Resubmission must preserve Task ID and create version 2');
    await ProjectDeliverable.destroy({ where: { taskId: evTask.id } });

    // 15. Assignee vs Reviewer Separation, PM Review Workspace & Project-Wide Consistency
    const pmRevTaskRes = await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&projectId=${projA.id}&assigneeUserId=${qa1.id}&title=Project+Wide+Separation+Task&priority=High&dueDate=2027-02-01`,
    });
    assert.strictEqual(pmRevTaskRes.status, 302);
    const sepTask = await Task.findOne({ where: { projectId: projA.id, title: 'Project Wide Separation Task' } });
    assert(sepTask && !sepTask.teamId, 'Project-wide task must have teamId = null');

    // Project Details Tasks tab shows Project-Wide · PM Review
    const projTabCheck = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: pmSess.cookie } });
    assert(projTabCheck.body.includes('Project-Wide · PM Review'), 'Project Details Tasks tab must show Project-Wide · PM Review');

    // Assignee starts task -> sees Submission Workspace; PM cannot submit on assignee's behalf (403)
    await request(port, 'POST', `/workspace/work/tasks/${sepTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&status=In+Progress`,
    });
    const qaInProgDet = await request(port, 'GET', `/workspace/work/tasks/${sepTask.id}`, { headers: { Cookie: qa1Sess.cookie } });
    assert(qaInProgDet.body.includes('wsTaskSubmitForm'), 'Assignee in In Progress must see Submission Workspace');

    const pmSubmitOtherRes = await request(port, 'POST', `/workspace/work/tasks/${sepTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pmSess.csrf}&prUrl=https://github.com/jdsolutions/workspace/pull/99`,
    });
    assert.strictEqual(pmSubmitOtherRes.status, 403, 'PM must receive 403 when attempting to submit another user task');

    const tlSubmitOtherRes = await request(port, 'POST', `/workspace/work/tasks/${sepTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl1Sess.csrf}&prUrl=https://github.com/jdsolutions/workspace/pull/100`,
    });
    assert.strictEqual(tlSubmitOtherRes.status, 403, 'Team Lead must receive 403 when attempting to submit another member task');

    // Assignee submits -> Under Review -> Assignee sees read-only Awaiting Review; PM sees Submission Review Workspace (no Submit form!)
    await request(port, 'POST', `/workspace/work/tasks/${sepTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: qa1Sess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${qa1Sess.csrf}&prUrl=https://github.com/jdsolutions/workspace/pull/101&submissionNotes=Ready+for+PM`,
    });
    const qaUnderRevDet = await request(port, 'GET', `/workspace/work/tasks/${sepTask.id}`, { headers: { Cookie: qa1Sess.cookie } });
    assert(qaUnderRevDet.body.includes('Submitted – Awaiting Reviewer Decision') && !qaUnderRevDet.body.includes('wsTaskSubmitForm'), 'Assignee in Under Review must see read-only awaiting message and no submit form');

    const pmRevDet = await request(port, 'GET', `/workspace/work/tasks/${sepTask.id}`, { headers: { Cookie: pmSess.cookie } });
    assert(pmRevDet.body.includes('Submission Review Workspace') && pmRevDet.body.includes('Approve Submission') && pmRevDet.body.includes('Request Revision'), 'PM must see Submission Review Workspace with explicit Approve and Request Revision actions');
    assert(!pmRevDet.body.includes('wsTaskSubmitForm'), 'PM reviewer must NEVER see Assignee Submission Workspace form on another user task');
    assert(pmRevDet.body.includes('Project-Wide · PM Review'), 'Task Detail must show Project-Wide · PM Review');
    await ProjectDeliverable.destroy({ where: { taskId: sepTask.id } });

    console.log('ALL PM & TEAM LEAD ECOSYSTEM ACCEPTANCE TESTS PASSED');
  } finally {
    // Cleanup isolated test records only
    if (projA || projB || projC || autoProj) {
      const pIds = [projA?.id, projB?.id, projC?.id, autoProj?.id].filter(Boolean);
      const convs = await ProjectConversation.findAll({ where: { projectId: pIds }, attributes: ['id'] });
      const cIds = convs.map((c) => c.id);
      if (cIds.length) {
        await ProjectMessage.destroy({ where: { conversationId: cIds } });
        await ProjectConversationParticipant.destroy({ where: { conversationId: cIds } });
        await ProjectConversation.destroy({ where: { id: cIds } });
      }
      const docs = await ProjectOfficialDocument.findAll({ where: { projectId: pIds } });
      const { OFFICIAL_DOC_DIR } = require('../middleware/upload');
      for (const d of docs) {
        try { fs.unlinkSync(path.join(OFFICIAL_DOC_DIR, path.basename(d.storageKey))); } catch (_) {}
      }
      const dIds = docs.map((d) => d.id);
      if (dIds.length) {
        await ProjectDocumentAccessLog.destroy({ where: { documentId: dIds } });
        await ProjectDocumentGrant.destroy({ where: { documentId: dIds } });
        await ProjectOfficialDocument.destroy({ where: { id: dIds } });
      }
      const tIds = (await Task.findAll({ where: { projectId: pIds }, attributes: ['id'] })).map((t) => t.id);
      if (tIds.length) await TaskReassignment.destroy({ where: { taskId: tIds } });
      await Task.destroy({ where: { projectId: pIds } });
      await ProjectRisk.destroy({ where: { projectId: pIds } });
      await ApprovalRequest.destroy({ where: { projectId: pIds } });
      const teams = await Team.findAll({ where: { projectId: pIds }, attributes: ['id'] });
      const tmIds = teams.map((t) => t.id);
      if (tmIds.length) {
        await TeamMember.destroy({ where: { teamId: tmIds } });
        await Team.destroy({ where: { id: tmIds } });
      }
      await ProjectMember.destroy({ where: { projectId: pIds } });
      await Project.destroy({ where: { id: pIds } });
    }
    if (createdUserIds.length) {
      await EmailQueue.destroy({ where: { recipientUserId: createdUserIds } });
      await Notification.destroy({ where: { userId: createdUserIds } });
      await AuditLog.destroy({ where: { actorUserId: createdUserIds } });
      await Employee.destroy({ where: { userId: createdUserIds } });
      await Intern.destroy({ where: { userId: createdUserIds } });
      await UserRole.destroy({ where: { userId: createdUserIds } });
      await User.destroy({ where: { id: createdUserIds } });
    }
    server.close();
    await sequelize.close();
  }
};

run().catch((err) => {
  console.error('PM ECOSYSTEM TEST FAILED:', err);
  process.exit(1);
});
