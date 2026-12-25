require('dotenv').config();
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Intern,
  Employee,
  Project,
  ProjectMember,
  Task,
  AttendanceLog,
  Meeting,
  MeetingParticipant,
  MeetingMinute,
  MeetingDecision,
  MeetingActionItem,
  Notification,
  LoginHistory,
  AuditLog,
} = require('../models');
const { hashPassword } = require('../services/passwordService');

const request = (port, method, urlPath, { headers = {}, body = '' } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
    let data = '';
    res.on('data', (c) => { data += c; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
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
  const passHash = await hashPassword('M2TestPass!2026');
  const suffix = Date.now().toString().slice(-5);

  const mkUser = async (slug, name, unameSlug = slug) => {
    const u = await User.create({
      username: `m2_${unameSlug}_${suffix}`,
      email: `m2_${unameSlug}_${suffix}@example.test`,
      fullName: name,
      passwordHash: passHash,
      status: 'active',
    });
    await UserRole.create({ userId: u.id, roleId: roleMap.get(slug).id });
    return u;
  };

  const saUser = await mkUser('super_admin', 'M2 SA');
  const hrUser = await mkUser('hr', 'M2 HR');
  const pmUser = await mkUser('project_manager', 'M2 PM');
  const tlUser = await mkUser('team_lead', 'M2 TL');
  const mentorUser = await mkUser('mentor', 'M2 Mentor');
  const empMentorUser = await mkUser('employee', 'M2 Emp Mentor', 'emp_mentor');
  await UserRole.create({ userId: empMentorUser.id, roleId: roleMap.get('mentor').id });
  const internUser = await mkUser('intern', 'M2 Intern');
  const empUser = await mkUser('employee', 'M2 Employee');

  const internProfile = await Intern.create({
    userId: internUser.id,
    internCode: `JDS-INT-2099-${suffix.slice(-4)}`,
    mentorUserId: mentorUser.id,
    phone: '9876543210',
    joiningDate: '2026-12-01',
    completionStatus: 'active',
    approvalStatus: 'approved',
  });
  const empProfile = await Employee.create({
    userId: empUser.id,
    employeeCode: `JDS-EMP-2099-${suffix.slice(-4)}`,
    designation: 'Software Engineer',
    joiningDate: '2026-12-01',
    employmentStatus: 'active',
    approvalStatus: 'approved',
  });
  const empMentorProfile = await Employee.create({
    userId: empMentorUser.id,
    employeeCode: `JDS-EMP-M2M-${suffix.slice(-4)}`,
    designation: 'Senior Engineer',
    joiningDate: '2026-12-01',
    employmentStatus: 'active',
    approvalStatus: 'approved',
  });
  const prj = await Project.create({
    projectCode: `JDS-PRJ-M2-${suffix.slice(-3)}`,
    name: `M2 Project ${suffix}`,
    projectManagerId: pmUser.id,
    teamLeadId: tlUser.id,
    status: 'In Progress',
  });
  await ProjectMember.create({ projectId: prj.id, userId: empUser.id, memberRole: 'Developer' });

  const allUserIds = [saUser.id, hrUser.id, pmUser.id, tlUser.id, mentorUser.id, empMentorUser.id, internUser.id, empUser.id];
  const createdMeetingIds = [];
  const createdTaskIds = [];

  const port = 3088;
  const child = spawn('node', ['app.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });

  const cleanup = async () => {
    child.kill();
    if (createdMeetingIds.length) {
      await MeetingActionItem.destroy({ where: { meetingId: createdMeetingIds } });
      await MeetingDecision.destroy({ where: { meetingId: createdMeetingIds } });
      await MeetingMinute.destroy({ where: { meetingId: createdMeetingIds } });
      await MeetingParticipant.destroy({ where: { meetingId: createdMeetingIds } });
      await Meeting.destroy({ where: { id: createdMeetingIds } });
    }
    if (createdTaskIds.length) await Task.destroy({ where: { id: createdTaskIds } });
    await ProjectMember.destroy({ where: { projectId: prj.id } });
    await Project.destroy({ where: { id: prj.id } });
    await Intern.destroy({ where: { id: internProfile.id } });
    await Employee.destroy({ where: { id: [empProfile.id, empMentorProfile.id] } });
    await AttendanceLog.destroy({ where: { userId: allUserIds } });
    await Notification.destroy({ where: { userId: allUserIds } });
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
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent('M2TestPass!2026')}`,
    });
    const nextCookie = extractCookie(res.headers['set-cookie']) || cookie;
    const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: nextCookie } });
    return { cookie: nextCookie, csrf: extractCsrf(dash.body) || csrf, dashBody: dash.body, dashStatus: dash.status, loginStatus: res.status, loginBody: res.body };
  };

  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Startup timeout')), 20000);
      child.stdout.on('data', (d) => { if (/listening on port/i.test(d.toString())) { clearTimeout(t); setTimeout(resolve, 1000); } });
    });

    // 1. Final 5-Dashboard Architecture + Legacy Mentor Discontinuation + Universal My Day
    const sa = await loginAs(saUser.username);
    const hr = await loginAs(hrUser.username);
    const pm = await loginAs(pmUser.username);
    const tl = await loginAs(tlUser.username);
    const mentorAttempt = await loginAs(mentorUser.username);
    const empMentor = await loginAs(empMentorUser.username);
    const intern = await loginAs(internUser.username);
    const emp = await loginAs(empUser.username);

    assert(sa.dashStatus === 200 && sa.dashBody.includes('Company Owner Control Room'), 'Super Admin dashboard must render SA panel');
    assert(hr.dashStatus === 200 && hr.dashBody.includes('HR Operations &amp; Recruitment Pipeline'), 'HR dashboard must render HR panel');
    assert(pm.dashStatus === 200 && pm.dashBody.includes('Managed Projects &amp; Leave Impact'), 'PM dashboard must render PM panel');
    assert(tl.dashStatus === 200 && !tl.dashBody.includes('Sprint &amp; Team Execution') && tl.dashBody.includes('My Day &mdash;'), 'Legacy team_lead role must route to unified Employee/Intern dashboard, not standalone dashboard');
    assert(!mentorAttempt.dashBody.includes('Mentorship &amp; Learning Workspace') && !mentorAttempt.dashBody.includes('Assigned Interns'), 'Mentor-only account must NOT access an independent Mentor Dashboard');
    assert.strictEqual(mentorAttempt.loginStatus, 403, 'Mentor-only account must receive 403 on Workspace login');
    assert(mentorAttempt.loginBody.includes('Standalone Mentor accounts are no longer supported'), 'Mentor-only login must show safe discontinued message');
    assert.strictEqual(mentorAttempt.dashStatus, 302, 'Mentor-only account must not establish a dashboard session');
    assert(empMentor.dashStatus === 200 && empMentor.dashBody.includes(empMentorProfile.employeeCode) && !empMentor.dashBody.includes('Assigned Interns'), 'Employee + legacy Mentor account must receive Employee Dashboard without Mentor sidebar');
    const empMentorHrInterns = await request(port, 'GET', '/workspace/hr/interns', { headers: { Cookie: empMentor.cookie } });
    assert.strictEqual(empMentorHrInterns.status, 403, 'Employee + legacy Mentor account must NOT access /hr/interns');
    assert(intern.dashStatus === 200 && intern.dashBody.includes(internProfile.internCode), 'Intern dashboard must render Intern ID');
    assert(emp.dashStatus === 200 && emp.dashBody.includes(empProfile.employeeCode), 'Employee dashboard must render Employee ID');
    assert(emp.dashBody.includes('My Day &mdash;'), 'Universal My Day must render on dashboards');

    // 2. Meeting Authorization & Lifecycle
    const internCreateMtg = await request(port, 'POST', '/workspace/meetings', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intern.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${intern.csrf}&title=Unauthorized&scopeType=company&scheduledStart=2026-12-15T10:00&scheduledEnd=2026-12-15T11:00`,
    });
    assert.strictEqual(internCreateMtg.status, 403, 'Intern must not schedule meetings');

    const empMentorCreateMtg = await request(port, 'POST', '/workspace/meetings', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empMentor.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${empMentor.csrf}&title=Wrong+Target&scopeType=mentor_intern&scheduledStart=2026-12-15T10:00&scheduledEnd=2026-12-15T11:00&participantIds=${internUser.id}`,
    });
    assert.strictEqual(empMentorCreateMtg.status, 403, 'Employee + legacy Mentor must not schedule Mentor-only meetings');

    await request(port, 'POST', '/workspace/meetings', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&title=M2+Project+Sync&scopeType=project&projectId=${prj.id}&scheduledStart=2026-12-15T10:00&scheduledEnd=2026-12-15T11:00&participantIds=${empUser.id}`,
    });
    const mtg = await Meeting.findOne({ where: { organizerUserId: pmUser.id, title: 'M2 Project Sync' } });
    assert(mtg, 'PM must be able to create project meeting');
    createdMeetingIds.push(mtg.id);

    // RSVP & Meeting Attendance (isolated from attendance_logs)
    await request(port, 'POST', `/workspace/meetings/${mtg.id}/rsvp`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&rsvpStatus=Accepted`,
    });
    const empPart = await MeetingParticipant.findOne({ where: { meetingId: mtg.id, userId: empUser.id } });
    assert.strictEqual(empPart.rsvpStatus, 'Accepted');

    await request(port, 'POST', `/workspace/meetings/${mtg.id}/attendance`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&participantId=${empPart.id}&attendanceStatus=Present`,
    });
    await empPart.reload();
    assert.strictEqual(empPart.attendanceStatus, 'Present');
    const empAttLogCount = await AttendanceLog.count({ where: { userId: empUser.id } });
    assert.strictEqual(empAttLogCount, 0, 'Meeting attendance must NEVER alter employee attendance_logs');

    // 3. Versioned Minutes + Immutability
    await request(port, 'POST', `/workspace/meetings/${mtg.id}/minutes`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&discussionNotes=Initial+sprint+review`,
    });
    const min1 = await MeetingMinute.findOne({ where: { meetingId: mtg.id, versionNumber: 1 } });
    assert(min1, 'Minutes v1 must be created');

    await request(port, 'POST', `/workspace/meetings/${mtg.id}/minutes/${min1.id}/finalize`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}`,
    });
    const editFinalizedRes = await request(port, 'POST', `/workspace/meetings/${mtg.id}/minutes`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&minuteId=${min1.id}&discussionNotes=Tampered`,
    });
    assert.strictEqual(editFinalizedRes.status, 409, 'Finalized minutes must be immutable (409)');

    // 4. Decision Register & Superseding
    await request(port, 'POST', `/workspace/meetings/${mtg.id}/decisions`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&title=Use+REST&decisionText=REST+for+v1&ownerUserId=${pmUser.id}`,
    });
    const dec1 = await MeetingDecision.findOne({ where: { meetingId: mtg.id, title: 'Use REST' } });
    await request(port, 'POST', `/workspace/meetings/${mtg.id}/decisions`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&title=Use+REST+v2&decisionText=Updated+spec&ownerUserId=${pmUser.id}&supersedeDecisionId=${dec1.id}`,
    });
    await dec1.reload();
    assert.strictEqual(dec1.status, 'Superseded');
    const decPage = await request(port, 'GET', '/workspace/decisions?q=REST', { headers: { Cookie: emp.cookie } });
    assert.strictEqual(decPage.status, 200);
    assert(decPage.body.includes(dec1.decisionCode));

    // 5. Idempotent Action Item -> Task Conversion
    await request(port, 'POST', `/workspace/meetings/${mtg.id}/action-items`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&title=Deploy+API&assigneeUserId=${empUser.id}&projectId=${prj.id}`,
    });
    const ai = await MeetingActionItem.findOne({ where: { meetingId: mtg.id, title: 'Deploy API' } });
    await Promise.all([
      request(port, 'POST', `/workspace/meetings/${mtg.id}/action-items/${ai.id}/convert-task`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${pm.csrf}`,
      }),
      request(port, 'POST', `/workspace/meetings/${mtg.id}/action-items/${ai.id}/convert-task`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${pm.csrf}`,
      }),
    ]);
    await ai.reload();
    assert(ai.linkedTaskId, 'Action item must link to created task');
    createdTaskIds.push(ai.linkedTaskId);
    const matchingTasks = await Task.count({ where: { projectId: prj.id, title: 'Deploy API' } });
    assert.strictEqual(matchingTasks, 1, 'Concurrent action item conversion must be idempotent (1 task only)');

    // 6. Scoped Direct Notifications & Deduplication
    const pmDirectOk = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&recipientUserId=${empUser.id}&title=Review+Feedback&message=Great+progress&priority=Important&dedupeKey=m2_dedupe_${suffix}`,
    });
    assert.strictEqual(pmDirectOk.status, 302);
    await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&recipientUserId=${empUser.id}&title=Review+Feedback&message=Great+progress&priority=Important&dedupeKey=m2_dedupe_${suffix}`,
    });
    const dedupedCount = await Notification.count({ where: { userId: empUser.id, dedupeKey: `m2_dedupe_${suffix}` } });
    assert.strictEqual(dedupedCount, 1, 'Notification deduplication must prevent duplicate rows');

    const pmOutOfScope = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&recipientUserId=${internUser.id}&title=Hi&message=Out+of+scope`,
    });
    assert.strictEqual(pmOutOfScope.status, 403, 'PM must receive 403 when notifying outside assigned project members');

    const empMentorDirectBlocked = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empMentor.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${empMentor.csrf}&recipientUserId=${internUser.id}&title=Hi&message=Denied`,
    });
    assert.strictEqual(empMentorDirectBlocked.status, 403, 'Employee + legacy Mentor must receive 403 on direct notifications');

    const internDirectBlocked = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intern.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${intern.csrf}&recipientUserId=${empUser.id}&title=Hi&message=Denied`,
    });
    assert.strictEqual(internDirectBlocked.status, 403, 'Intern must receive 403 on direct notifications');

    console.log('ALL MILESTONE 2 ACCEPTANCE TESTS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('MILESTONE 2 TEST FAILED:', err);
  process.exit(1);
});
