require('dotenv').config();
process.env.MYSQL_DATABASE = process.env.TEST_MYSQL_DATABASE || 'jd_workspace_test';
process.env.NODE_ENV = 'test';
process.env.EMAIL_DELIVERY_MODE = 'test';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { hashPassword } = require('../services/passwordService');
const { assertSafeTestDatabase } = require('./testDbGuard');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Employee,
  Intern,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  Sprint,
  Task,
  ProjectDeliverable,
  TaskReferenceMaterial,
  DailyScrumUpdate,
  ProjectConversation,
  ProjectConversationParticipant,
  ProjectMessage,
} = require('../models');
const { DELIVERABLE_DIR } = require('../middleware/upload');

const request = (port, method, reqPath, options = {}) => new Promise((resolve, reject) => {
  const headers = { ...(options.headers || {}) };
  if (method !== 'GET' && !headers.Origin) {
    headers.Origin = `http://127.0.0.1:${port}`;
  }
  const req = http.request({
    hostname: '127.0.0.1',
    port,
    path: reqPath,
    method,
    headers,
  }, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  });
  req.on('error', reject);
  if (options.body) req.write(options.body);
  req.end();
});

const parseCookies = (setCookie = []) => {
  const map = {};
  (Array.isArray(setCookie) ? setCookie : [setCookie]).forEach((line) => {
    if (!line) return;
    const [pair] = line.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  });
  return map;
};

const login = async (port, username, password) => {
  const getRes = await request(port, 'GET', '/workspace/login');
  const cookies = parseCookies(getRes.headers['set-cookie']);
  const csrfMatch = getRes.body.match(/name="_csrf"\s+value="([^"]+)"/);
  assert(csrfMatch, 'CSRF token missing on login page');
  const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  const postRes = await request(port, 'POST', '/workspace/login', {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookieHeader,
      Origin: `http://127.0.0.1:${port}`,
    },
    body: new URLSearchParams({ _csrf: csrfMatch[1], identifier: username, password }).toString(),
  });
  assert.strictEqual(postRes.status, 302, `Login failed for ${username}`);
  const merged = { ...cookies, ...parseCookies(postRes.headers['set-cookie']) };
  const authCookie = Object.entries(merged).map(([k, v]) => `${k}=${v}`).join('; ');
  const dashRes = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: authCookie } });
  const dashCsrf = (dashRes.body.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1]
    || (dashRes.body.match(/data-csrf="([^"]+)"/) || [])[1]
    || csrfMatch[1];
  return { cookie: authCookie, csrf: dashCsrf };
};

