require('dotenv').config();
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Intern,
  Employee,
  Candidate,
  Domain,
  Shift,
  UserShiftAssignment,
  AttendanceLog,
  LeaveRequest,
  LeaveAttendanceConflict,
  Project,
  Task,
  TaskReassignment,
  Notification,
  LoginHistory,
  AuditLog,
} = require('../models');
const { RESUME_DIR } = require('../middleware/upload');
const { hashPassword } = require('../services/passwordService');
const { evaluateShiftLateness } = require('../controllers/operationsController');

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
  assert(roleMap.has('employee'), 'employee base role must exist');

  const passHash = await hashPassword('M1TestPass!2026');
  const suffix = Date.now().toString().slice(-5);

  const saUser = await User.create({ username: `m1_sa_${suffix}`, email: `m1_sa_${suffix}@example.test`, fullName: 'M1 SA', passwordHash: passHash, status: 'active' });
  const hrUser = await User.create({ username: `m1_hr_${suffix}`, email: `m1_hr_${suffix}@example.test`, fullName: 'M1 HR', passwordHash: passHash, status: 'active' });
  const pmUser = await User.create({ username: `m1_pm_${suffix}`, email: `m1_pm_${suffix}@example.test`, fullName: 'M1 PM', passwordHash: passHash, status: 'active' });
  const multiUser = await User.create({ username: `m1_multi_${suffix}`, email: `m1_multi_${suffix}@example.test`, fullName: 'M1 Multi', passwordHash: passHash, status: 'active' });
  const legacyInactive = await User.create({ username: `m1_inact_${suffix}`, email: `m1_inact_${suffix}@example.test`, fullName: 'M1 Legacy Inactive', passwordHash: passHash, status: 'inactive' });

  await UserRole.bulkCreate([
    { userId: saUser.id, roleId: roleMap.get('super_admin').id },
    { userId: hrUser.id, roleId: roleMap.get('hr').id },
    { userId: pmUser.id, roleId: roleMap.get('project_manager').id },
    { userId: multiUser.id, roleId: roleMap.get('employee').id },
    { userId: multiUser.id, roleId: roleMap.get('team_lead').id },
  ]);

  const legacyInactiveEmp = await Employee.create({
    userId: legacyInactive.id,
    employeeCode: `JDS-EMP-2099-${suffix.slice(-4)}`,
    designation: 'Legacy Staff',
    joiningDate: '2025-01-01',
    approvalStatus: 'approved',
  });

  const shift = await Shift.create({
    name: `M1 Shift ${suffix}`,
    startTime: '09:30',
    endTime: '18:30',
    graceMinutes: 15,
    workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    isActive: true,
    createdBy: hrUser.id,
  });

  const prj = await Project.create({
    projectCode: `JDS-PRJ-2099-${suffix.slice(-3)}`,
    name: `M1 Project ${suffix}`,
    projectManagerId: pmUser.id,
    teamLeadId: multiUser.id,
    status: 'In Progress',
  });

  const port = 3087;
  const child = spawn('node', ['app.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });

  const createdUserIds = [saUser.id, hrUser.id, pmUser.id, multiUser.id, legacyInactive.id];
  const createdInternIds = [];
  const createdEmpIds = [legacyInactiveEmp.id];
  const createdCandIds = [];
  const createdDomainIds = [];
  const createdTaskIds = [];
  const createdLeaveIds = [];
  const createdShiftIds = [shift.id];

  const cleanup = async () => {
    child.kill();
    for (const cid of createdCandIds) {
      const c = await Candidate.findByPk(cid);
      if (c?.resumeStorageKey) {
        const p = path.join(RESUME_DIR, c.resumeStorageKey);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
    if (createdTaskIds.length) {
      await TaskReassignment.destroy({ where: { taskId: createdTaskIds } });
      await Task.destroy({ where: { id: createdTaskIds } });
    }
    if (createdLeaveIds.length) {
      await LeaveAttendanceConflict.destroy({ where: { leaveRequestId: createdLeaveIds } });
      await AttendanceLog.destroy({ where: { sourceLeaveRequestId: createdLeaveIds } });
      await LeaveRequest.destroy({ where: { id: createdLeaveIds } });
    }
    await AttendanceLog.destroy({ where: { userId: createdUserIds } });
    await UserShiftAssignment.destroy({ where: { userId: createdUserIds } });
    await Shift.destroy({ where: { id: createdShiftIds } });
    await Project.destroy({ where: { id: prj.id } });
    if (createdCandIds.length) await Candidate.destroy({ where: { id: createdCandIds } });
    if (createdDomainIds.length) await Domain.destroy({ where: { id: createdDomainIds } });
    if (createdInternIds.length) await Intern.destroy({ where: { id: createdInternIds } });
    if (createdEmpIds.length) await Employee.destroy({ where: { id: createdEmpIds } });
    await Notification.destroy({ where: { userId: createdUserIds } });
    await sequelize.query('DELETE FROM workspace_sessions WHERE user_id IN (:ids)', { replacements: { ids: createdUserIds } });
    await LoginHistory.destroy({ where: { userId: createdUserIds } });
    await AuditLog.destroy({ where: { actorUserId: createdUserIds } });
    await UserRole.destroy({ where: { userId: createdUserIds } });
    await User.destroy({ where: { id: createdUserIds } });
    await sequelize.close();
  };

  const loginAs = async (username, password) => {
    const lp = await request(port, 'GET', '/workspace/login');
    const csrf = extractCsrf(lp.body);
    const cookie = extractCookie(lp.headers['set-cookie']);
    const res = await request(port, 'POST', '/workspace/login', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });
    const nextCookie = extractCookie(res.headers['set-cookie']) || cookie;
    const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: nextCookie } });
    return { res, cookie: nextCookie, csrf: extractCsrf(dash.body) || csrf };
  };

  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Startup timeout')), 9000);
      child.stdout.on('data', (d) => { if (/listening on port/i.test(d.toString())) { clearTimeout(t); setTimeout(resolve, 1000); } });
    });

    const sa = await loginAs(saUser.username, 'M1TestPass!2026');
    const hr = await loginAs(hrUser.username, 'M1TestPass!2026');
    const pm = await loginAs(pmUser.username, 'M1TestPass!2026');
    const multi = await loginAs(multiUser.username, 'M1TestPass!2026');

    // 1. HR cannot grant super_admin
    const grantSaRes = await request(port, 'POST', '/workspace/hr/employees', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&fullName=Evil&email=evil_${suffix}@example.test&designation=Dev&joiningDate=2026-12-10&extraRoles=super_admin`,
    });
    assert.strictEqual(grantSaRes.status, 403, 'HR must not grant super_admin');

    // 2. HR creates pending Employee + inline Intern -> both remain pending
    await request(port, 'POST', '/workspace/hr/employees', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&fullName=Pending+Emp&email=pend_emp_${suffix}@example.test&designation=Engineer&joiningDate=2026-12-10&shiftId=${shift.id}`,
    });
    const pendEmpUser = await User.findOne({ where: { email: `pend_emp_${suffix}@example.test` } });
    assert(pendEmpUser && pendEmpUser.status === 'pending', 'New employee user must be pending');
    createdUserIds.push(pendEmpUser.id);
    const pendEmp = await Employee.findOne({ where: { userId: pendEmpUser.id } });
    createdEmpIds.push(pendEmp.id);
    assert.strictEqual(pendEmp.approvalStatus, 'pending_approval');

    await request(port, 'POST', '/workspace/hr/interns', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&fullName=Pending+Intern&email=pend_int_${suffix}@example.test&phone=9876543210&joiningDate=2026-12-10&newDomainName=M1Domain_${suffix}`,
    });
    const pendIntUser = await User.findOne({ where: { email: `pend_int_${suffix}@example.test` } });
    assert(pendIntUser && pendIntUser.status === 'pending', 'New intern user must be pending');
    createdUserIds.push(pendIntUser.id);
    const pendInt = await Intern.findOne({ where: { userId: pendIntUser.id } });
    createdInternIds.push(pendInt.id);
    if (pendInt.domainId) createdDomainIds.push(pendInt.domainId);

    // 3. Super Admin approves Intern & rejects Employee -> HR resubmits Employee -> SA approves
    const appIntRes = await request(port, 'POST', `/workspace/admin/approvals/intern/${pendInt.id}/approve`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    assert.strictEqual(appIntRes.status, 302);
    await pendInt.reload();
    await pendIntUser.reload();
    assert.strictEqual(pendInt.approvalStatus, 'approved');
    assert.strictEqual(pendIntUser.status, 'active');

    await request(port, 'POST', `/workspace/admin/approvals/employee/${pendEmp.id}/reject`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&rejectionReason=Missing+details`,
    });
    await pendEmp.reload();
    await pendEmpUser.reload();
    assert.strictEqual(pendEmp.approvalStatus, 'rejected');
    assert.strictEqual(pendEmpUser.status, 'inactive');

    await request(port, 'POST', `/workspace/hr/employees/${pendEmp.id}/resubmit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}`,
    });
    await pendEmp.reload();
    assert.strictEqual(pendEmp.approvalStatus, 'pending_approval');

    // 4. Global search, block & session revocation, reactivation preserving previousStatus
    const searchRes = await request(port, 'GET', `/workspace/admin/search?q=${encodeURIComponent(pendInt.internCode)}`, {
      headers: { Cookie: sa.cookie },
    });
    assert.strictEqual(searchRes.status, 200);
    assert(searchRes.body.includes(pendInt.internCode), 'Global search must find Intern ID');

    await request(port, 'POST', `/workspace/admin/users/${legacyInactive.id}/block`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&blockedReason=Test+block`,
    });
    await legacyInactive.reload();
    assert.strictEqual(legacyInactive.status, 'blocked');
    assert.strictEqual(legacyInactive.previousStatus, 'inactive');

    await request(port, 'POST', `/workspace/admin/users/${legacyInactive.id}/reactivate`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}`,
    });
    await legacyInactive.reload();
    assert.strictEqual(legacyInactive.status, 'inactive', 'Reactivation must restore previousStatus (inactive)');

    // 5. Shift assignment & employee read-only enforcement
    await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&userId=${multiUser.id}&shiftId=${shift.id}&effectiveDate=2026-12-01&reason=Standard+schedule`,
    });
    const myShiftRes = await request(port, 'GET', '/workspace/hr/shifts/my', { headers: { Cookie: multi.cookie } });
    assert.strictEqual(myShiftRes.status, 200);
    assert(myShiftRes.body.includes(shift.name), 'Employee must see assigned shift');
    const empEditShift = await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: multi.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${multi.csrf}&userId=${multiUser.id}&shiftId=${shift.id}&effectiveDate=2026-12-15&reason=Self`,
    });
    assert.strictEqual(empEditShift.status, 403, 'Employee/TL must not change own shift');

    // 6. Leave Policy: PM/TL -> 403 on approve, SA -> Recorded, HR -> SA, Conflict + Non-destructive reversal + Task Reassignment
    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&leaveType=Casual&startDate=2026-12-21&endDate=2026-12-21&reason=SA+travel`,
    });
    const saLeave = await LeaveRequest.findOne({ where: { userId: saUser.id } });
    createdLeaveIds.push(saLeave.id);
    assert.strictEqual(saLeave.status, 'Recorded', 'Super Admin leave must be Recorded');

    // Create existing attendance on 2026-12-22 to test conflict preservation
    await AttendanceLog.create({ userId: multiUser.id, attendanceDate: '2026-12-22', status: 'Present', mode: 'Offline', isVoided: false });
    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: multi.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${multi.csrf}&leaveType=Casual&startDate=2026-12-22&endDate=2026-12-23&reason=Personal`,
    });
    const multiLeave = await LeaveRequest.findOne({ where: { userId: multiUser.id } });
    createdLeaveIds.push(multiLeave.id);
    assert.strictEqual(multiLeave.applicantRoleSlug, 'team_lead');

    const pmApproveBlocked = await request(port, 'POST', `/workspace/hr/leaves/${multiLeave.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&decision=Approved`,
    });
    assert.strictEqual(pmApproveBlocked.status, 403, 'PM must receive 403 on leave approval');

    await request(port, 'POST', `/workspace/hr/leaves/${multiLeave.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&decision=Approved`,
    });
    const conflictCount = await LeaveAttendanceConflict.count({ where: { leaveRequestId: multiLeave.id, conflictDate: '2026-12-22' } });
    const leaveAtt23 = await AttendanceLog.findOne({ where: { userId: multiUser.id, attendanceDate: '2026-12-23', sourceLeaveRequestId: multiLeave.id } });
    assert.strictEqual(conflictCount, 1, 'Existing attendance on 2026-12-22 must trigger conflict instead of overwrite');
    assert(leaveAtt23 && leaveAtt23.status === 'On Leave', '2026-12-23 must receive On Leave');

    // Non-destructive leave reversal
    await request(port, 'POST', `/workspace/hr/leaves/${multiLeave.id}/reverse`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&reversalNote=Plans+changed`,
    });
    await leaveAtt23.reload();
    assert.strictEqual(leaveAtt23.isVoided, true, 'Leave reversal must void, not delete, attendance row');

    // Transactional Task Reassignment
    const task = await Task.create({
      taskCode: `JDS-TSK-2099-${suffix.slice(-4)}`,
      title: 'M1 Reassign Test',
      projectId: prj.id,
      assigneeUserId: multiUser.id,
      status: 'To Do',
    });
    createdTaskIds.push(task.id);
    await request(port, 'POST', '/workspace/hr/leaves/reassign-task', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&taskId=${task.id}&toUserId=${pendIntUser.id}&leaveRequestId=${multiLeave.id}&reason=Leave+coverage`,
    });
    await task.reload();
    const reass = await TaskReassignment.findOne({ where: { taskId: task.id } });
    assert.strictEqual(task.assigneeUserId, pendIntUser.id);
    assert(reass && reass.fromUserId === multiUser.id && reass.toUserId === pendIntUser.id);

    // 7. Candidate PDF Resume Upload + Negative Tests + Unauthorized Download 403
    const buildResumeMultipart = (filename, mime, contentBuf) => {
      const b = '----JDSM1ResumeBoundary';
      const head = Buffer.from([
        `--${b}`,
        'Content-Disposition: form-data; name="fullName"',
        '',
        'Resume Candidate',
        `--${b}`,
        'Content-Disposition: form-data; name="email"',
        '',
        `cand_${suffix}_${Math.random().toString(36).slice(2, 6)}@example.test`,
        `--${b}`,
        'Content-Disposition: form-data; name="phone"',
        '',
        '9876500000',
        `--${b}`,
        `Content-Disposition: form-data; name="resume"; filename="${filename}"`,
        `Content-Type: ${mime}`,
        '',
        '',
      ].join('\r\n'));
      const tail = Buffer.from(`\r\n--${b}--\r\n`);
      return { boundary: b, payload: Buffer.concat([head, contentBuf, tail]) };
    };

    const validEmail = `cand_${suffix}@example.test`;
    const boundary = '----JDSM1ResumeBoundary';
    const pdfPayload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="fullName"',
      '',
      'Resume Candidate',
      `--${boundary}`,
      'Content-Disposition: form-data; name="email"',
      '',
      validEmail,
      `--${boundary}`,
      'Content-Disposition: form-data; name="phone"',
      '',
      '9876500000',
      `--${boundary}`,
      'Content-Disposition: form-data; name="resume"; filename="cv.pdf"',
      'Content-Type: application/pdf',
      '',
      '%PDF-1.4\n%MockPDFContent',
      `--${boundary}--`,
      '',
    ].join('\r\n');

    await request(port, 'POST', `/workspace/hr/candidates?_csrf=${hr.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': Buffer.byteLength(pdfPayload), Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: pdfPayload,
    });
    const cand = await Candidate.findOne({ where: { email: validEmail } });
    assert(cand && cand.resumeStorageKey, 'Candidate resume must be stored privately');
    createdCandIds.push(cand.id);
    const hrResumeDl = await request(port, 'GET', `/workspace/hr/candidates/${cand.id}/resume`, { headers: { Cookie: hr.cookie } });
    assert.strictEqual(hrResumeDl.status, 200);
    const pmResumeDl = await request(port, 'GET', `/workspace/hr/candidates/${cand.id}/resume`, { headers: { Cookie: pm.cookie } });
    assert.strictEqual(pmResumeDl.status, 403, 'Unauthorized role must receive 403 on candidate resume');

    // G. Resume negative tests (>5 MB -> 413, spoofed signature -> 400, disallowed extension -> 400)
    const oversized = buildResumeMultipart('big.pdf', 'application/pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024 + 256, 65)]));
    const oversizedRes = await request(port, 'POST', `/workspace/hr/candidates?_csrf=${hr.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${oversized.boundary}`, 'Content-Length': oversized.payload.length, Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: oversized.payload,
    });
    assert.strictEqual(oversizedRes.status, 413, 'Resume > 5 MB must return 413');

    const spoofed = buildResumeMultipart('spoof.pdf', 'application/pdf', Buffer.from('NOT_A_REAL_PDF_FILE'));
    const spoofedRes = await request(port, 'POST', `/workspace/hr/candidates?_csrf=${hr.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${spoofed.boundary}`, 'Content-Length': spoofed.payload.length, Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: spoofed.payload,
    });
    assert.strictEqual(spoofedRes.status, 400, 'Spoofed PDF signature must return 400');

    const badExt = buildResumeMultipart('malware.exe', 'application/octet-stream', Buffer.from('MZ90'));
    const badExtRes = await request(port, 'POST', `/workspace/hr/candidates?_csrf=${hr.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${badExt.boundary}`, 'Content-Length': badExt.payload.length, Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: badExt.payload,
    });
    assert.strictEqual(badExtRes.status, 400, 'Disallowed extension must return 400');

    // E (extra). HR cannot approve Intern (403) & user cannot self-approve leave (403)
    const hrApproveBlocked = await request(port, 'POST', `/workspace/admin/approvals/intern/${pendInt.id}/approve`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}`,
    });
    assert.strictEqual(hrApproveBlocked.status, 403, 'HR must receive 403 on Super Admin approval endpoint');

    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&leaveType=Casual&startDate=2026-12-29&endDate=2026-12-29&reason=HR+self`,
    });
    const hrSelfLeave = await LeaveRequest.findOne({ where: { userId: hrUser.id, startDate: '2026-12-29' } });
    createdLeaveIds.push(hrSelfLeave.id);
    const hrSelfApprove = await request(port, 'POST', `/workspace/hr/leaves/${hrSelfLeave.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&decision=Approved`,
    });
    assert.strictEqual(hrSelfApprove.status, 403, 'User must not approve own leave');

    // A. Concurrent leave approval (two parallel requests for same leave)
    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: multi.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${multi.csrf}&leaveType=Casual&startDate=2026-12-30&endDate=2026-12-30&reason=Concurrent+test`,
    });
    const concLeave = await LeaveRequest.findOne({ where: { userId: multiUser.id, startDate: '2026-12-30' } });
    createdLeaveIds.push(concLeave.id);
    await Promise.all([
      request(port, 'POST', `/workspace/hr/leaves/${concLeave.id}/decide`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${hr.csrf}&decision=Approved`,
      }),
      request(port, 'POST', `/workspace/hr/leaves/${concLeave.id}/decide`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${sa.csrf}&decision=Approved`,
      }),
    ]);
    const concAttRows = await AttendanceLog.count({ where: { userId: multiUser.id, attendanceDate: '2026-12-30', isVoided: false } });
    assert.strictEqual(concAttRows, 1, 'Concurrent leave approval must create exactly 1 active attendance row');

    // B. Concurrent check-in (two parallel check-in requests for same user/date)
    const todayIso = new Date().toISOString().slice(0, 10);
    await Promise.all([
      request(port, 'POST', '/workspace/hr/attendance/check-in', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: multi.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${multi.csrf}&mode=Offline`,
      }),
      request(port, 'POST', '/workspace/hr/attendance/check-in', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: multi.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${multi.csrf}&mode=Online`,
      }),
    ]);
    const multiTodayAtt = await AttendanceLog.count({ where: { userId: multiUser.id, attendanceDate: todayIso, isVoided: false } });
    assert.strictEqual(multiTodayAtt, 1, 'Concurrent check-in must result in exactly 1 active attendance row');

    // C. Concurrent check-in and leave approval on today's date
    const raceUser = await User.create({ username: `m1_race_${suffix}`, email: `m1_race_${suffix}@example.test`, fullName: 'M1 Race User', passwordHash: passHash, status: 'active' });
    createdUserIds.push(raceUser.id);
    await UserRole.create({ userId: raceUser.id, roleId: roleMap.get('employee').id });
    const raceSession = await loginAs(raceUser.username, 'M1TestPass!2026');
    const raceAllWeekShift = await Shift.create({
      name: `M1 Race AllWeek ${suffix}`,
      startTime: '09:30',
      endTime: '18:30',
      graceMinutes: 15,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      isActive: true,
      createdBy: hrUser.id,
    });
    createdShiftIds.push(raceAllWeekShift.id);
    await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&userId=${raceUser.id}&shiftId=${raceAllWeekShift.id}&effectiveDate=2026-01-01&reason=Race+test`,
    });
    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: raceSession.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${raceSession.csrf}&leaveType=Casual&startDate=${todayIso}&endDate=${todayIso}&reason=Race+leave`,
    });
    const raceLeave = await LeaveRequest.findOne({ where: { userId: raceUser.id, startDate: todayIso } });
    createdLeaveIds.push(raceLeave.id);
    await Promise.all([
      request(port, 'POST', '/workspace/hr/attendance/check-in', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: raceSession.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${raceSession.csrf}&mode=Offline`,
      }),
      request(port, 'POST', `/workspace/hr/leaves/${raceLeave.id}/decide`, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
        body: `_csrf=${hr.csrf}&decision=Approved`,
      }),
    ]);
    const raceAttRows = await AttendanceLog.findAll({ where: { userId: raceUser.id, attendanceDate: todayIso, isVoided: false } });
    assert.strictEqual(raceAttRows.length, 1, 'Concurrent check-in + leave approval must leave exactly 1 active attendance row');
    if (raceAttRows[0].status !== 'On Leave') {
      const raceConflict = await LeaveAttendanceConflict.count({ where: { leaveRequestId: raceLeave.id, conflictDate: todayIso } });
      assert.strictEqual(raceConflict, 1, 'If check-in won the race, leave approval must record a LeaveAttendanceConflict');
    }

    // D. Shift-driven late mark (boundary unit check + HTTP check-in verification)
    const testShift = { startTime: '09:30', graceMinutes: 15 };
    const beforeCutoff = new Date(2026, 11, 7, 9, 44, 59, 999);
    const exactCutoff = new Date(2026, 11, 7, 9, 45, 0, 0);
    const afterCutoff = new Date(2026, 11, 7, 9, 45, 0, 1);
    assert.strictEqual(evaluateShiftLateness(testShift, beforeCutoff), false, 'Before cutoff must not be late');
    assert.strictEqual(evaluateShiftLateness(testShift, exactCutoff), false, 'Exact cutoff must not be late');
    assert.strictEqual(evaluateShiftLateness(testShift, afterCutoff), true, 'After cutoff must be late');

    const nowTime = new Date();
    const pastHour = String((nowTime.getHours() + 23) % 24).padStart(2, '0');
    const lateShift = await Shift.create({
      name: `M1 Past Cutoff ${suffix}`,
      startTime: `${pastHour}:00`,
      endTime: '23:59',
      graceMinutes: 0,
      workingDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      isActive: true,
      createdBy: hrUser.id,
    });
    createdShiftIds.push(lateShift.id);
    const lateUser = await User.create({ username: `m1_late_${suffix}`, email: `m1_late_${suffix}@example.test`, fullName: 'M1 Late User', passwordHash: passHash, status: 'active' });
    createdUserIds.push(lateUser.id);
    await UserRole.create({ userId: lateUser.id, roleId: roleMap.get('employee').id });
    const lateSession = await loginAs(lateUser.username, 'M1TestPass!2026');
    await UserShiftAssignment.create({ userId: lateUser.id, shiftId: lateShift.id, effectiveDate: '2026-01-01', endDate: null, changedBy: hrUser.id, reason: 'Late test' });
    await request(port, 'POST', '/workspace/hr/attendance/check-in', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: lateSession.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${lateSession.csrf}&mode=Offline`,
    });
    const lateAtt = await AttendanceLog.findOne({ where: { userId: lateUser.id, attendanceDate: todayIso, isVoided: false } });
    if (nowTime.getHours() > 0) {
      assert.strictEqual(lateAtt.isLate, true, 'Check-in after shift cutoff must mark isLate = true');
    }

    // H. Historical attendance immutability after future shift reassignment
    await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&userId=${lateUser.id}&shiftId=${shift.id}&effectiveDate=2027-01-01&reason=Future+shift`,
    });
    await lateAtt.reload();
    assert.strictEqual(lateAtt.status, lateAtt.isLate ? 'Late' : 'Present', 'Future shift reassignment must not recalculate historical attendance');

    // F. Session eviction immediately after Super Admin block
    const preBlockDash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: lateSession.cookie } });
    assert.strictEqual(preBlockDash.status, 200);
    await request(port, 'POST', `/workspace/admin/users/${lateUser.id}/block`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: sa.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${sa.csrf}&blockedReason=Immediate+eviction+test`,
    });
    const postBlockDash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: lateSession.cookie } });
    assert.strictEqual(postBlockDash.status, 302, 'Blocked user cookie must be rejected immediately');
    assert((postBlockDash.headers.location || '').includes('/login'), 'Blocked user must be redirected to login');

    // I. Multiple shifts inside a single leave range + missing-shift configuration conflict
    const weekendShift = await Shift.create({
      name: `M1 Weekend Shift ${suffix}`,
      startTime: '10:00',
      endTime: '18:00',
      graceMinutes: 10,
      workingDays: ['Sat', 'Sun'],
      isActive: true,
      createdBy: hrUser.id,
    });
    createdShiftIds.push(weekendShift.id);
    const spanUser = await User.create({ username: `m1_span_${suffix}`, email: `m1_span_${suffix}@example.test`, fullName: 'M1 Span User', passwordHash: passHash, status: 'active' });
    createdUserIds.push(spanUser.id);
    await UserRole.create({ userId: spanUser.id, roleId: roleMap.get('employee').id });
    const spanSession = await loginAs(spanUser.username, 'M1TestPass!2026');
    // Shift 1 (Mon-Fri) effective 2026-12-24..2026-12-25; Shift 2 (Sat-Sun) effective 2026-12-26+; 2026-12-23 has NO shift
    await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&userId=${spanUser.id}&shiftId=${shift.id}&effectiveDate=2026-12-24&reason=Weekday+phase`,
    });
    await request(port, 'POST', '/workspace/hr/shifts/assign', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&userId=${spanUser.id}&shiftId=${weekendShift.id}&effectiveDate=2026-12-26&reason=Weekend+phase`,
    });
    await request(port, 'POST', '/workspace/hr/leaves', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: spanSession.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${spanSession.csrf}&leaveType=Casual&startDate=2026-12-23&endDate=2026-12-27&reason=Span+test`,
    });
    const spanLeave = await LeaveRequest.findOne({ where: { userId: spanUser.id } });
    createdLeaveIds.push(spanLeave.id);
    await request(port, 'POST', `/workspace/hr/leaves/${spanLeave.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&decision=Approved`,
    });
    const missingShiftConflict = await LeaveAttendanceConflict.findOne({ where: { leaveRequestId: spanLeave.id, conflictDate: '2026-12-23' } });
    assert(missingShiftConflict && missingShiftConflict.conflictType === 'missing_shift', 'Date without effective shift must record missing_shift conflict');
    const spanAtts = await AttendanceLog.findAll({ where: { sourceLeaveRequestId: spanLeave.id, isVoided: false }, order: [['attendanceDate', 'ASC']] });
    assert.deepStrictEqual(
      spanAtts.map((a) => a.attendanceDate),
      ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'],
      'Leave spanning two shifts must apply each date’s exact effective shift workingDays'
    );

    // 8. Main Website Regression (Public pages, Assets, Admin, API, Hostname routing)
    assert.strictEqual((await request(port, 'GET', '/')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/about')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/contact')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/css/brand-palette.css')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/js/app.js')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/admin')).status, 200);
    assert.strictEqual((await request(port, 'GET', '/health', { headers: { Host: 'workspace.jdsolutionss.com' } })).status, 200);
    assert.strictEqual((await request(port, 'GET', '/workspace/health')).status, 200);

    console.log('ALL MILESTONE 1 ACCEPTANCE & REGRESSION TESTS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('MILESTONE 1 TEST FAILED:', err);
  process.exit(1);
});
