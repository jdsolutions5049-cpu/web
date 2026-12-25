require('dotenv').config();
// Isolate SMTP env vars in test process (set empty string so subsequent dotenv.config() does not re-populate from .env)
process.env.SMTP_HOST = '';
process.env.SMTP_USER = '';
process.env.SMTP_PASSWORD = '';
process.env.SMTP_FROM_EMAIL = '';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { sequelize } = require('../config/database');
const {
  User, Role, UserRole, Employee, Department, Client, Project, ProjectMember, ProjectOfficialDocument, Task,
  ApprovalRequest, ApprovalHistory, Designation, Notification,
  WorkSession, MonitoringAgent, EmailTemplate, EmailQueue, EmailDeliveryLog, PasswordResetToken,
  Meeting, MeetingParticipant, MeetingDecision, TaskReassignment,
  AuditLog, LoginHistory,
} = require('../models');
const { OFFICIAL_DOC_DIR } = require('../middleware/upload');
const { hashPassword } = require('../services/passwordService');
const { computeProjectHealth } = require('../controllers/superAdminController');
const { seedDefaultTemplates, renderTemplateString, enqueueEmail, processEmailQueue, runScheduledReminders } = require('../services/mailService');

const request = (port, method, urlPath, { headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      const buf = Buffer.concat(chunks);
      resolve({ status: res.statusCode, headers: res.headers, body: buf.toString('utf8'), raw: buf });
    });
  });
  req.on('error', reject);
  if (body) req.write(body);
  req.end();
});

const extractCookie = (h) => (h && h.length ? h.map((c) => c.split(';')[0]).join('; ') : '');
const extractCsrf = (html) => { const m = html.match(/name="_csrf" value="([a-f0-9]+)"/); return m ? m[1] : ''; };