const makeMultipart = (boundary, fields, fileField, fileName, mimeType, fileBuf) => {
  const parts = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (fileField) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`));
    parts.push(fileBuf);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return Buffer.concat(parts);
};

async function run() {
  const activeDb = await assertSafeTestDatabase(sequelize);
  console.log(`[SECURITY SUITE] Active isolated DB verified: ${activeDb}`);

  const app = express();
  const workspaceApp = require('../app');
  app.use('/workspace', workspaceApp);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const suffix = String(Date.now()).slice(-6);
  const pw = 'SecTest!2026';
  const pwHash = await hashPassword(pw);

  const ensureUser = async (uname, fullName, roleSlug, opts = {}) => {
    const [role] = await Role.findOrCreate({
      where: { slug: roleSlug },
      defaults: { name: roleSlug, description: `${roleSlug} role` },
    });
    const user = await User.create({
      username: uname,
      email: `${uname}@example.test`,
      fullName,
      passwordHash: pwHash,
      status: 'active',
      mustChangePassword: false,
    });
    await UserRole.create({ userId: user.id, roleId: role.id, isPrimary: true });
    if (opts.employee) {
      await Employee.create({
        userId: user.id,
        employeeCode: `SEC-EMP-${user.id}-${suffix}`,
        designation: 'Software Engineer',
        joiningDate: '2026-01-01',
        employmentStatus: 'active',
        approvalStatus: 'approved',
      });
    }
    if (opts.intern) {
      await Intern.create({
        userId: user.id,
        internCode: `SEC-INT-${user.id}-${suffix}`,
        phone: '9999900001',
        joiningDate: '2026-01-01',
        endDate: '2026-06-30',
        completionStatus: 'active',
        approvalStatus: 'approved',
      });
    }
    return user;
  };

  const results = [];
  const record = (name) => {
    results.push({ name, status: 'PASS' });
    console.log(`  [PASS] ${name}`);
  };

  try {
    // Actors
    const sa = await ensureUser(`sec_sa_${suffix}`, 'Sec Super Admin', 'super_admin', { employee: true });
    const pmA = await ensureUser(`sec_pma_${suffix}`, 'Sec PM Alpha', 'project_manager', { employee: true });
    const pmB = await ensureUser(`sec_pmb_${suffix}`, 'Sec PM Beta', 'project_manager', { employee: true });
    const tlA = await ensureUser(`sec_tla_${suffix}`, 'Sec TL Alpha', 'employee', { employee: true });
    const empA = await ensureUser(`sec_empa_${suffix}`, 'Sec Emp Alpha', 'employee', { employee: true });
    const empB = await ensureUser(`sec_empb_${suffix}`, 'Sec Emp Beta', 'employee', { employee: true });
    const intA = await ensureUser(`sec_inta_${suffix}`, 'Sec Intern Alpha', 'intern', { intern: true });
    const intB = await ensureUser(`sec_intb_${suffix}`, 'Sec Intern Beta', 'intern', { intern: true });
    const outsider = await ensureUser(`sec_out_${suffix}`, 'Sec Outsider', 'employee', { employee: true });

    // Projects
    const projA = await Project.create({
      projectCode: `SEC-PRJA-${suffix}`,
      name: `Sec Project Alpha ${suffix}`,
      category: 'Software Development',
      projectScope: 'Internal',
      status: 'In Progress',
      priority: 'High',
      projectManagerId: pmA.id,
      createdBy: sa.id,
    });
    const projDoc = await Project.create({
      projectCode: `SEC-PRJD-${suffix}`,
      name: `Sec Doc Project ${suffix}`,
      category: 'Documentation',
      projectScope: 'Internal',
      status: 'In Progress',
      priority: 'Medium',
      projectManagerId: pmA.id,
      createdBy: sa.id,
    });
    const projB = await Project.create({
      projectCode: `SEC-PRJB-${suffix}`,
      name: `Sec Project Beta ${suffix}`,
      category: 'Software Development',
      projectScope: 'Internal',
      status: 'In Progress',
      priority: 'Medium',
      projectManagerId: pmB.id,
      createdBy: sa.id,
    });

    // Teams in projA
    const teamA = await Team.create({
      teamCode: `SEC-TA-${suffix}`,
      name: `Sec Team Alpha ${suffix}`,
      projectId: projA.id,
      teamLeadId: tlA.id,
      status: 'active',
    });
    const teamB = await Team.create({
      teamCode: `SEC-TB-${suffix}`,
      name: `Sec Team Beta ${suffix}`,
      projectId: projA.id,
      teamLeadId: empB.id,
      status: 'active',
    });

    // Project Members
    await ProjectMember.bulkCreate([
      { projectId: projA.id, userId: pmA.id, roleInProject: 'Project Manager' },
      { projectId: projA.id, userId: tlA.id, roleInProject: 'Team Lead' },
      { projectId: projA.id, userId: empA.id, roleInProject: 'Developer' },
      { projectId: projA.id, userId: intA.id, roleInProject: 'Intern' },
      { projectId: projA.id, userId: empB.id, roleInProject: 'Developer' },
      { projectId: projA.id, userId: intB.id, roleInProject: 'Intern' },
      { projectId: projDoc.id, userId: pmA.id, roleInProject: 'Project Manager' },
      { projectId: projDoc.id, userId: empA.id, roleInProject: 'Technical Writer' },
      { projectId: projB.id, userId: pmB.id, roleInProject: 'Project Manager' },
      { projectId: projB.id, userId: outsider.id, roleInProject: 'Developer' },
    ]);

    // Team memberships: Team A = tlA (lead), empA, intA; Team B = empB (lead), intB
    const tmIntA = await TeamMember.create({ teamId: teamA.id, userId: intA.id });
    await TeamMember.create({ teamId: teamA.id, userId: empA.id });
    await TeamMember.create({ teamId: teamB.id, userId: intB.id });

    // Sessions
    const saSess = await login(port, sa.username, pw);
    const pmASess = await login(port, pmA.username, pw);
    const pmBSess = await login(port, pmB.username, pw);
    const tlASess = await login(port, tlA.username, pw);
    const empASess = await login(port, empA.username, pw);
    const intASess = await login(port, intA.username, pw);
    const intBSess = await login(port, intB.username, pw);

    // =========================================================================
    // PHASE 2 — SAME ACTIVE TEAM MESSAGING SECURITY
    // =========================================================================
    console.log('\n--- Phase 2: Same Active Team Messaging Security ---');

    // The messaging hub must provide a deliberately unselected, scoped workspace:
    // no chat is implied open, and a team member's context rail must not expose
    // another active team's membership.
    const messagingEmptyState = await request(port, 'GET', `/workspace/work/messages?projectId=${projA.id}`, {
      headers: { Cookie: empASess.cookie },
    });
    assert.strictEqual(messagingEmptyState.status, 200);
    assert(messagingEmptyState.body.includes('Select a channel or direct message to start communicating.'), 'Messaging hub must provide the unselected conversation empty state');
    assert(messagingEmptyState.body.includes('Current project role'), 'Messaging hub must show contextual project role');
    assert(messagingEmptyState.body.includes(teamA.name), 'Team member must see their authorized team context');
    assert(!messagingEmptyState.body.includes(teamB.name), 'Team member context rail must not expose an unrelated team');
    const projectChat = await ProjectConversation.findOne({ where: { projectId: projA.id, conversationType: 'project_chat' } });
    assert(projectChat, 'Opening the messaging hub must preserve default Project Chat creation');
    const projectChatPage = await request(port, 'GET', `/workspace/work/messages?projectId=${projA.id}&convId=${projectChat.id}`, {
      headers: { Cookie: empASess.cookie },
    });
    assert.strictEqual(projectChatPage.status, 200);
    assert(projectChatPage.body.includes('Project-wide, authorized channel'), 'Selected Project Chat must show its scoped context');
    assert(projectChatPage.body.includes('No messages yet. Start the conversation.'), 'Selected empty channel must show the start-conversation state');
    record('Messaging UI: scoped empty state, Project Chat context, and team-context privacy render correctly');

    // 1. Intern A cannot start DM with Intern B (different teams, same project)
    const intAToIntB = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({ _csrf: intASess.csrf, projectId: String(projA.id), peerUserId: String(intB.id) }).toString(),
    });
    assert.strictEqual(intAToIntB.status, 403, 'Intern A must NOT start DM with Intern B in another team');
    assert(intAToIntB.body.includes('common active team membership'), `Expected messaging auth 403, got: ${intAToIntB.body.slice(0, 200)}`);
    record('Intern A blocked from DM with Intern B (different team, same project)');

    // 2. Employee A cannot start DM with Employee B (unrelated team, same project)
    const empAToEmpB = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empASess.cookie },
      body: new URLSearchParams({ _csrf: empASess.csrf, projectId: String(projA.id), peerUserId: String(empB.id) }).toString(),
    });
    assert.strictEqual(empAToEmpB.status, 403, 'Employee A must NOT start DM with Employee B in unrelated team');
    assert(empAToEmpB.body.includes('common active team membership'), `Expected messaging auth 403, got: ${empAToEmpB.body.slice(0, 200)}`);
    record('Employee A blocked from DM with unrelated team member');

    // 3. Same active Team members CAN communicate (empA <-> intA in teamA)
    const empAToIntA = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empASess.cookie },
      body: new URLSearchParams({ _csrf: empASess.csrf, projectId: String(projA.id), peerUserId: String(intA.id) }).toString(),
    });
    assert.strictEqual(empAToIntA.status, 302, 'Same active team members must be allowed to start DM');
    const dmConvId = Number((empAToIntA.headers.location.match(/convId=(\d+)/) || [])[1]);
    assert(dmConvId > 0, 'DM redirect must include convId');
    const sendTeamMsg = await request(port, 'POST', `/workspace/work/messages/${dmConvId}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empASess.cookie, Accept: 'application/json' },
      body: new URLSearchParams({ _csrf: empASess.csrf, body: 'Hello teammate in Team A' }).toString(),
    });
    assert.strictEqual(sendTeamMsg.status, 200);
    const pollTeamMsg = await request(port, 'GET', `/workspace/work/messages/${dmConvId}/poll`, {
      headers: { Cookie: intASess.cookie },
    });
    assert.strictEqual(pollTeamMsg.status, 200);
    assert(pollTeamMsg.body.includes('Hello teammate in Team A'), 'Teammate must poll message');
    const directMessagePage = await request(port, 'GET', `/workspace/work/messages?projectId=${projA.id}&convId=${dmConvId}`, {
      headers: { Cookie: empASess.cookie },
    });
    assert.strictEqual(directMessagePage.status, 200);
    assert(directMessagePage.body.includes('Private, authorized direct message'), 'Selected DM must identify its private, authorized scope');
    assert(directMessagePage.body.includes(intA.fullName), 'Selected DM must render its authorized peer as a separate member row');
    record('Same active team members can start DM, send, and poll messages');

    // 4. Team Lead CAN communicate with appointed Team members (tlA <-> intA)
    const tlAToIntA = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, projectId: String(projA.id), peerUserId: String(intA.id) }).toString(),
    });
    assert.strictEqual(tlAToIntA.status, 302, 'Team Lead must DM appointed team member');
    const tlConvId = Number((tlAToIntA.headers.location.match(/convId=(\d+)/) || [])[1]);
    const tlSendRes = await request(port, 'POST', `/workspace/work/messages/${tlConvId}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie, Accept: 'application/json' },
      body: new URLSearchParams({ _csrf: tlASess.csrf, body: 'TL check-in message' }).toString(),
    });
    assert.strictEqual(tlSendRes.status, 200);
    record('Team Lead can DM and message appointed Team member');

    // 5. Team Lead CANNOT access unrelated Team conversations (teamB)
    const teamBChat = await ProjectConversation.create({
      projectId: projA.id,
      teamId: teamB.id,
      conversationType: 'team_chat',
      title: `Team B Chat ${suffix}`,
      createdBy: empB.id,
    });
    assert.strictEqual((await request(port, 'GET', `/workspace/work/messages/${teamBChat.id}/poll`, { headers: { Cookie: tlASess.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'POST', `/workspace/work/messages/${teamBChat.id}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, body: 'Intrusion' }).toString(),
    })).status, 403);
    const tlAToIntB = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, projectId: String(projA.id), peerUserId: String(intB.id) }).toString(),
    });
    assert.strictEqual(tlAToIntB.status, 403);
    record('Team Lead blocked from unrelated Team chat and DM');

    // 6. PM can communicate with any member in assigned project
    const pmAToIntB = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, projectId: String(projA.id), peerUserId: String(intB.id) }).toString(),
    });
    assert.strictEqual(pmAToIntB.status, 302, 'Assigned PM must communicate with any assigned project member');
    const pmConvId = Number((pmAToIntB.headers.location.match(/convId=(\d+)/) || [])[1]);
    assert.strictEqual((await request(port, 'POST', `/workspace/work/messages/${pmConvId}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie, Accept: 'application/json' },
      body: new URLSearchParams({ _csrf: pmASess.csrf, body: 'PM escalation check' }).toString(),
    })).status, 200);
    record('PM can DM and message any member in assigned project');

    // 7. PM cannot access unassigned project conversations (pmA -> projB)
    const projBChat = await ProjectConversation.create({
      projectId: projB.id,
      conversationType: 'project_chat',
      title: `Proj B Chat ${suffix}`,
      createdBy: pmB.id,
    });
    assert.strictEqual((await request(port, 'GET', `/workspace/work/messages/${projBChat.id}/poll`, { headers: { Cookie: pmASess.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'POST', `/workspace/work/messages/${projBChat.id}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, body: 'Unauthorized PM' }).toString(),
    })).status, 403);
    assert.strictEqual((await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, projectId: String(projB.id), peerUserId: String(outsider.id) }).toString(),
    })).status, 403);
    record('PM blocked from unassigned project conversations and DMs');

    // 8 & 9. Removing user from Team immediately revokes send & poll access; historical messages preserved
    await tmIntA.destroy();
    const revokedPoll = await request(port, 'GET', `/workspace/work/messages/${dmConvId}/poll`, {
      headers: { Cookie: intASess.cookie },
    });
    const revokedSend = await request(port, 'POST', `/workspace/work/messages/${dmConvId}/send`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({ _csrf: intASess.csrf, body: 'Should be blocked after removal' }).toString(),
    });
    assert.strictEqual(revokedPoll.status, 403, 'Removed team member must lose poll access immediately');
    assert.strictEqual(revokedSend.status, 403, 'Removed team member must lose send access immediately');
    const histConv = await ProjectConversation.findByPk(dmConvId);
    const histMsgs = await ProjectMessage.count({ where: { conversationId: dmConvId } });
    assert(histConv && histMsgs >= 1, 'Historical ProjectConversation and ProjectMessage records must remain stored');
    record('Team removal revokes send/poll immediately while preserving historical records');

    // 10. Super Admin governance access remains functional
    assert.strictEqual((await request(port, 'GET', `/workspace/work/messages/${teamBChat.id}/poll`, { headers: { Cookie: saSess.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', `/workspace/work/messages/${projBChat.id}/poll`, { headers: { Cookie: saSess.cookie } })).status, 200);
    const saDm = await request(port, 'POST', '/workspace/work/messages/dm', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, projectId: String(projB.id), peerUserId: String(outsider.id) }).toString(),
    });
    assert.strictEqual(saDm.status, 302);
    record('Super Admin retains governance access across all conversations');

    // Re-add intA to teamA for Phase 3 tests
    await TeamMember.create({ teamId: teamA.id, userId: intA.id });

    // =========================================================================
    // PHASE 3 — NEW FEATURE REGRESSION TESTS
    // =========================================================================
    console.log('\n--- Phase 3: New Feature Regression Tests ---');

    const sprintA = await Sprint.create({
      sprintCode: `SEC-SPR-${suffix}`,
      projectId: projA.id,
      name: `Sec Sprint 1 ${suffix}`,
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      status: 'Active',
      createdBy: pmA.id,
    });

    const codingTask = await Task.create({
      taskCode: `SEC-TSK-COD-${suffix}`,
      projectId: projA.id,
      teamId: teamA.id,
      teamLeadUserId: tlA.id,
      sprintId: sprintA.id,
      title: `Coding Task ${suffix}`,
      priority: 'High',
      status: 'In Progress',
      assigneeUserId: intA.id,
      createdBy: pmA.id,
    });

    const docTask = await Task.create({
      taskCode: `SEC-TSK-DOC-${suffix}`,
      projectId: projDoc.id,
      title: `Documentation Task ${suffix}`,
      priority: 'Medium',
      status: 'In Progress',
      assigneeUserId: empA.id,
      createdBy: pmA.id,
    });

    const tlOwnTask = await Task.create({
      taskCode: `SEC-TSK-TLO-${suffix}`,
      projectId: projA.id,
      teamId: teamA.id,
      teamLeadUserId: tlA.id,
      sprintId: sprintA.id,
      title: `TL Own Task ${suffix}`,
      priority: 'Medium',
      status: 'To Do',
      assigneeUserId: tlA.id,
      createdBy: pmA.id,
    });

    const otherProjTask = await Task.create({
      taskCode: `SEC-TSK-OT-${suffix}`,
      projectId: projB.id,
      title: `Other Project Task ${suffix}`,
      priority: 'Low',
      status: 'To Do',
      assigneeUserId: outsider.id,
      createdBy: pmB.id,
    });

    // --- Task Reference Materials ---
    const refBoundary = `----SecRef${suffix}`;
    const refPdfPayload = makeMultipart(
      refBoundary,
      { title: `Architecture Spec ${suffix}`, materialType: 'file' },
      'deliverableFile',
      'spec_ref.pdf',
      'application/pdf',
      Buffer.from('%PDF-1.4\n%%EOF\n')
    );
    const pmUploadRef = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/reference-materials?_csrf=${pmASess.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${refBoundary}`, Cookie: pmASess.cookie },
      body: refPdfPayload,
    });
    assert.strictEqual(pmUploadRef.status, 302, 'PM must upload task reference material');
    const refRow = await TaskReferenceMaterial.findOne({ where: { taskId: codingTask.id, title: `Architecture Spec ${suffix}` } });
    assert(refRow && refRow.storageKey, 'TaskReferenceMaterial row must be persisted');
    const saUploadRef = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/reference-materials`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, title: 'API Contract URL', materialType: 'api_doc', externalUrl: 'https://example.test/api-spec' }).toString(),
    });
    assert.strictEqual(saUploadRef.status, 302, 'Super Admin must attach task reference URL');
    record('Task Reference Materials: PM/SA upload file & URL');

    // Authorized team member view & download
    const taskViewRes = await request(port, 'GET', `/workspace/work/tasks/${codingTask.id}`, { headers: { Cookie: intASess.cookie } });
    assert.strictEqual(taskViewRes.status, 200);
    assert(taskViewRes.body.includes(`Architecture Spec ${suffix}`), 'Assignee must see reference material');
    const refDlRes = await request(port, 'GET', `/workspace/work/reference-materials/${refRow.id}/download`, { headers: { Cookie: intASess.cookie } });
    assert.strictEqual(refDlRes.status, 200, 'Authorized team member must download reference file');
    record('Task Reference Materials: Authorized member view & download');

    // Unauthorized access rejection
    assert.strictEqual((await request(port, 'GET', `/workspace/work/reference-materials/${refRow.id}/download`, { headers: { Cookie: pmBSess.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/reference-materials`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({ _csrf: intASess.csrf, title: 'Sneaky Ref', materialType: 'reference_url', externalUrl: 'https://example.test/sneaky' }).toString(),
    })).status, 403);
    record('Task Reference Materials: Unauthorized upload & download return 403');

    // Reference materials NEVER satisfy submission or approval evidence
    const refApproveAttempt = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, status: 'Approved' }).toString(),
    });
    assert.strictEqual(refApproveAttempt.status, 400, 'PM reference materials must NEVER satisfy approval evidence');
    assert.strictEqual(await ProjectDeliverable.count({ where: { taskId: codingTask.id } }), 0);
    record('Task Reference Materials: Never satisfy submission or approval evidence');

    // --- Daily Scrum ---
    const scrumDate = '2026-12-24';
    const scrumCreate = await request(port, 'POST', '/workspace/work/scrum', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({
        _csrf: intASess.csrf,
        projectId: String(projA.id),
        teamId: String(teamA.id),
        sprintId: String(sprintA.id),
        linkedTaskId: String(codingTask.id),
        scrumDate,
        yesterday: 'Initial setup done',
        today: 'Working on API endpoints',
        blockers: '',
      }).toString(),
    });
    assert.strictEqual(scrumCreate.status, 302);
    // Edit same day / project / team / sprint -> updates existing row (no duplicate)
    await request(port, 'POST', '/workspace/work/scrum', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({
        _csrf: intASess.csrf,
        projectId: String(projA.id),
        teamId: String(teamA.id),
        sprintId: String(sprintA.id),
        linkedTaskId: String(codingTask.id),
        scrumDate,
        yesterday: 'Initial setup done',
        today: 'Completed API endpoints',
        blockers: 'Waiting on review',
      }).toString(),
    });
    const scrumCount = await DailyScrumUpdate.count({ where: { userId: intA.id, projectId: projA.id, teamId: teamA.id, sprintId: sprintA.id, scrumDate } });
    assert.strictEqual(scrumCount, 1, 'Daily Scrum must update existing record without duplicating');
    const scrumRow = await DailyScrumUpdate.findOne({ where: { userId: intA.id, projectId: projA.id, teamId: teamA.id, sprintId: sprintA.id, scrumDate } });
    assert.strictEqual(scrumRow.today, 'Completed API endpoints');
    // DB unique constraint rejects raw duplicate insert
    let dupThrew = false;
    try {
      await DailyScrumUpdate.create({
        userId: intA.id, projectId: projA.id, teamId: teamA.id, sprintId: sprintA.id, scrumDate,
        yesterday: 'Dup', today: 'Dup',
      });
    } catch (err) {
      dupThrew = err.name === 'SequelizeUniqueConstraintError';
    }
    assert.strictEqual(dupThrew, true, 'DB unique key must reject duplicate scrum update');
    record('Daily Scrum: Own creation, edit upsert, and DB duplicate prevention');

    // Team isolation, TL appointed-team visibility, PM assigned-project visibility
    const intBScrumPage = await request(port, 'GET', `/workspace/work/scrum?date=${scrumDate}`, { headers: { Cookie: intBSess.cookie } });
    assert.strictEqual(intBScrumPage.status, 200);
    assert(!intBScrumPage.body.includes('Completed API endpoints'), 'Team B member must NOT see Team A scrum update');
    const tlAScrumPage = await request(port, 'GET', `/workspace/work/scrum?date=${scrumDate}`, { headers: { Cookie: tlASess.cookie } });
    assert(tlAScrumPage.body.includes('Completed API endpoints'), 'Team Lead must see appointed Team scrum update');
    const pmAScrumPage = await request(port, 'GET', `/workspace/work/scrum?date=${scrumDate}`, { headers: { Cookie: pmASess.cookie } });
    assert(pmAScrumPage.body.includes('Completed API endpoints'), 'PM must see assigned project scrum update');
    record('Daily Scrum: Team isolation, TL appointed-team, and PM project visibility');

    // Invalid linked task (belongs to projB, submitted against projA) rejected
    const invalidLinkRes = await request(port, 'POST', '/workspace/work/scrum', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({
        _csrf: intASess.csrf,
        projectId: String(projA.id),
        teamId: String(teamA.id),
        sprintId: String(sprintA.id),
        linkedTaskId: String(otherProjTask.id),
        scrumDate: '2026-12-25',
        yesterday: 'Bad link',
        today: 'Bad link',
      }).toString(),
    });
    assert(invalidLinkRes.status === 302 && invalidLinkRes.headers.location.includes('error='), 'Invalid linked task from another project must be rejected');
    assert.strictEqual(await DailyScrumUpdate.count({ where: { userId: intA.id, scrumDate: '2026-12-25' } }), 0);
    record('Daily Scrum: Invalid cross-project linked task rejected');

    // --- Task Submission Validation ---
    // Empty / notes-only rejected
    const notesOnly = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({ _csrf: intASess.csrf, submissionNotes: 'Done, trust me!' }).toString(),
    });
    assert.strictEqual(notesOnly.status, 400, 'Notes-only submission must be rejected');
    // No Attachment Required bypass absent from task-detail.ejs
    const taskDetailEjs = fs.readFileSync(path.join(__dirname, '..', 'views', 'work', 'task-detail.ejs'), 'utf8');
    assert(!taskDetailEjs.includes('No Attachment Required'), 'No Attachment Required bypass must be absent');
    // Coding task requires valid PR/GitHub evidence
    const badCoding = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({ _csrf: intASess.csrf, submissionUrl: 'https://example.test/not-github' }).toString(),
    });
    assert.strictEqual(badCoding.status, 400, 'Coding task must reject non-GitHub submission');
    // Doc task requires file evidence (link-only rejected)
    const linkOnlyDoc = await request(port, 'POST', `/workspace/work/tasks/${docTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empASess.cookie },
      body: new URLSearchParams({ _csrf: empASess.csrf, githubRepoUrl: 'https://github.com/jdsolutions/docs', prUrl: 'https://github.com/jdsolutions/docs/pull/1' }).toString(),
    });
    assert.strictEqual(linkOnlyDoc.status, 400, 'Document task must require file evidence');
    record('Task Submission: Coding PR, Document file, empty rejection, and bypass removal');

    // Valid coding submission succeeds
    const validCodingSub = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({
        _csrf: intASess.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/sec-test',
        prUrl: 'https://github.com/jdsolutions/sec-test/pull/77',
        submissionNotes: 'Ready for review',
      }).toString(),
    });
    assert.strictEqual(validCodingSub.status, 302);
    await codingTask.reload();
    assert.strictEqual(codingTask.status, 'Under Review');

    // --- Team Lead Permissions ---
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, status: 'Approved' }).toString(),
    })).status, 403, 'Team Lead must receive 403 on approving another member task');
    assert.strictEqual((await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, status: 'Revision Required', reviewFeedback: 'Nope' }).toString(),
    })).status, 403, 'Team Lead must receive 403 on formal revision of another member task');
    assert.strictEqual((await request(port, 'POST', '/workspace/work/sprints', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, projectId: String(projA.id), name: 'Unauthorized Sprint' }).toString(),
    })).status, 403, 'Team Lead must receive 403 on sprint creation');
    assert.strictEqual((await request(port, 'POST', `/workspace/work/sprints/${sprintA.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, status: 'Completed' }).toString(),
    })).status, 403, 'Team Lead must receive 403 on sprint status updates');
    // Own assigned task retains normal Employee permissions
    const tlOwnStart = await request(port, 'POST', `/workspace/work/tasks/${tlOwnTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, status: 'In Progress' }).toString(),
    });
    assert.strictEqual(tlOwnStart.status, 302, 'Team Lead must retain Employee permissions on own assigned task');
    await tlOwnTask.reload();
    assert.strictEqual(tlOwnTask.status, 'In Progress');
    record('Team Lead: 403 on other-member write/review/approval & sprints; retains own-task Employee rights');

    // =========================================================================
    // PHASE 4 — DELIVERABLE STATUS SYNCHRONIZATION & TRANSACTIONALITY
    // =========================================================================
    console.log('\n--- Phase 4: Deliverable Status Synchronization ---');

    // 1. Revision Required syncs linked ProjectDeliverable
    const revRes = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, status: 'Revision Required', reviewFeedback: 'Fix edge case test' }).toString(),
    });
    assert.strictEqual(revRes.status, 302);
    let deliv = await ProjectDeliverable.findOne({ where: { taskId: codingTask.id } });
    assert.strictEqual(deliv.status, 'Revision Required', 'Deliverable must sync to Revision Required');
    assert.strictEqual(Number(deliv.reviewedBy), Number(pmA.id));
    assert(deliv.reviewedAt, 'reviewedAt must be set');
    assert.strictEqual(deliv.reviewNote, 'Fix edge case test');
    record('Deliverable sync: Revision Required updates status, reviewer, timestamp & note');

    // Resubmit & Approve -> Deliverable syncs to Approved
    await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intASess.cookie },
      body: new URLSearchParams({
        _csrf: intASess.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/sec-test',
        prUrl: 'https://github.com/jdsolutions/sec-test/pull/78',
      }).toString(),
    });
    const appRes = await request(port, 'POST', `/workspace/work/tasks/${codingTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, status: 'Approved', reviewFeedback: 'LGTM' }).toString(),
    });
    assert.strictEqual(appRes.status, 302);
    const allCodingDelivs = await ProjectDeliverable.findAll({ where: { taskId: codingTask.id } });
    assert(allCodingDelivs.length >= 2 && allCodingDelivs.every((d) => d.status === 'Approved'), 'All pending deliverables for task must sync to Approved');
    record('Deliverable sync: Approved updates all linked pending deliverables to Approved');

    // 2. Document upload + Completed transition syncs deliverable to Approved
    const docBoundary = `----SecDoc${suffix}`;
    const docSub = await request(port, 'POST', `/workspace/work/tasks/${docTask.id}/submit?_csrf=${empASess.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${docBoundary}`, Cookie: empASess.cookie },
      body: makeMultipart(docBoundary, { submissionNotes: 'Final PDF' }, 'deliverableFile', 'final_doc.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n%%EOF\n')),
    });
    assert.strictEqual(docSub.status, 302);
    const compRes = await request(port, 'POST', `/workspace/work/tasks/${docTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, status: 'Completed', reviewFeedback: 'Published' }).toString(),
    });
    assert.strictEqual(compRes.status, 302);
    const docDeliv = await ProjectDeliverable.findOne({ where: { taskId: docTask.id } });
    assert.strictEqual(docDeliv.status, 'Approved', 'Completed task must sync linked deliverable to Approved');
    await projDoc.reload();
    assert.strictEqual(projDoc.status, 'Completed', 'Project must auto-complete once task & deliverable are approved');
    record('Deliverable sync: Completed updates deliverable to Approved and auto-completes project');

    // 3. Transactional consistency check (forced failure inside transaction rolls back both task & deliverable)
    const origTaskUpdate = Task.prototype.update;
    await tlOwnTask.reload();
    await request(port, 'POST', `/workspace/work/tasks/${tlOwnTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({
        _csrf: tlASess.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/sec-test',
        prUrl: 'https://github.com/jdsolutions/sec-test/pull/99',
      }).toString(),
    });
    const origDelivUpdate = ProjectDeliverable.update;
    ProjectDeliverable.update = async () => { throw new Error('Simulated deliverable sync failure'); };
    let failRes;
    try {
      failRes = await request(port, 'POST', `/workspace/work/tasks/${tlOwnTask.id}/status`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
        body: new URLSearchParams({ _csrf: pmASess.csrf, status: 'Approved', reviewFeedback: 'Should rollback' }).toString(),
      });
    } finally {
      ProjectDeliverable.update = origDelivUpdate;
      Task.prototype.update = origTaskUpdate;
    }
    assert.strictEqual(failRes.status, 500, 'Simulated DB failure must fail request cleanly');
    await tlOwnTask.reload();
    const tlDeliv = await ProjectDeliverable.findOne({ where: { taskId: tlOwnTask.id } });
    assert.strictEqual(tlOwnTask.status, 'Under Review', 'Task status must roll back when deliverable update fails');
    assert.strictEqual(tlDeliv.status, 'Submitted', 'Deliverable status must remain unchanged on rollback');
    record('Transactional consistency: Simulated deliverable failure rolls back Task & Deliverable cleanly');

    // =========================================================================
    // PHASE 5 — DELIVERABLES UI & BACKEND RBAC (DHANU / TEAM LEAD REGRESSION)
    // =========================================================================
    console.log('\n--- Phase 5: Deliverables UI & Backend RBAC ---');
    const hr = await ensureUser(`sec_hr_${suffix}`, 'Sec HR User', 'hr', { employee: true });
    const hrSess = await login(port, hr.username, pw);

    // Employee, Intern, and Team Lead (holding active Team A appointment) must NEVER see Approve/Revision buttons
    for (const [label, sess] of [['Employee', empASess], ['Intern', intASess], ['Team Lead', tlASess]]) {
      const page = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: sess.cookie } });
      assert.strictEqual(page.status, 200, `${label} must be able to view authorized deliverables`);
      assert(!page.body.includes('/review"'), `${label} must NEVER see deliverable review form action`);
      assert(!page.body.includes('value="Approved"'), `${label} must NEVER see Approve button on /work/deliverables`);
      assert(!page.body.includes('value="Revision Required"'), `${label} must NEVER see Revision button on /work/deliverables`);
    }
    record('Deliverables UI: Employee, Intern, and Team Lead never see Approve/Revision controls');

    // HR must receive 403 on restricted /work/deliverables
    const hrDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(hrDelivPage.status, 403, 'Pure HR must receive 403 on /work/deliverables');
    record('Deliverables RBAC: Pure HR denied 403 on /work/deliverables');

    // Direct POST /work/deliverables/:id/review blocked with 403 for Employee, Intern, Team Lead, HR
    for (const [label, sess] of [['Employee', empASess], ['Intern', intASess], ['Team Lead', tlASess], ['HR', hrSess]]) {
      const postRev = await request(port, 'POST', `/workspace/work/deliverables/${tlDeliv.id}/review`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sess.cookie },
        body: new URLSearchParams({ _csrf: sess.csrf, status: 'Approved' }).toString(),
      });
      assert.strictEqual(postRev.status, 403, `${label} direct POST deliverable review must return 403`);
    }
    record('Deliverables RBAC: Direct POST review blocked (403) for Employee, Intern, Team Lead, and HR');

    // Team Lead direct POST /work/teams/:id/members blocked with 403
    const tlAddMem = await request(port, 'POST', `/workspace/work/teams/${teamA.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tlASess.cookie },
      body: new URLSearchParams({ _csrf: tlASess.csrf, userId: String(outsider.id) }).toString(),
    });
    assert.strictEqual(tlAddMem.status, 403, 'Team Lead must receive 403 on POST /work/teams/:id/members');
    record('Team RBAC: Team Lead blocked (403) from mutating team membership');

    // Self-approval blocked for PM & Super Admin (UI hides button on own row + backend returns 403)
    const pmOwnDeliv = await ProjectDeliverable.create({
      projectId: projA.id,
      submittedBy: pmA.id,
      title: `PM Own Deliverable ${suffix}`,
      deliverableType: 'GitHub Link',
      externalUrl: 'https://github.com/jdsolutions/pm-own/pull/1',
      status: 'Submitted',
    });
    const pmDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: pmASess.cookie } });
    assert.strictEqual(pmDelivPage.status, 200);
    assert(pmDelivPage.body.includes(`/work/deliverables/${tlDeliv.id}/review`), 'Assigned PM must see review action for team member deliverable');
    assert(!pmDelivPage.body.includes(`/work/deliverables/${pmOwnDeliv.id}/review`), 'Assigned PM must NOT see review action for own deliverable');
    assert.strictEqual((await request(port, 'POST', `/workspace/work/deliverables/${pmOwnDeliv.id}/review`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, status: 'Approved' }).toString(),
    })).status, 403, 'PM must receive 403 on self-approving own deliverable');
    assert.strictEqual((await request(port, 'POST', `/workspace/work/deliverables/${pmOwnDeliv.id}/review`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, status: 'Approved' }).toString(),
    })).status, 302, 'Super Admin must retain independent review authority for PM deliverable');
    record('Deliverables RBAC: PM self-approval blocked (UI & 403); SA independent review succeeds');

    // =========================================================================
    // PHASE 6 — CONTEXTUAL ROLE BADGES, CREATABLE PROJECTS & PM HANDOVER
    // =========================================================================
    console.log('\n--- Phase 6: Contextual Role Badges, creatableProjects & PM Handover ---');
    const { AuditLog } = require('../models');

    // Give pmB a Team Lead appointment on projA (which pmA owns) — mirrors dhanu on Project 233
    const teamPmBLead = await Team.create({
      teamCode: `SEC-TPMB-${suffix}`,
      name: `Sec PMB Led Team ${suffix}`,
      projectId: projA.id,
      teamLeadId: pmB.id,
      status: 'active',
    });
    await ProjectMember.findOrCreate({
      where: { projectId: projA.id, userId: pmB.id },
      defaults: { roleInProject: 'Team Lead' },
    });

    // 1. Contextual badges on Project Detail & Task Detail
    const pmBOnProjA = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: pmBSess.cookie } });
    assert.strictEqual(pmBOnProjA.status, 200);
    assert(pmBOnProjA.body.includes('Team Lead — Appointed Team'), 'Global PM appointed as Team Lead must display Team Lead — Appointed Team badge');
    assert(!pmBOnProjA.body.includes('Project Manager — Assigned Project'), 'Non-owner PM must NOT display Project Manager — Assigned Project badge');
    const pmAOnProjA = await request(port, 'GET', `/workspace/projects/${projA.id}`, { headers: { Cookie: pmASess.cookie } });
    assert(pmAOnProjA.body.includes('Project Manager — Assigned Project'), 'Assigned PM must display Project Manager — Assigned Project badge');
    record('Contextual Role Badges: Distinguishes Assigned PM vs Team Lead — Appointed Team');

    // 2. Project Handover Completeness shows "Not documented" for missing fields
    assert(pmAOnProjA.body.includes('Not documented'), 'Project Detail must explicitly display Not documented for missing handover fields');
    record('Project Handover Completeness: Missing fields display Not documented');

    // 3. creatableProjects restricts Task & Sprint dropdowns + direct POST returns 403
    const pmBTasksPage = await request(port, 'GET', '/workspace/work/tasks', { headers: { Cookie: pmBSess.cookie } });
    assert.strictEqual(pmBTasksPage.status, 200);
    assert(!pmBTasksPage.body.includes(`<option value="${projA.id}">`), 'creatableProjects must exclude non-owned projA from pmB Create Task dropdown');
    assert.strictEqual((await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmBSess.cookie },
      body: new URLSearchParams({ _csrf: pmBSess.csrf, projectId: String(projA.id), title: 'Unauthorized PMB Task' }).toString(),
    })).status, 403, 'Non-owner PM direct POST /work/tasks must return 403');
    const pmBSprintsPage = await request(port, 'GET', '/workspace/work/sprints', { headers: { Cookie: pmBSess.cookie } });
    assert.strictEqual(pmBSprintsPage.status, 200);
    assert(!pmBSprintsPage.body.includes(`<option value="${projA.id}">`), 'creatableProjects must exclude non-owned projA from pmB Create Sprint dropdown');
    assert.strictEqual((await request(port, 'POST', '/workspace/work/sprints', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmBSess.cookie },
      body: new URLSearchParams({ _csrf: pmBSess.csrf, projectId: String(projA.id), name: 'Unauth Sprint', startDate: '2026-12-01', endDate: '2026-12-15' }).toString(),
    })).status, 403, 'Non-owner PM direct POST /work/sprints must return 403');
    record('creatableProjects: Non-owner PM excluded from Task/Sprint dropdowns and blocked (403) on POST');

    // 4. Invalid PM handover rejected (non-PM empA)
    const badHandover = await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, actionType: 'update', projectManagerId: String(empA.id) }).toString(),
    });
    assert(badHandover.status === 302 && badHandover.headers.location.includes('error='), 'Assigning non-PM user must be rejected');
    await projA.reload();
    assert.strictEqual(Number(projA.projectManagerId), Number(pmA.id), 'Failed handover must not change projectManagerId');

    // 5. Valid transactional PM handover (pmA -> pmB) by Super Admin
    const goodHandover = await request(port, 'POST', `/workspace/admin/projects/${projA.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, actionType: 'update', projectManagerId: String(pmB.id), reason: 'Approved ownership handover' }).toString(),
    });
    assert.strictEqual(goodHandover.status, 302);
    await projA.reload();
    assert.strictEqual(Number(projA.projectManagerId), Number(pmB.id), 'Project ownership must transfer to pmB');
    const oldPmMem = await ProjectMember.findOne({ where: { projectId: projA.id, userId: pmA.id } });
    const newPmMem = await ProjectMember.findOne({ where: { projectId: projA.id, userId: pmB.id } });
    assert.strictEqual(oldPmMem, null, 'Outgoing PM active ProjectMember row must be removed to revoke project access immediately');
    assert.strictEqual(newPmMem.roleInProject, 'Project Manager', 'Incoming PM membership must update to Project Manager');
    const handoverAudit = await AuditLog.findOne({ where: { action: 'PROJECT_PM_HANDOVER', targetType: 'project', targetId: String(projA.id) } });
    assert(handoverAudit, 'PROJECT_PM_HANDOVER audit log must be recorded');
    // Outgoing pmA immediately loses task creation (403); incoming pmB immediately gains it (302)
    assert.strictEqual((await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmASess.cookie },
      body: new URLSearchParams({ _csrf: pmASess.csrf, projectId: String(projA.id), title: 'Outgoing PM blocked' }).toString(),
    })).status, 403, 'Outgoing PM must immediately receive 403 on task creation');
    assert.strictEqual((await request(port, 'POST', '/workspace/work/tasks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmBSess.cookie },
      body: new URLSearchParams({ _csrf: pmBSess.csrf, projectId: String(projA.id), title: 'Incoming PM allowed' }).toString(),
    })).status, 302, 'Incoming PM must immediately create tasks on handed-over project');
    // Clean up temporary teamPmBLead
    await teamPmBLead.destroy().catch(() => {});
    record('PM Handover: Rejects non-PM; valid handover updates labels, audits PROJECT_PM_HANDOVER & swaps authority');

    // Clean up uploaded test files
    if (refRow && refRow.storageKey) fs.unlink(path.join(DELIVERABLE_DIR, path.basename(refRow.storageKey)), () => {});
    if (docDeliv && docDeliv.storageKey) fs.unlink(path.join(DELIVERABLE_DIR, path.basename(docDeliv.storageKey)), () => {});

    console.log(`\nALL ${results.length} SECURITY & FEATURE REGRESSION TESTS PASSED ON ${activeDb}`);
  } finally {
    server.close();
    await sequelize.close();
  }
}

run().catch((err) => {
  console.error('SECURITY & FEATURE TEST FAILED:', err);
  process.exit(1);
});
