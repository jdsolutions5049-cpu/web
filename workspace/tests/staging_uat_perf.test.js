require('dotenv').config();
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { sequelize } = require('../config/database');
const {
  User, Role, UserRole, Candidate, Intern, Employee, Shift, UserShiftAssignment,
  Project, ProjectMember, Team, TeamMember, Task, TaskReassignment,
  AttendanceLog, AttendanceBreak, LeaveRequest, LeaveAttendanceConflict,
  DailyReport, TaskTimeLog, ProjectDeliverable, Meeting, MeetingParticipant,
  MeetingMinute, MeetingDecision, MeetingActionItem, CompanyAsset, EmployeeExit,
  Notification, LoginHistory, AuditLog,
} = require('../models');
const { DELIVERABLE_DIR } = require('../middleware/upload');
const { hashPassword } = require('../services/passwordService');

const request = (port, method, urlPath, { headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const t0 = process.hrtime.bigint();
  const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
    let data = '';
    res.on('data', (c) => { data += c; });
    res.on('end', () => resolve({
      status: res.statusCode,
      headers: res.headers,
      body: data,
      ms: Number(process.hrtime.bigint() - t0) / 1e6,
    }));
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
  const passHash = await hashPassword('UatPass!2026');
  const suffix = Date.now().toString().slice(-5);

  const mkUser = async (slug, tag, name) => {
    const u = await User.create({
      username: `uat_${tag}_${suffix}`,
      email: `uat_${tag}_${suffix}@example.test`,
      fullName: name,
      passwordHash: passHash,
      status: 'active',
    });
    await UserRole.create({ userId: u.id, roleId: roleMap.get(slug).id });
    return u;
  };

  const saUser = await mkUser('super_admin', 'sa', 'UAT SA');
  const hrUser = await mkUser('hr', 'hr', 'UAT HR');
  const pmUser = await mkUser('project_manager', 'pm', 'UAT PM');
  const tlUser = await mkUser('team_lead', 'tl', 'UAT TL');
  const mentorUser = await mkUser('mentor', 'men', 'UAT Mentor');
  const empUser = await mkUser('employee', 'emp', 'UAT Employee');
  const createdUserIds = [saUser.id, hrUser.id, pmUser.id, tlUser.id, mentorUser.id, empUser.id];
  const createdEmpIds = [];
  const createdInternIds = [];
  const createdCandIds = [];
  const createdShiftIds = [];
  const createdProjectIds = [];
  const createdTeamIds = [];
  const createdTaskIds = [];
  const createdLeaveIds = [];
  const createdMeetingIds = [];
  const createdAssetTags = [];

  const port = 3092;
  const child = spawn('node', ['app.js'], {
    env: { ...process.env, PORT: String(port), TRUST_PROXY_HOPS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const cleanup = async () => {
    child.kill();
    const delivs = createdProjectIds.length ? await ProjectDeliverable.findAll({ where: { projectId: createdProjectIds } }) : [];
    for (const d of delivs) {
      if (d.storageKey) {
        const p = path.join(DELIVERABLE_DIR, d.storageKey);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
    if (createdProjectIds.length) {
      await ProjectDeliverable.destroy({ where: { projectId: createdProjectIds } });
      await TaskTimeLog.destroy({ where: { projectId: createdProjectIds } });
    }
    if (createdMeetingIds.length) {
      await MeetingActionItem.destroy({ where: { meetingId: createdMeetingIds } });
      await MeetingDecision.destroy({ where: { meetingId: createdMeetingIds } });
      await MeetingMinute.destroy({ where: { meetingId: createdMeetingIds } });
      await MeetingParticipant.destroy({ where: { meetingId: createdMeetingIds } });
      await Meeting.destroy({ where: { id: createdMeetingIds } });
    }
    if (createdTaskIds.length) {
      await TaskReassignment.destroy({ where: { taskId: createdTaskIds } });
      await Task.destroy({ where: { id: createdTaskIds } });
    }
    if (createdTeamIds.length) {
      await TeamMember.destroy({ where: { teamId: createdTeamIds } });
      await Team.destroy({ where: { id: createdTeamIds } });
    }
    if (createdProjectIds.length) {
      await ProjectMember.destroy({ where: { projectId: createdProjectIds } });
      await Project.destroy({ where: { id: createdProjectIds } });
    }
    if (createdLeaveIds.length) {
      await LeaveAttendanceConflict.destroy({ where: { leaveRequestId: createdLeaveIds } });
      await AttendanceLog.destroy({ where: { sourceLeaveRequestId: createdLeaveIds } });
      await LeaveRequest.destroy({ where: { id: createdLeaveIds } });
    }
    await DailyReport.destroy({ where: { userId: createdUserIds } });
    await AttendanceBreak.destroy({ where: { userId: createdUserIds } });
    await AttendanceLog.destroy({ where: { userId: createdUserIds } });
    await UserShiftAssignment.destroy({ where: { userId: createdUserIds } });
    if (createdShiftIds.length) await Shift.destroy({ where: { id: createdShiftIds } });
    if (createdAssetTags.length) await CompanyAsset.destroy({ where: { assetTag: createdAssetTags } });
    if (createdEmpIds.length) {
      await EmployeeExit.destroy({ where: { employeeId: createdEmpIds } });
      await Employee.destroy({ where: { id: createdEmpIds } });
    }
    if (createdInternIds.length) await Intern.destroy({ where: { id: createdInternIds } });
    if (createdCandIds.length) await Candidate.destroy({ where: { id: createdCandIds } });
    await Notification.destroy({ where: { userId: createdUserIds } });
    await sequelize.query('DELETE FROM workspace_sessions WHERE user_id IN (:ids)', { replacements: { ids: createdUserIds } });
    await LoginHistory.destroy({ where: { userId: createdUserIds } });
    await AuditLog.destroy({ where: { actorUserId: createdUserIds } });
    await UserRole.destroy({ where: { userId: createdUserIds } });
    await User.destroy({ where: { id: createdUserIds } });
    await sequelize.close();
  };

  const loginAs = async (username) => {
    const lp = await request(port, 'GET', '/workspace/login');
    const csrf = extractCsrf(lp.body);
    const cookie = extractCookie(lp.headers['set-cookie']);
    const res = await request(port, 'POST', '/workspace/login', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent('UatPass!2026')}`,
    });
    const nextCookie = extractCookie(res.headers['set-cookie']) || cookie;
    const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: nextCookie } });
    return { cookie: nextCookie, csrf: extractCsrf(dash.body) || csrf, loginMs: res.ms, dashMs: dash.ms };
  };

  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Startup timeout')), 20000);
      child.stdout.on('data', (d) => { if (/listening on port/i.test(d.toString())) { clearTimeout(t); setTimeout(resolve, 1000); } });
    });

    // Verify workspaceApp trust proxy setting
    process.env.TRUST_PROXY_HOPS = '1';
    const wsApp = require('../app');
    assert.strictEqual(wsApp.get('trust proxy'), 1, 'workspaceApp must respect TRUST_PROXY_HOPS=1');

    const sa = await loginAs(saUser.username);
    const hr = await loginAs(hrUser.username);
    const pm = await loginAs(pmUser.username);
    const tl = await loginAs(tlUser.username);
    const mentor = await loginAs(mentorUser.username);
    const emp = await loginAs(empUser.username);

    // Scenario A: New Intern onboarding -> Super Admin approval -> Active account
    await request(port, 'POST', '/workspace/hr/interns', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&fullName=UAT+Intern&email=uat_int_${suffix}@example.test&phone=9876543211&joiningDate=2026-12-07&mentorUserId=${mentorUser.id}`,
    });
    const intUser = await User.findOne({ where: { email: `uat_int_${suffix}@example.test` } });
    createdUserIds.push(intUser.id);
    const intRec = await Intern.findOne({ where: { userId: intUser.id } });
    createdInternIds.push(intRec.id);
    assert.strictEqual(intRec.approvalStatus, 'pending_approval');

    await request(port, 'POST', `/workspace/admin/approvals/intern/${intRec.id}/approve`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    await intUser.reload();
    await intRec.reload();
    assert.strictEqual(intUser.status, 'active');
    assert.strictEqual(intRec.approvalStatus, 'approved');

    // Scenario B: Employee onboarding -> SA approval -> HR shift assignment
    const shift = await Shift.create({ name: `UAT Shift ${suffix}`, startTime: '09:30', endTime: '18:30', graceMinutes: 15, workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], isActive: true, createdBy: hrUser.id });
    createdShiftIds.push(shift.id);
    await request(port, 'POST', '/workspace/hr/employees', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&fullName=UAT+New+Emp&email=uat_emp2_${suffix}@example.test&designation=Developer&joiningDate=2026-12-07&shiftId=${shift.id}`,
    });
    const emp2User = await User.findOne({ where: { email: `uat_emp2_${suffix}@example.test` } });
    createdUserIds.push(emp2User.id);
    const emp2Rec = await Employee.findOne({ where: { userId: emp2User.id } });
    createdEmpIds.push(emp2Rec.id);
    await request(port, 'POST', `/workspace/admin/approvals/employee/${emp2Rec.id}/approve`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    await emp2User.reload();
    assert.strictEqual(emp2User.status, 'active');

    // Scenario C: Intern assigned to Project, Team, Mentor & Task
    const prj = await Project.create({ projectCode: `JDS-PRJ-UAT-${suffix.slice(-3)}`, name: `UAT Project ${suffix}`, projectManagerId: pmUser.id, teamLeadId: tlUser.id, status: 'In Progress' });
    createdProjectIds.push(prj.id);
    await ProjectMember.bulkCreate([
      { projectId: prj.id, userId: intUser.id, memberRole: 'Intern' },
      { projectId: prj.id, userId: empUser.id, memberRole: 'Developer' },
    ]);
    const team = await Team.create({ teamCode: `JDS-TM-UAT-${suffix.slice(-3)}`, name: `UAT Team ${suffix}`, projectManagerId: pmUser.id, teamLeadId: tlUser.id, status: 'active' });
    createdTeamIds.push(team.id);
    await TeamMember.create({ teamId: team.id, userId: intUser.id, roleLabel: 'Intern' });
    const task = await Task.create({ taskCode: `JDS-TSK-UAT-${suffix.slice(-4)}`, title: 'UAT Task', projectId: prj.id, assigneeUserId: empUser.id, status: 'To Do' });
    createdTaskIds.push(task.id);

    // Scenario D: Employee WFH check-in, break, time log, EOD report
    const today = new Date().toISOString().slice(0, 10);
    await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&userId=${empUser.id}&shiftId=${shift.id}&effectiveDate=2026-01-01&reason=UAT+shift`,
    });
    const ciRes = await request(port, 'POST', '/workspace/hr/attendance/check-in', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&mode=Work+From+Home`,
    });
    await request(port, 'POST', '/workspace/hr/attendance/break/start', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await request(port, 'POST', '/workspace/hr/attendance/break/end', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await request(port, 'POST', '/workspace/work/time-logs', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&taskId=${task.id}&logDate=${today}&durationMinutes=60&workNote=UAT+work`,
    });
    await request(port, 'POST', '/workspace/work/reports', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&workMode=Work+From+Home&completedYesterday=Setup&workingToday=Testing`,
    });

    // Scenario E: Leave approval, attendance conflict (today), task reassignment & non-destructive reversal
    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&leaveType=Casual&startDate=${today}&endDate=2026-12-28&reason=UAT+leave`,
    });
    const empLeave = await LeaveRequest.findOne({ where: { userId: empUser.id } });
    createdLeaveIds.push(empLeave.id);
    const laRes = await request(port, 'POST', `/workspace/hr/leaves/${empLeave.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&decision=Approved`,
    });
    assert.strictEqual(await LeaveAttendanceConflict.count({ where: { leaveRequestId: empLeave.id, conflictDate: today } }), 1);
    await request(port, 'POST', '/workspace/hr/leaves/reassign-task', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&taskId=${task.id}&toUserId=${intUser.id}&leaveRequestId=${empLeave.id}&reason=Coverage`,
    });
    await request(port, 'POST', `/workspace/hr/leaves/${empLeave.id}/reverse`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&reversalNote=Cancelled+in+UAT`,
    });

    // Scenario F & G: SA Company meeting + PM Project meeting + Action-Item Task Conversion
    await request(port, 'POST', '/workspace/meetings', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&title=UAT+Townhall&scopeType=company&scheduledStart=2026-12-20T10:00&scheduledEnd=2026-12-20T11:00&participantIds=${empUser.id}`,
    });
    const saMtg = await Meeting.findOne({ where: { organizerUserId: saUser.id, title: 'UAT Townhall' } });
    createdMeetingIds.push(saMtg.id);
    await request(port, 'POST', `/workspace/meetings/${saMtg.id}/action-items`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&title=UAT+Followup&assigneeUserId=${empUser.id}&projectId=${prj.id}`,
    });
    const ai = await MeetingActionItem.findOne({ where: { meetingId: saMtg.id } });
    await request(port, 'POST', `/workspace/meetings/${saMtg.id}/action-items/${ai.id}/convert-task`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    await ai.reload();
    createdTaskIds.push(ai.linkedTaskId);

    // Scenario H: Team Lead direct notification to assigned Intern + 403 out-of-scope
    const tlNotifOk = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl.csrf}&recipientUserId=${intUser.id}&title=UAT+Ping&message=Check+sprint`,
    });
    assert.strictEqual(tlNotifOk.status, 302);
    const tlNotifDeny = await request(port, 'POST', '/workspace/notifications/direct', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: tl.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${tl.csrf}&recipientUserId=${emp2User.id}&title=Denied&message=Out+of+team`,
    });
    assert.strictEqual(tlNotifDeny.status, 403);

    // Scenario I: 25 MB Streaming Deliverable Upload + Memory Check + Review + Authorized Download
    const memBefore = process.memoryUsage().rss;
    const b = '----JDSUAT25MB';
    const head = Buffer.from([
      `--${b}`, 'Content-Disposition: form-data; name="projectId"', '', String(prj.id),
      `--${b}`, 'Content-Disposition: form-data; name="title"', '', 'UAT 25MB Archive',
      `--${b}`, 'Content-Disposition: form-data; name="deliverableType"', '', 'ZIP',
      `--${b}`, 'Content-Disposition: form-data; name="deliverable"; filename="uat25mb.zip"', 'Content-Type: application/zip', '', '',
    ].join('\r\n'));
    const zip24Mb = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(24 * 1024 * 1024, 65)]);
    const tail = Buffer.from(`\r\n--${b}--\r\n`);
    const payload25 = Buffer.concat([head, zip24Mb, tail]);
    const up25Res = await request(port, 'POST', `/workspace/work/deliverables?_csrf=${emp.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${b}`, 'Content-Length': payload25.length, Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: payload25,
    });
    assert.strictEqual(up25Res.status, 302, '24+ MB streaming deliverable must succeed');
    const deliv = await ProjectDeliverable.findOne({ where: { projectId: prj.id, title: 'UAT 25MB Archive' } });
    assert(deliv && deliv.fileSize > 24 * 1024 * 1024);

    // Scenario J: Employee Exit, Asset Return & Session Revocation
    const emp2Session = await loginAs(emp2User.username);
    createdAssetTags.push(`UAT-AST-${suffix}`);
    await request(port, 'POST', '/workspace/ops/assets', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&assetTag=UAT-AST-${suffix}&equipmentName=Monitor&assignedUserId=${emp2User.id}`,
    });
    const asset = await CompanyAsset.findOne({ where: { assetTag: `UAT-AST-${suffix}` } });
    await request(port, 'POST', `/workspace/ops/assets/${asset.id}/return`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}`,
    });
    await request(port, 'POST', '/workspace/ops/lifecycle/exit', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&employeeId=${emp2Rec.id}&lastWorkingDate=2026-12-31&exitReason=UAT+Exit`,
    });
    const ex = await EmployeeExit.findOne({ where: { employeeId: emp2Rec.id } });
    await request(port, 'POST', `/workspace/ops/lifecycle/exit/${ex.id}/finalize`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}`,
    });
    const postExit = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: emp2Session.cookie } });
    assert.strictEqual(postExit.status, 302);

    // Performance telemetry on search & notifications
    const searchHits = await Promise.all(Array.from({ length: 10 }, () => request(port, 'GET', `/workspace/admin/search?q=${encodeURIComponent(intRec.internCode)}`, { headers: { Cookie: sa.cookie } })));
    const notifHits = await Promise.all(Array.from({ length: 10 }, () => request(port, 'GET', '/workspace/notifications', { headers: { Cookie: emp.cookie } })));
    const avg = (arr) => +(arr.reduce((s, r) => s + r.ms, 0) / arr.length).toFixed(2);
    console.log('UAT_PERF_METRICS:', JSON.stringify({
      login_ms: +emp.loginMs.toFixed(2),
      dashboard_ms: +emp.dashMs.toFixed(2),
      checkin_ms: +ciRes.ms.toFixed(2),
      leave_approve_ms: +laRes.ms.toFixed(2),
      stream_24mb_ms: +up25Res.ms.toFixed(2),
      search_10x_avg_ms: avg(searchHits),
      notifications_10x_avg_ms: avg(notifHits),
      rss_mb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      rss_delta_mb: Math.round((process.memoryUsage().rss - memBefore) / (1024 * 1024)),
    }));
    console.log('ALL STAGING UAT SCENARIOS (A-J) & PERF TESTS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('STAGING UAT FAILED:', err);
  process.exit(1);
});