const run = async () => {
  await sequelize.authenticate();
  const roles = await Role.findAll();
  const roleMap = new Map(roles.map((r) => [r.slug, r]));
  const passHash = await hashPassword('SaPhase1!2026');
  const suffix = Date.now().toString().slice(-5);

  const mkUser = async (slug, tag, name) => {
    const u = await User.create({
      username: `sa1_${tag}_${suffix}`,
      email: `sa1_${tag}_${suffix}@example.test`,
      fullName: name,
      passwordHash: passHash,
      status: 'active',
    });
    await UserRole.create({ userId: u.id, roleId: roleMap.get(slug).id });
    return u;
  };

  const saUser = await mkUser('super_admin', 'sa', 'SA1 Admin');
  const hrUser = await mkUser('hr', 'hr', 'SA1 HR');
  const pmUser = await mkUser('project_manager', 'pm', 'SA1 PM');
  const empUser = await mkUser('employee', 'emp', 'SA1 Emp');
  const allUserIds = [saUser.id, hrUser.id, pmUser.id, empUser.id];

  const prj = await Project.create({
    projectCode: `JDS-PRJ-SA1-${suffix.slice(-3)}`,
    name: `SA1 Control Project ${suffix}`,
    projectManagerId: pmUser.id,
    status: 'In Progress',
    priority: 'High',
    targetDate: '2027-12-31',
  });
  await ProjectMember.create({ projectId: prj.id, userId: empUser.id, roleInProject: 'Contributor' });
  const createdTask = await Task.create({
    taskCode: `JDS-TSK-SA1-${suffix.slice(-4)}`,
    title: 'SA1 Low Overdue Task',
    projectId: prj.id,
    assigneeUserId: empUser.id,
    priority: 'Low',
    dueDate: '2026-01-01',
    status: 'In Progress',
  });

  const port = 3096;
  const child = spawn('node', ['app.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });

  const cleanup = async () => {
    child.kill();
    const docs = await ProjectOfficialDocument.findAll({ where: { projectId: prj.id } });
    for (const d of docs) {
      const p = path.join(OFFICIAL_DOC_DIR, d.storageKey);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    await ProjectOfficialDocument.destroy({ where: { projectId: prj.id } });
    const createdProjects = await Project.findAll({ where: { name: [`SA1 Created Project ${suffix}`, `SA1 Client Project ${suffix}`] } });
    for (const cp of createdProjects) {
      await ProjectMember.destroy({ where: { projectId: cp.id } });
      await Project.destroy({ where: { id: cp.id } });
    }
    await Client.destroy({ where: { companyName: `SA1 Client ${suffix}` } });
    await ProjectMember.destroy({ where: { projectId: prj.id } });
    const newHr = await User.findOne({ where: { email: `sa1_newhr_${suffix}@example.test` } });
    if (newHr) {
      allUserIds.push(newHr.id);
      await Employee.destroy({ where: { userId: newHr.id } });
    }
    await ApprovalHistory.destroy({ where: { actorUserId: allUserIds } });
    await ApprovalRequest.destroy({ where: { requestedBy: allUserIds } });
    await Designation.destroy({ where: { name: [`SA1 Principal ${suffix}`, `SA1 Lead ${suffix}`] } });
    await Department.destroy({ where: { code: `SA1D${suffix.slice(-3)}` } });
    await WorkSession.destroy({ where: { userId: allUserIds } });
    await MonitoringAgent.destroy({ where: { userId: allUserIds } });
    await EmailQueue.destroy({ where: { recipientUserId: allUserIds } });
    await EmailDeliveryLog.destroy({ where: { recipientUserId: allUserIds } });
    await EmailQueue.destroy({ where: { recipientEmail: `queue_${suffix}@example.test` } });
    await EmailDeliveryLog.destroy({ where: { recipientEmail: `queue_${suffix}@example.test` } });
    await PasswordResetToken.destroy({ where: { userId: allUserIds } });
    await TaskReassignment.destroy({ where: { reassignedBy: allUserIds } });
    await Task.destroy({ where: { projectId: prj.id } });
    await Project.destroy({ where: { id: prj.id } });
    await MeetingDecision.destroy({ where: { createdBy: allUserIds } });
    const saMeetings = await Meeting.findAll({ where: { organizerUserId: allUserIds }, attributes: ['id'] });
    if (saMeetings.length) {
      await MeetingParticipant.destroy({ where: { meetingId: saMeetings.map((m) => m.id) } });
      await Meeting.destroy({ where: { id: saMeetings.map((m) => m.id) } });
    }
    await Notification.destroy({ where: { userId: allUserIds } });
    await Notification.destroy({ where: { senderUserId: allUserIds } });
    await sequelize.query('DELETE FROM workspace_sessions WHERE user_id IN (:ids)', { replacements: { ids: allUserIds } });
    await LoginHistory.destroy({ where: { userId: allUserIds } });
    await AuditLog.destroy({ where: { actorUserId: allUserIds } });
    await UserRole.destroy({ where: { userId: allUserIds } });
    await User.destroy({ where: { id: allUserIds } });
    await sequelize.close();
  };

  const loginAs = async (username) => {
    const lp = await request(port, 'GET', '/workspace/login');
    const csrf = extractCsrf(lp.body);
    const cookie = extractCookie(lp.headers['set-cookie']);
    const res = await request(port, 'POST', '/workspace/login', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent('SaPhase1!2026')}`,
    });
    const nextCookie = extractCookie(res.headers['set-cookie']) || cookie;
    const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: nextCookie } });
    return { cookie: nextCookie, csrf: extractCsrf(dash.body) || csrf, dashBody: dash.body, dashStatus: dash.status };
  };

  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Startup timeout')), 20000);
      child.stdout.on('data', (d) => { if (/listening on port/i.test(d.toString())) { clearTimeout(t); setTimeout(resolve, 1000); } });
    });

    const sa = await loginAs(saUser.username);
    const hr = await loginAs(hrUser.username);
    const pm = await loginAs(pmUser.username);
    const emp = await loginAs(empUser.username);

    // 1. Super Admin Control Room & Nav rules (no My Day, no standalone Tasks or Shifts UI)
    assert.strictEqual(sa.dashStatus, 200);
    assert(sa.dashBody.includes(saUser.fullName), 'Super Admin header must show actual user name');
    assert(!sa.dashBody.includes('My Day &mdash;'), 'Super Admin dashboard must not render employee My Day panel');
    assert(sa.dashBody.includes('/admin/workforce') && sa.dashBody.includes('/admin/live-monitor') && sa.dashBody.includes('/admin/smtp'));
    const sidebarHtml = sa.dashBody.split('</aside>')[0] || '';
    assert(!sidebarHtml.includes('/work/tasks') && !sidebarHtml.includes('/hr/shifts'), 'Super Admin sidebar must not show standalone Tasks or Shifts menu');
    assert.strictEqual((await request(port, 'GET', '/workspace/admin/smtp', { headers: { Cookie: hr.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'GET', '/workspace/admin/workforce', { headers: { Cookie: emp.cookie } })).status, 403);

    // 1b. People & Roles: Unified Add New Person (HR direct activation) + Assign PM role preserving Joining Date & Status
    const usersPageRes = await request(port, 'GET', '/workspace/admin/users', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(usersPageRes.status, 200);
    const saDetailRes = await request(port, 'GET', `/workspace/admin/users/${saUser.id}`, { headers: { Cookie: sa.cookie } });
    assert.strictEqual(saDetailRes.status, 200, '360 profile must render 200 even without Employee/Intern profile');
    const empDetailRes = await request(port, 'GET', `/workspace/admin/users/${empUser.id}`, { headers: { Cookie: sa.cookie } });
    assert.strictEqual(empDetailRes.status, 200, '360 profile must render 200 for Employee');
    await request(port, 'POST', '/workspace/admin/users/create-person', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&fullName=SA1+New+HR&email=sa1_newhr_${suffix}@example.test&phone=9876501111&designation=HR+Lead&initialRole=hr`,
    });
    const newHrUser = await User.findOne({
      where: { email: `sa1_newhr_${suffix}@example.test` },
      include: [{ model: Role, as: 'roles' }, { model: Employee, as: 'employeeProfile' }],
    });
    assert(newHrUser && newHrUser.status === 'active' && newHrUser.mustChangePassword === true, 'Super Admin Add HR must create active HR user awaiting activation');
    assert(newHrUser.invitationSentAt !== null, 'Invitation Sent At must be recorded');
    assert(newHrUser.roles.some((r) => r.slug === 'hr') && newHrUser.roles.some((r) => r.slug === 'employee'), 'HR must have employee + hr roles');
    assert.strictEqual(newHrUser.employeeProfile.joiningDate, null, 'Blank Joining Date must not auto-default to today');

    const prevStatus = empUser.status;
    const empCountBefore = await User.count({ where: { id: empUser.id } });
    await request(port, 'POST', '/workspace/admin/users/assign-role', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&userId=${empUser.id}&roleSlug=project_manager`,
    });
    await empUser.reload();
    assert.strictEqual(empUser.status, prevStatus, 'Assigning a role must preserve account status');
    assert.strictEqual(await User.count({ where: { id: empUser.id } }), empCountBefore, 'Must not create duplicate User account');
    const empRoles = await UserRole.findAll({ where: { userId: empUser.id } });
    assert(empRoles.some((ur) => ur.roleId === roleMap.get('project_manager').id), 'Assigning PM role must reuse existing user account');

    // 1c. Project Control HTML page + Create Project + Project Detail + PM/Member Allocation + Lifecycle
    assert.strictEqual((await request(port, 'GET', '/workspace/admin/projects', { headers: { Cookie: emp.cookie } })).status, 403, 'Non-admin must receive 403 on /admin/projects');
    const projListRes = await request(port, 'GET', '/workspace/admin/projects', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(projListRes.status, 200, 'GET /admin/projects must return 200 HTML');
    assert(projListRes.body.includes('Projects Portfolio') && projListRes.body.includes(empUser.fullName));

    const createProjRes = await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=SA1+Created+Project+${suffix}&projectManagerId=${empUser.id}&priority=High&status=In+Progress&memberUserIds=${hrUser.id}`,
    });
    assert.strictEqual(createProjRes.status, 302);
    const createdProj = await Project.findOne({ where: { name: `SA1 Created Project ${suffix}` } });
    assert(createdProj && createdProj.projectManagerId === empUser.id);
    const createdPmMembership = await ProjectMember.findOne({ where: { projectId: createdProj.id, userId: empUser.id } });
    assert(createdPmMembership && createdPmMembership.roleInProject === 'Project Manager', 'PM membership must use roleInProject');

    // Create Project with new Client Name + Unassigned PM + Idempotency check
    const clientProjRes = await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=SA1+Client+Project+${suffix}&clientName=${encodeURIComponent(`SA1 Client ${suffix}`)}&priority=Medium&status=Planning&startDate=2026-12-15&targetDate=2027-01-31`,
    });
    assert.strictEqual(clientProjRes.status, 302);
    assert(!String(clientProjRes.headers.location || '').includes('error='), 'Creating project with clientName must succeed without error');
    // Duplicate submission within 30s must not create a second project
    await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=SA1+Client+Project+${suffix}&clientName=${encodeURIComponent(`SA1 Client ${suffix}`)}&priority=Medium&status=Planning&startDate=2026-12-15&targetDate=2027-01-31`,
    });
    assert.strictEqual(await Project.count({ where: { name: `SA1 Client Project ${suffix}` } }), 1, 'Duplicate submission must be idempotent');

    // Invalid date range & non-PM validation
    const badDateRes = await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=Invalid+Date+Proj&startDate=2027-02-01&targetDate=2027-01-01`,
    });
    assert.strictEqual(badDateRes.status, 302);
    assert(String(badDateRes.headers.location || '').includes('error='));

    const badPmRes = await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=Invalid+PM+Proj&projectManagerId=${hrUser.id}`,
    });
    assert.strictEqual(badPmRes.status, 302);
    assert(String(badPmRes.headers.location || '').includes('error='));

    const projListAfterCreate = await request(port, 'GET', '/workspace/admin/projects', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(projListAfterCreate.status, 200, 'GET /admin/projects must return 200 HTML after assigning Project / PM');
    assert(projListAfterCreate.body.includes(`SA1 Created Project ${suffix}`));

    const createdProjDetail = await request(port, 'GET', `/workspace/admin/projects/${createdProj.id}`, { headers: { Cookie: sa.cookie } });
    assert.strictEqual(createdProjDetail.status, 200);

    // Reassign PM, add/remove member, update deadline, request explanation, complete & close
    await request(port, 'POST', `/workspace/admin/projects/${createdProj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&actionType=update&projectManagerId=${pmUser.id}&targetDate=2028-03-31&addMemberUserId=${saUser.id}&memberRole=Sponsor`,
    });
    await createdProj.reload();
    assert.strictEqual(createdProj.projectManagerId, pmUser.id);
    const addedMember = await ProjectMember.findOne({ where: { projectId: createdProj.id, userId: saUser.id } });
    assert(addedMember && addedMember.roleInProject === 'Sponsor');

    await request(port, 'POST', `/workspace/admin/projects/${createdProj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&actionType=remove_member&removeMemberUserId=${saUser.id}`,
    });
    assert.strictEqual(await ProjectMember.count({ where: { projectId: createdProj.id, userId: saUser.id } }), 0);

    await request(port, 'POST', `/workspace/admin/projects/${createdProj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&actionType=request_explanation&reason=Check+timeline`,
    });
    await createdProj.reload();
    assert(createdProj.explanationRequestedAt !== null);

    await request(port, 'POST', `/workspace/admin/projects/${createdProj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&actionType=complete`,
    });
    await createdProj.reload();
    assert.strictEqual(createdProj.status, 'Completed');

    await request(port, 'POST', `/workspace/admin/projects/${createdProj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&actionType=close`,
    });
    await createdProj.reload();
    assert.strictEqual(createdProj.status, 'Closed');
    assert.strictEqual((await request(port, 'GET', '/workspace/admin/projects', { headers: { Cookie: sa.cookie } })).status, 200);

    // 1d. Canonical Projects redirect + PM Workload + Needs PM Assignment + Permanent Delete
    const dupRedirect = await request(port, 'GET', '/workspace/projects', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(dupRedirect.status, 302);
    assert(String(dupRedirect.headers.location || '').endsWith('/admin/projects'));

    const workloadRes = await request(port, 'GET', '/workspace/admin/projects/workload', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(workloadRes.status, 200);
    const workloadDetailRes = await request(port, 'GET', `/workspace/admin/projects/workload/${pmUser.id}`, { headers: { Cookie: sa.cookie } });
    assert.strictEqual(workloadDetailRes.status, 200);

    // Project without PM cannot start In Progress (forced to Planning + Needs PM Assignment)
    await request(port, 'POST', '/workspace/admin/projects', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=SA1+Unassigned+Temp+${suffix}&clientName=${encodeURIComponent(`SA1 Client ${suffix}`)}&status=In+Progress`,
    });
    const unassignedProj = await Project.findOne({ where: { name: `SA1 Unassigned Temp ${suffix}` } });
    assert(unassignedProj && unassignedProj.projectManagerId === null && unassignedProj.status === 'Planning', 'Project without PM must remain Planning');
    assert.strictEqual(computeProjectHealth(unassignedProj, [], [], '2026-12-12'), 'Needs PM Assignment');

    // Wrong confirm code must NOT delete project
    await request(port, 'POST', `/workspace/admin/projects/${unassignedProj.id}/delete-permanent`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&confirmCode=WRONG-CODE`,
    });
    assert(await Project.findByPk(unassignedProj.id), 'Wrong confirmation code must not delete project');

    // Exact confirm code permanently deletes project, preserves shared Client & AuditLog
    await request(port, 'POST', `/workspace/admin/projects/${unassignedProj.id}/delete-permanent`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&confirmCode=${encodeURIComponent(unassignedProj.projectCode)}`,
    });
    assert.strictEqual(await Project.findByPk(unassignedProj.id), null, 'Exact code must permanently delete isolated project');
    assert(await Client.findOne({ where: { companyName: `SA1 Client ${suffix}` } }), 'Shared Client must be preserved after project deletion');
    assert(await AuditLog.findOne({ where: { action: 'PROJECT_PERMANENTLY_DELETED', targetId: String(unassignedProj.id) } }), 'Permanent deletion audit snapshot must be preserved');

    // 2. Project Health Rules (Low overdue -> On Track; High overdue -> At Risk; past targetDate -> Delayed)
    assert.strictEqual(computeProjectHealth(prj, [], [createdTask], '2026-12-12'), 'On Track', 'Low overdue task must not mark project At Risk');
    assert.strictEqual(computeProjectHealth(prj, [], [{ priority: 'High', dueDate: '2026-01-01', status: 'In Progress' }], '2026-12-12'), 'At Risk');
    assert.strictEqual(computeProjectHealth({ status: 'In Progress', targetDate: '2026-01-01' }, [], [], '2026-12-12'), 'Delayed');

    // 3. Project Control & Official Project Documents (separate from task deliverables)
    await request(port, 'POST', `/workspace/admin/projects/${prj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&actionType=pause&priority=Critical`,
    });
    await prj.reload();
    assert.strictEqual(prj.status, 'On Hold');
    assert.strictEqual(prj.priority, 'Critical');

    const b = '----JDSOfficialDoc';
    const docPayload = Buffer.concat([
      Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="title"\r\n\r\nMaster SOW\r\n--${b}\r\nContent-Disposition: form-data; name="visibility"\r\n\r\nAdminAndPM\r\n--${b}\r\nContent-Disposition: form-data; name="officialDoc"; filename="sow.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\nSOW`),
      Buffer.from(`\r\n--${b}--\r\n`),
    ]);
    await request(port, 'POST', `/workspace/admin/projects/${prj.id}/official-docs?_csrf=${sa.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${b}`, 'Content-Length': docPayload.length, Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: docPayload,
    });
    const offDoc = await ProjectOfficialDocument.findOne({ where: { projectId: prj.id, title: 'Master SOW' } });
    assert(offDoc && offDoc.fileType === 'PDF');
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/official-docs/${offDoc.id}/download`, { headers: { Cookie: sa.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', `/workspace/projects/official-docs/${offDoc.id}/download`, { headers: { Cookie: emp.cookie } })).status, 403);

    // 4. Approval & Decision Center (Direct Edit & Approve + Edit & Send Back)
    await request(port, 'POST', '/workspace/approvals/request', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&requestType=additional_spending&title=Cloud+GPU&description=Extra+VRAM&projectId=${prj.id}&amountEstimate=5000`,
    });
    const ar = await ApprovalRequest.findOne({ where: { requestedBy: pmUser.id, title: 'Cloud GPU' } });
    await request(port, 'POST', `/workspace/admin/approvals/requests/${ar.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&action=direct_edit_approve&editedTitle=Cloud+GPU+Approved&editedAmountEstimate=3500&reason=Capped`,
    });
    await ar.reload();
    assert.strictEqual(ar.status, 'Approved');
    assert.strictEqual(ar.title, 'Cloud GPU Approved');

    // 5. Notification Control Matrix + Unsafe URL Block + Sender-Only Edit
    const unsafeUrlRes = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&recipientUserId=${empUser.id}&title=XSS&message=Test&linkUrls=${encodeURIComponent('javascript:alert(1)')}`,
    });
    assert.strictEqual(unsafeUrlRes.status, 400, 'Unsafe javascript: URL must be rejected');

    const hrToSa = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&recipientUserId=${saUser.id}&title=Hi+SA&message=Denied`,
    });
    assert.strictEqual(hrToSa.status, 403, 'HR must not notify Super Admin');

    await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&recipientUserId=${empUser.id}&title=HR+Note&message=Initial&priority=High`,
    });
    const hrNotif = await Notification.findOne({ where: { senderUserId: hrUser.id, userId: empUser.id } });
    const saEditHrNotif = await request(port, 'POST', `/workspace/notifications/${hrNotif.id}/edit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&title=Hijacked&message=Tampered`,
    });
    assert.strictEqual(saEditHrNotif.status, 403, 'Only original sender can edit a notification');

    await request(port, 'POST', `/workspace/notifications/${hrNotif.id}/edit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&title=HR+Note+Updated&message=Revised`,
    });
    await hrNotif.reload();
    assert.strictEqual(hrNotif.editCount, 1);

    // 5b. Notification Soft-Delete, Recipient Dismiss, and Permission Rules
    const nonSenderDel = await request(port, 'POST', `/workspace/notifications/${hrNotif.id}/delete`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&deleteReason=Unauthorized`,
    });
    assert.strictEqual(nonSenderDel.status, 403, 'Non-sender non-admin must not delete another user notification');

    await request(port, 'POST', `/workspace/notifications/${hrNotif.id}/dismiss`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await hrNotif.reload();
    assert(hrNotif.dismissedAt !== null && hrNotif.deletedAt === null, 'Recipient dismiss must only hide inbox item without global delete');

    await request(port, 'POST', `/workspace/notifications/${hrNotif.id}/delete`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&deleteReason=Superseded`,
    });
    await hrNotif.reload();
    assert(hrNotif.deletedAt !== null && hrNotif.deletedBy === hrUser.id && hrNotif.deleteReason === 'Superseded', 'Sender soft-delete must preserve record & metadata');
    const delAudit = await AuditLog.findOne({ where: { action: 'NOTIFICATION_DELETED', targetId: String(hrNotif.id) } });
    assert(delAudit !== null, 'Soft-deleted notification must be recorded in AuditLog');

    await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&recipientUserId=${empUser.id}&title=PM+Notice&message=Check+Sprint`,
    });
    const pmNotif = await Notification.findOne({ where: { senderUserId: pmUser.id, userId: empUser.id } });
    await request(port, 'POST', `/workspace/notifications/${pmNotif.id}/delete`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&deleteReason=Admin+cleanup`,
    });
    await pmNotif.reload();
    assert(pmNotif.deletedAt !== null && pmNotif.deletedBy === saUser.id, 'Super Admin must be able to soft-delete any notification');

    const adminNotifPage = await request(port, 'GET', '/workspace/admin/notifications', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(adminNotifPage.status, 200);
    assert(adminNotifPage.body.includes('Archived / Deleted'), 'Admin Notification Control must display Archived / Deleted tab');

    // 5c. All Super Admin Control Room pages render cleanly (HTTP 200 HTML)
    const saPages = [
      '/workspace/dashboard',
      '/workspace/admin/users',
      '/workspace/admin/projects',
      '/workspace/admin/projects/workload',
      '/workspace/decisions',
      '/workspace/meetings',
      '/workspace/meetings?view=calendar',
      '/workspace/admin/notifications',
      '/workspace/admin/approvals',
      '/workspace/admin/workforce',
      '/workspace/admin/live-monitor',
      '/workspace/admin/hr-accountability',
      '/workspace/admin/reports',
      '/workspace/admin/settings',
      '/workspace/admin/smtp',
      '/workspace/admin/search',
      '/workspace/admin/audit-logs',
    ];
    for (const p of saPages) {
      const r = await request(port, 'GET', p, { headers: { Cookie: sa.cookie } });
      assert.strictEqual(r.status, 200, `Super Admin page ${p} must return HTTP 200`);
    }

    // 5d. Decision Register standalone record, detail, supersede & status lifecycle
    await request(port, 'POST', '/workspace/decisions', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&title=SA1+Initial+Policy+${suffix}&scopeType=company&decisionText=Adopt+V1&rationale=Audit+clarity`,
    });
    const dec1 = await MeetingDecision.findOne({ where: { title: `SA1 Initial Policy ${suffix}` } });
    assert(dec1 && dec1.meetingId === null && dec1.status === 'Active');
    assert.strictEqual((await request(port, 'GET', `/workspace/decisions/${dec1.id}`, { headers: { Cookie: sa.cookie } })).status, 200);

    await request(port, 'POST', '/workspace/decisions', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&title=SA1+Updated+Policy+${suffix}&scopeType=project&projectId=${prj.id}&decisionText=Adopt+V2&supersedeDecisionId=${dec1.id}`,
    });
    await dec1.reload();
    assert.strictEqual(dec1.status, 'Superseded', 'Recording a superseding decision must mark prior decision Superseded');

    // 5e. Meetings schedule with MeetingType, LocationType, Timezone
    await request(port, 'POST', '/workspace/meetings', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&title=SA1+Review+${suffix}&meetingType=Project+Review&scopeType=project&projectId=${prj.id}&scheduledStart=2027-01-10T10:00&scheduledEnd=2027-01-10T11:00&locationType=Google+Meet+Link&locationOrLink=https%3A%2F%2Fmeet.google.com%2Fabc&participantIds=${pmUser.id}`,
    });
    const saMtg = await Meeting.findOne({ where: { title: `SA1 Review ${suffix}` } });
    assert(saMtg && saMtg.meetingType === 'Project Review' && saMtg.timezone === 'Asia/Kolkata');

    // 6. Reports (PDF & XLSX) + RBAC
    const pdfRes = await request(port, 'GET', '/workspace/admin/reports/export?type=project_progress&format=pdf', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(pdfRes.status, 200);
    assert(pdfRes.raw.slice(0, 4).toString() === '%PDF', 'PDF export must produce valid %PDF');

    const xlsxRes = await request(port, 'GET', '/workspace/admin/reports/export?type=project_progress&format=xlsx', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(xlsxRes.status, 200);
    assert(xlsxRes.raw[0] === 0x50 && xlsxRes.raw[1] === 0x4b, 'XLSX export must produce valid OOXML ZIP');

    assert.strictEqual((await request(port, 'GET', '/workspace/admin/reports/export?type=security_activity&format=pdf', { headers: { Cookie: emp.cookie } })).status, 403);

    // 7. Settings: Create Department + Create & Edit Designation + Soft Deactivate + SMTP Not Configured check
    await request(port, 'POST', '/workspace/org/departments', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&code=SA1D${suffix.slice(-3)}&name=SA1+Engineering+${suffix}`,
    });
    const dept = await Department.findOne({ where: { code: `SA1D${suffix.slice(-3)}` } });
    assert(dept && dept.isActive === true);

    await request(port, 'POST', '/workspace/admin/settings/designations', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=SA1+Principal+${suffix}&departmentId=${dept.id}`,
    });
    const des = await Designation.findOne({ where: { name: `SA1 Principal ${suffix}` } });
    assert(des && des.isActive === true && des.departmentId === dept.id);
    await request(port, 'POST', `/workspace/admin/settings/designations/${des.id}/update`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&name=SA1+Lead+${suffix}&departmentId=${dept.id}`,
    });
    await des.reload();
    assert.strictEqual(des.name, `SA1 Lead ${suffix}`);
    await request(port, 'POST', `/workspace/admin/settings/designations/${des.id}/toggle`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    await des.reload();
    assert.strictEqual(des.isActive, false);

    const smtpRes = await request(port, 'GET', '/workspace/admin/smtp', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(smtpRes.status, 200);
    assert(smtpRes.body.includes('Not Configured') && !smtpRes.body.includes(process.env.SESSION_SECRET || '____'));

    const lmJson = await request(port, 'GET', '/workspace/admin/live-monitor/json', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(lmJson.status, 200);
    const parsedLm = JSON.parse(lmJson.body);
    assert(Array.isArray(parsedLm.rows));

    // 8. Central SMTP Templates, Safe Rendering, Queue Idempotency & Retry/Failure
    await seedDefaultTemplates();
    const tplCount = await EmailTemplate.count();
    assert(tplCount >= 16, 'All 16 default email templates must be seeded');
    const escaped = renderTemplateString('<p>{{msg}}</p>', { msg: '<script>x</script>' }, { htmlEscape: true });
    assert(escaped.includes('&lt;script&gt;'), 'Template rendering must escape HTML');

    const qEmail = `queue_${suffix}@example.test`;
    const q1 = await enqueueEmail({ recipientEmail: qEmail, templateKey: 'notification_email', vars: { priority: 'High', title: 'Test', message: 'Body' }, idempotencyKey: `sa1_idem_${suffix}` });
    const q2 = await enqueueEmail({ recipientEmail: qEmail, templateKey: 'notification_email', vars: { priority: 'High', title: 'Test', message: 'Body' }, idempotencyKey: `sa1_idem_${suffix}` });
    assert.strictEqual(q1.queued, true);
    assert.strictEqual(q2.deduplicated, true, 'Duplicate idempotencyKey must not enqueue twice');

    // Mock failing SMTP transport -> Retry Pending -> Permanently Failed
    await processEmailQueue({ limit: 100, transportFn: async () => { throw new Error('Simulated 550 relay denied'); } });
    await q1.item.reload();
    assert.strictEqual(q1.item.status, 'Retry Pending');

    await q1.item.update({ nextRetryAt: new Date(Date.now() - 1000) });
    await processEmailQueue({ limit: 100, transportFn: async () => ({ accepted: true }) });
    await q1.item.reload();
    assert.strictEqual(q1.item.status, 'Accepted');

    // 9. Policy v1.0: Full Profile, Forgot Password + Encrypted Queue Purge, Task Triggers & Report Filters
    const profRes = await request(port, 'GET', '/workspace/profile', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(profRes.status, 200);
    assert(profRes.body.includes('Active Sessions') && profRes.body.includes('Security &amp; Login History'));

    const fpPage = await request(port, 'GET', '/workspace/forgot-password');
    assert.strictEqual(fpPage.status, 200);
    const fpCsrf = extractCsrf(fpPage.body);
    const fpCookie = extractCookie(fpPage.headers['set-cookie']);
    await request(port, 'POST', '/workspace/forgot-password', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: fpCookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${fpCsrf}&identifier=${encodeURIComponent(empUser.email)}`,
    });
    const resetQueue = await EmailQueue.findOne({ where: { recipientUserId: empUser.id, templateKey: 'password_reset' }, order: [['id', 'DESC']] });
    assert(resetQueue && resetQueue.encryptedPayload && resetQueue.htmlBody === '[ENCRYPTED_TRANSIENT_PAYLOAD]', 'Password reset payload must be encrypted in EmailQueue');
    await processEmailQueue({ limit: 100, transportFn: async () => ({ accepted: true }) });
    await resetQueue.reload();
    assert(resetQueue.status === 'Accepted' && resetQueue.encryptedPayload === null && resetQueue.payloadPurgedAt !== null, 'Transient credential payload must be purged after delivery');

    // Role assigned email queued
    const roleEmail = await EmailQueue.findOne({ where: { recipientUserId: empUser.id, templateKey: 'role_assigned' } });
    assert(roleEmail !== null, 'Assigning a role must enqueue role_assigned email');

    // Task creation, reassignment, submission & cancellation email triggers
    await ProjectMember.findOrCreate({ where: { projectId: prj.id, userId: empUser.id }, defaults: { roleInProject: 'Member' } });
    await ProjectMember.findOrCreate({ where: { projectId: prj.id, userId: hrUser.id }, defaults: { roleInProject: 'Member' } });
    await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&projectId=${prj.id}&title=SA1+Connected+Task+${suffix}&assigneeUserId=${empUser.id}&priority=High&dueDate=2027-02-01`,
    });
    const connTask = await Task.findOne({ where: { title: `SA1 Connected Task ${suffix}` } });
    assert(connTask !== null);
    assert(await EmailQueue.findOne({ where: { recipientUserId: empUser.id, templateKey: 'task_assigned', relatedId: connTask.id } }), 'Task creation must enqueue task_assigned email');

    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/reassign`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&toUserId=${hrUser.id}&reason=Load+balance`,
    });
    assert(await EmailQueue.findOne({ where: { recipientUserId: hrUser.id, templateKey: 'task_reassigned', relatedId: connTask.id } }), 'Task reassignment must email new assignee');

    // Edit task priority/deadline, reassign back to empUser, submit, request revision, resubmit, approve & complete
    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/reassign`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&toUserId=${empUser.id}&reason=Ready+for+dev`,
    });
    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/edit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&priority=Critical&dueDate=2027-03-01`,
    });
    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&prUrl=${encodeURIComponent('https://github.com/org/repo/pull/1')}`,
    });
    await connTask.reload();
    assert.strictEqual(connTask.status, 'Under Review');

    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&status=Revision+Required&reviewFeedback=Add+tests`,
    });
    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&prUrl=${encodeURIComponent('https://github.com/org/repo/pull/2')}`,
    });
    await request(port, 'POST', `/workspace/work/tasks/${connTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&status=Completed`,
    });
    await connTask.reload();
    assert.strictEqual(connTask.status, 'Completed');

    // Scheduled Reminders (24h before due + single overdue, idempotent on re-run)
    const tomorrowIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 86400000));
    const dueTomTask = await Task.create({
      taskCode: `JDS-TSK-REM-${suffix}`,
      title: 'SA1 24h Reminder Task',
      projectId: prj.id,
      assigneeUserId: empUser.id,
      priority: 'Medium',
      dueDate: tomorrowIst,
      status: 'In Progress',
    });
    await runScheduledReminders();
    await runScheduledReminders();
    const rem24Count = await EmailQueue.count({ where: { idempotencyKey: `task_24h_${dueTomTask.id}_${tomorrowIst}` } });
    assert.strictEqual(rem24Count, 1, '24h task reminder must trigger exactly once');
    const overdueCount = await EmailQueue.count({ where: { idempotencyKey: `task_overdue_${createdTask.id}_${createdTask.dueDate}` } });
    assert.strictEqual(overdueCount, 1, 'Overdue task reminder must trigger exactly once');

    // Welcome credential TTL (24h) & AES-256-GCM encryption in EmailQueue
    const ttlDiffHrs = (new Date(newHrUser.tempPasswordExpiresAt).getTime() - new Date(newHrUser.createdAt).getTime()) / 3600000;
    assert(ttlDiffHrs >= 23.9 && ttlDiffHrs <= 24.1, 'Temporary password TTL must be 24 hours');
    const welcomeQ = await EmailQueue.findOne({ where: { recipientUserId: newHrUser.id, templateKey: 'employee_welcome' } });
    assert(welcomeQ && welcomeQ.encryptedPayload && welcomeQ.htmlBody === '[ENCRYPTED_TRANSIENT_PAYLOAD]', 'Welcome credentials must be AES-256-GCM encrypted in EmailQueue');

    // Account deactivate/activate security alert & Profile session revoke
    await request(port, 'POST', `/workspace/admin/users/${empUser.id}/toggle-status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    assert(await EmailQueue.findOne({ where: { recipientUserId: empUser.id, templateKey: 'security_alert' } }), 'Deactivation must queue security_alert email');
    await request(port, 'POST', `/workspace/admin/users/${empUser.id}/toggle-status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });

    await request(port, 'POST', '/workspace/profile/revoke-other-sessions', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });

    await request(port, 'POST', '/workspace/profile/preferences', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&emailDigest=daily&defaultLanding=${encodeURIComponent('/admin/projects')}`,
    });

    // All 9 report types with Department and Status filters
    for (const rType of ['company_performance', 'employee_performance', 'intern_performance', 'hr_performance', 'project_progress', 'attendance', 'leave', 'meetings_decisions', 'security_activity']) {
      const rRes = await request(port, 'GET', `/workspace/admin/reports/export?type=${rType}&format=xlsx&departmentId=${dept.id}`, { headers: { Cookie: sa.cookie } });
      assert.strictEqual(rRes.status, 200, `Report ${rType} must return HTTP 200`);
    }

    // Batch 1 UAT Regression Assertions (Helpers + Rendered Views)
    const { resolveInvitationStatus } = require('../services/mailService');
    const { formatHumanAuditAction } = require('../services/auditService');
    assert.strictEqual(formatHumanAuditAction('PROJECT_CREATED'), 'Project Created');
    assert.strictEqual(formatHumanAuditAction('PROJECT_CONTROL_UPDATE'), 'Project Updated');

    assert.strictEqual(
      resolveInvitationStatus({ lastLoginAt: null, mustChangePassword: true, tempPasswordIssuedAt: new Date() }, null, { status: 'skipped', errorMessage: 'SMTP not configured in environment.' }).label,
      'Skipped (SMTP Not Configured)'
    );
    assert.strictEqual(
      resolveInvitationStatus({ lastLoginAt: null, mustChangePassword: true, tempPasswordIssuedAt: new Date() }, { status: 'Permanently Failed', lastError: 'Auth failed' }, null).label,
      'Failed'
    );
    assert.strictEqual(
      resolveInvitationStatus({ lastLoginAt: new Date(), mustChangePassword: false }, null, null).label,
      'Activated'
    );

    const uatDashRes = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(uatDashRes.status, 200);
    assert(uatDashRes.body.includes('Project Portfolio Health'), 'Dashboard must render Project Portfolio Health');
    assert(uatDashRes.body.includes('Failed logins 24h:'), 'Dashboard must show explicit Failed Logins window');
    assert(uatDashRes.body.includes('converted interns'), 'Dashboard must show reconciled Intern profile metric');

    const uatProjListRes = await request(port, 'GET', '/workspace/admin/projects', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(uatProjListRes.status, 200);
    assert(uatProjListRes.body.includes('Client Organization / Contact'), 'Projects table must distinguish Client Organization and Contact');

    const uatWorkloadRes = await request(port, 'GET', '/workspace/admin/projects/workload', { headers: { Cookie: sa.cookie } });
    assert.strictEqual(uatWorkloadRes.status, 200);
    assert(uatWorkloadRes.body.includes('Upcoming Milestones') && uatWorkloadRes.body.includes('Recovery Plan'), 'PM Workload must display Upcoming Milestones and Recovery Plan');

    const uatProjDetailRes = await request(port, 'GET', `/workspace/admin/projects/${createdProj.id}`, { headers: { Cookie: sa.cookie } });
    assert.strictEqual(uatProjDetailRes.status, 200);
    assert(uatProjDetailRes.body.includes('Mitigation Plan') && uatProjDetailRes.body.includes('Completed At (IST)'), 'Project Detail must render enhanced Risks and Milestones tabs');
    assert(!uatProjDetailRes.body.includes('Create Task'), 'Project Detail must NOT add a Super Admin Create Task button');

    const uatProfileRes = await request(port, 'GET', `/workspace/admin/users/${empUser.id}`, { headers: { Cookie: sa.cookie } });
    assert.strictEqual(uatProfileRes.status, 200);
    assert(uatProfileRes.body.includes('Projects Managed by This User') && uatProfileRes.body.includes('Projects Where This User Is a Team Member'), '360 profile must separate managed projects from team memberships');

    console.log('ALL SUPER ADMIN PHASE 1 + SMTP ACCEPTANCE TESTS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('SUPER ADMIN PHASE 1 TEST FAILED:', err);
  process.exit(1);
});
