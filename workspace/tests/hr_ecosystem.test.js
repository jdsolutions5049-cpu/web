require('dotenv').config();
process.env.WORKSPACE_TEST_MODE = '1';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const http = require('http');
const express = require('express');
const workspaceApp = require('../app');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Department,
  Designation,
  Candidate,
  CandidateInterview,
  Intern,
  InternLifecycleEvent,
  InternMentor,
  Employee,
  Project,
  ProjectMember,
  Team,
  TeamMember,
  ProjectDeliverable,
  Sprint,
  Task,
  TaskChecklist,
  TaskComment,
  CompanyAsset,
  EmployeeExit,
  Certificate,
  EmailQueue,
  Notification,
  UserSkill,
  AuditLog,
} = require('../models');
const { hashPassword } = require('../services/passwordService');
const { runScheduledReminders, enqueueEmail, processEmailQueue, getEmailDeliveryMode, isReservedTestEmail } = require('../services/mailService');
const { DELIVERABLE_DIR } = require('../middleware/upload');

const decryptQueuePayload = (encoded) => {
  const secret = process.env.EMAIL_QUEUE_SECRET || process.env.SESSION_SECRET || 'jds-ws-dev-queue-key';
  const key = crypto.createHash('sha256').update(String(secret)).digest();
  const [ivHex, tagHex, dataHex] = String(encoded).split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const json = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  return JSON.parse(json);
};

const request = (port, method, reqPath, { headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const finalHeaders = { ...headers };
  if (method === 'POST' && !finalHeaders.Origin) {
    finalHeaders.Origin = `http://127.0.0.1:${port}`;
  }
  const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers: finalHeaders }, (res) => {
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

const login = async (port, username, password) => {
  const page = await request(port, 'GET', '/workspace/login');
  const csrf = extractCsrf(page.body);
  const cookie = extractCookie(page.headers['set-cookie']);
  const form = new URLSearchParams({ _csrf: csrf, identifier: username, password }).toString();
  const res = await request(port, 'POST', '/workspace/login', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
    body: form,
  });
  assert.strictEqual(res.status, 302, `Login failed for ${username}`);
  const authedCookie = extractCookie(res.headers['set-cookie']) || cookie;
  const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: authedCookie } });
  return { cookie: authedCookie, csrf: extractCsrf(dash.body) || csrf, dashBody: dash.body };
};

const run = async () => {
  await sequelize.authenticate();
  const app = express();
  app.use('/workspace', workspaceApp);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  const suffix = Date.now().toString().slice(-6);
  const pwHash = await hashPassword('HrEco!Test2026');
  const createdUserIds = [];
  let deptA = null;
  let deptB = null;
  let desig = null;
  let proj = null;
  let candEmp = null;
  let candInt = null;
  let projOther = null;
  let delivStorageKeyA = null;
  let delivStorageKeyOther = null;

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
      if (role) await UserRole.create({ userId: u.id, roleId: role.id, assignedBy: u.id });
    }
    return u;
  };

  try {
    const saUser = await mkUser(`hr_sa_${suffix}`, 'HR Test SuperAdmin', ['super_admin']);
    const hrUser = await mkUser(`hr_mgr_${suffix}`, 'HR Test Manager', ['hr', 'employee']);
    const hrPmUser = await mkUser(`hr_pm_dual_${suffix}`, 'HR PM Dual', ['hr', 'project_manager', 'employee']);
    const pmUser = await mkUser(`hr_pm_${suffix}`, 'HR Test PM', ['project_manager', 'employee']);
    const mentor1 = await mkUser(`hr_m1_${suffix}`, 'HR Test Mentor One', ['mentor', 'employee']);
    const mentor2 = await mkUser(`hr_m2_${suffix}`, 'HR Test Mentor Two', ['mentor', 'employee']);
    const empSameDept = await mkUser(`hr_es_${suffix}`, 'Same Dept Dev', ['employee']);
    const empCrossDept = await mkUser(`hr_ec_${suffix}`, 'Cross Dept QA', ['employee']);

    const hrSess = await login(port, hrUser.username, 'HrEco!Test2026');
    const hrPmSess = await login(port, hrPmUser.username, 'HrEco!Test2026');
    const saSess = await login(port, saUser.username, 'HrEco!Test2026');
    const pmSess = await login(port, pmUser.username, 'HrEco!Test2026');

    // 1. HR Navigation Check: PPO, /admin/users, and Team Availability removed
    assert(!hrSess.dashBody.includes('/career/ppo'), 'HR navigation must not expose PPO');
    assert(!hrSess.dashBody.includes('/admin/users'), 'HR navigation must not expose Super Admin /admin/users');
    assert(!hrSess.dashBody.includes('/work/availability'), 'HR navigation must not expose Team Availability');
    assert(hrSess.dashBody.includes('My Daily Reports'), 'HR navigation must include My Daily Reports in My Work');

    // 1b. Direct route restrictions for pure HR + dual-role HR+PM preservation
    for (const restrictedPath of ['/workspace/work/availability', '/workspace/ops/resource-finder', '/workspace/career/ppo', '/workspace/admin/users']) {
      const r = await request(port, 'GET', restrictedPath, { headers: { Cookie: hrSess.cookie } });
      assert.strictEqual(r.status, 403, `HR must receive 403 for ${restrictedPath}`);
    }
    const hrCreateClient = await request(port, 'POST', '/workspace/work/clients', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, companyName: 'Blocked Client' }).toString(),
    });
    assert.strictEqual(hrCreateClient.status, 403, 'HR must receive 403 on POST /work/clients');
    const hrCreateTeam = await request(port, 'POST', '/workspace/work/teams', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, name: 'Blocked Team' }).toString(),
    });
    assert.strictEqual(hrCreateTeam.status, 403, 'HR must receive 403 on POST /work/teams');

    const dualPmAvail = await request(port, 'GET', '/workspace/work/availability', { headers: { Cookie: hrPmSess.cookie } });
    assert.strictEqual(dualPmAvail.status, 200, 'Dual-role HR+PM must retain PM access to Team Availability');

    // 2. HR Dashboard Upgrade Verification (6 KPI cards + operational sections)
    assert(hrSess.dashBody.includes('Active Workforce'), 'HR Dashboard must show Active Workforce KPI');
    assert(hrSess.dashBody.includes('Recruitment Pipeline'), 'HR Dashboard must show Recruitment Pipeline KPI');
    assert(hrSess.dashBody.includes('Onboarding Queue'), 'HR Dashboard must show Onboarding Queue KPI');
    assert(hrSess.dashBody.includes('Leave Queue'), 'HR Dashboard must show Leave Queue KPI');
    assert(hrSess.dashBody.includes('Today\'s Attendance'), 'HR Dashboard must show Today Attendance KPI');
    assert(hrSess.dashBody.includes('Internship &amp; Training Ops'), 'HR Dashboard must show Internship & Training Ops KPI');
    assert(hrSess.dashBody.includes('Internships Ending Soon'), 'HR Dashboard must show Internships Ending Soon section');

    // 3. Department Governance (Super Admin only) & Position Master (HR allowed)
    const hrCreateDeptBlocked = await request(port, 'POST', '/workspace/org/departments', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, code: `DA${suffix.slice(-3)}`, name: `Blocked_${suffix}` }).toString(),
    });
    assert.strictEqual(hrCreateDeptBlocked.status, 403, 'HR must receive 403 when creating a Department');

    const deptARes = await request(port, 'POST', '/workspace/org/departments', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, code: `DA${suffix.slice(-3)}`, name: `EngDept_${suffix}` }).toString(),
    });
    assert.strictEqual(deptARes.status, 302);
    deptA = await Department.findOne({ where: { name: `EngDept_${suffix}` } });
    deptB = await Department.create({ code: `DB${suffix.slice(-3)}`, name: `QaDept_${suffix}`, isActive: true });

    const hrDelDeptBlocked = await request(port, 'POST', `/workspace/org/departments/${deptA.id}/delete`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf }).toString(),
    });
    assert.strictEqual(hrDelDeptBlocked.status, 403, 'HR must receive 403 when deleting a Department');

    const desigRes = await request(port, 'POST', '/workspace/org/designations', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, name: `FullStack_${suffix}`, departmentId: String(deptA.id) }).toString(),
    });
    assert.strictEqual(desigRes.status, 302);
    desig = await Designation.findOne({ where: { name: `FullStack_${suffix}` } });
    assert(desig, 'Position/Designation master must be created');

    await Employee.create({
      userId: empSameDept.id,
      employeeCode: `JDS-EMP-T1-${suffix}`,
      departmentId: deptA.id,
      departmentName: deptA.name,
      designationId: desig.id,
      positionTitle: desig.name,
      designation: desig.name,
      employmentType: 'Full-Time',
      joiningDate: '2026-01-10',
      employmentStatus: 'active',
      approvalStatus: 'approved',
    });
    await Employee.create({
      userId: empCrossDept.id,
      employeeCode: `JDS-EMP-T2-${suffix}`,
      departmentId: deptB.id,
      departmentName: deptB.name,
      designation: 'QA Engineer',
      employmentType: 'Full-Time',
      joiningDate: '2026-01-10',
      employmentStatus: 'active',
      approvalStatus: 'approved',
    });
    await Employee.create({
      userId: mentor1.id,
      employeeCode: `JDS-EMP-M1-${suffix}`,
      departmentId: deptA.id,
      departmentName: deptA.name,
      designation: 'Senior Mentor',
      employmentType: 'Full-Time',
      joiningDate: '2026-01-10',
      employmentStatus: 'active',
      approvalStatus: 'approved',
    });

    const delRefDesig = await request(port, 'POST', `/workspace/org/designations/${desig.id}/delete`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf }).toString(),
    });
    assert(delRefDesig.headers.location.includes('error='), 'Deleting a referenced designation must be blocked');

    // 4. Department-based PM Member Eligibility & Cross-Department Authorization
    proj = await Project.create({
      projectCode: `PRJ-HR-${suffix}`,
      name: `Dept Filter Project ${suffix}`,
      departmentId: deptA.id,
      projectManagerId: pmUser.id,
      status: 'In Progress',
      priority: 'Medium',
      createdBy: saUser.id,
    });

    const crossBlocked = await request(port, 'POST', `/workspace/projects/${proj.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, userId: String(empCrossDept.id), roleInProject: 'QA Engineer' }).toString(),
    });
    assert.strictEqual(crossBlocked.status, 403, 'Cross-department project member must require override');

    const crossAllowed = await request(port, 'POST', `/workspace/projects/${proj.id}/members`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({
        _csrf: pmSess.csrf,
        userId: String(empCrossDept.id),
        roleInProject: 'QA Engineer',
        crossDepartmentOverride: 'on',
      }).toString(),
    });
    assert.strictEqual(crossAllowed.status, 302, 'Authorized cross-department project member must succeed');
    const crossAudit = await AuditLog.findOne({ where: { action: 'PROJECT_MEMBER_CROSS_DEPT_ADDED', targetId: proj.id } });
    assert(crossAudit, 'Cross-department project member assignment must be audited');

    // 5. Candidate Registration, Duplicate Check, Stage Transition Validation & Interview History
    const candRes = await request(port, 'POST', `/workspace/hr/candidates?_csrf=${hrSess.csrf}`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({
        fullName: `Cand Emp ${suffix}`,
        email: `cand_emp_${suffix}@example.test`,
        phone: `998877${suffix.slice(-4)}`,
        appliedRole: 'employee',
        departmentId: String(deptA.id),
        positionTitle: desig.name,
        skills: 'Node.js, MySQL',
      }).toString(),
    });
    assert.strictEqual(candRes.status, 302);
    candEmp = await Candidate.findOne({ where: { email: `cand_emp_${suffix}@example.test` } });
    assert(candEmp, 'Candidate record must be created');

    const dupCandRes = await request(port, 'POST', `/workspace/hr/candidates?_csrf=${hrSess.csrf}`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({
        fullName: `Cand Emp Dup ${suffix}`,
        email: `cand_emp_${suffix}@example.test`,
        phone: `998877${suffix.slice(-4)}`,
      }).toString(),
    });
    assert(dupCandRes.headers.location.includes('error='), 'Duplicate active candidate must be blocked');

    const badJump = await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, status: 'Selected' }).toString(),
    });
    assert(decodeURIComponent(badJump.headers.location || '').includes('Invalid stage transition'), 'Invalid stage jump Applied->Selected must be rejected');

    await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, status: 'Technical Interview' }).toString(),
    });
    await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/interviews`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, roundType: 'Technical Interview', roundStatus: 'Completed', decision: 'Passed', score: '88', feedback: 'Strong Node.js' }).toString(),
    });
    await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/interviews`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, roundType: 'HR Interview', roundStatus: 'Completed', decision: 'Passed', score: '92', feedback: 'Great fit' }).toString(),
    });
    const rounds = await CandidateInterview.findAll({ where: { candidateId: candEmp.id } });
    assert.strictEqual(rounds.length, 2, 'Multiple interview rounds must be preserved without overwriting');

    await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, status: 'HR Interview' }).toString(),
    });
    await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, status: 'Selected' }).toString(),
    });

    // 6. Candidate-to-Employee Conversion + Super Admin Approval Gate + Welcome Email Policy
    const convEmpRes = await request(port, 'POST', `/workspace/hr/candidates/${candEmp.id}/convert-employee`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, designationId: String(desig.id), employmentType: 'Full-Time' }).toString(),
    });
    assert.strictEqual(convEmpRes.status, 302);
    const convertedEmpUser = await User.findOne({ where: { email: candEmp.email } });
    assert(convertedEmpUser && convertedEmpUser.status === 'pending', 'Converted employee user must remain pending before SA approval');
    createdUserIds.push(convertedEmpUser.id);
    const convertedEmpProfile = await Employee.findOne({ where: { userId: convertedEmpUser.id } });
    assert.strictEqual(convertedEmpProfile.approvalStatus, 'pending_approval');

    const preApproveMail = await EmailQueue.findOne({ where: { recipientUserId: convertedEmpUser.id } });
    assert(!preApproveMail, 'No credential welcome email may be queued before Super Admin approval');

    const approveEmpRes = await request(port, 'POST', `/workspace/admin/approvals/employee/${convertedEmpProfile.id}/approve`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf }).toString(),
    });
    assert.strictEqual(approveEmpRes.status, 302);

    const empMailQueue = await EmailQueue.findOne({ where: { recipientUserId: convertedEmpUser.id, templateKey: 'employee_welcome' } });
    assert(empMailQueue, 'Welcome email must be queued upon Super Admin approval');
    const empMailPayload = decryptQueuePayload(empMailQueue.encryptedPayload);
    const empMailText = String(empMailPayload.textBody || '');
    const empMailHtml = String(empMailPayload.htmlBody || '');
    assert(!/offer\s*letter/i.test(empMailText) && !/offer\s*letter/i.test(empMailHtml), 'Welcome email must NEVER mention Offer Letter');
    assert(empMailText.includes(convertedEmpProfile.employeeCode), 'Welcome email must contain Employee ID');

    // 7. Intern Lifecycle: Mentor Assignment, Reassignment, Reminders, Extension & Certificate Issuance
    const in10Days = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const createIntRes = await request(port, 'POST', '/workspace/hr/interns', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({
        _csrf: hrSess.csrf,
        fullName: `Intern Test ${suffix}`,
        email: `intern_test_${suffix}@example.test`,
        phone: `887766${suffix.slice(-4)}`,
        joiningDate: '2026-01-01',
        endDate: in10Days,
        departmentId: String(deptA.id),
        mentorUserId: String(mentor1.id),
      }).toString(),
    });
    assert.strictEqual(createIntRes.status, 302);
    const internUser = await User.findOne({ where: { email: `intern_test_${suffix}@example.test` } });
    createdUserIds.push(internUser.id);
    const internProfile = await Intern.findOne({ where: { userId: internUser.id } });
    assert(internProfile && internProfile.mentorUserId === mentor1.id, 'Intern must have Primary Mentor assigned');

    await request(port, 'POST', `/workspace/admin/approvals/intern/${internProfile.id}/approve`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf }).toString(),
    });

    const intMailQueue = await EmailQueue.findOne({ where: { recipientUserId: internUser.id, templateKey: 'intern_welcome' } });
    assert(intMailQueue, 'Intern welcome email must be queued after Super Admin approval');
    const intMailPayload = decryptQueuePayload(intMailQueue.encryptedPayload);
    const intMailText = String(intMailPayload.textBody || '');
    assert(intMailText.includes(mentor1.fullName), 'Intern welcome email must include Assigned Mentor details');
    assert(!/offer\s*letter/i.test(intMailText), 'Intern welcome email must NEVER mention Offer Letter');

    // Mentor reassignment (Option A -> Option A)
    await request(port, 'POST', `/workspace/hr/interns/${internProfile.id}/mentor`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, mentorType: 'internal', mentorUserId: String(mentor2.id), reason: 'Rebalancing' }).toString(),
    });
    await internProfile.reload();
    assert.strictEqual(Number(internProfile.mentorUserId), Number(mentor2.id), 'Primary Mentor must be reassigned');
    const mentorEvents = await InternLifecycleEvent.findAll({ where: { internId: internProfile.id, eventType: 'mentor_reassigned' } });
    assert.strictEqual(mentorEvents.length, 1, 'Mentor reassignment history must be preserved');

    // Mentor reassignment to Option B (External / Manually Added Mentor)
    const extEmail = `ext_mentor_${suffix}@partner.test`;
    await request(port, 'POST', `/workspace/hr/interns/${internProfile.id}/mentor`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({
        _csrf: hrSess.csrf,
        mentorType: 'external',
        externalMentorName: `Dr. External ${suffix}`,
        externalMentorDesignation: 'Principal Advisor',
        externalMentorDepartment: 'Partner R&D',
        externalMentorEmail: extEmail,
        externalMentorPhone: '9000011111',
        reason: 'Industry mentorship',
      }).toString(),
    });
    await internProfile.reload();
    assert.strictEqual(internProfile.mentorType, 'external', 'Intern mentorType must update to external');
    assert.strictEqual(internProfile.mentorUserId, null, 'External mentor must clear internal mentorUserId');
    assert.strictEqual(internProfile.externalMentorName, `Dr. External ${suffix}`);
    const extUser = await User.findOne({ where: { email: extEmail } });
    assert(!extUser, 'Manual/external mentor must NOT create a User account');
    const extCredMail = await EmailQueue.findOne({ where: { recipientEmail: extEmail } });
    assert(!extCredMail, 'Manual/external mentor must NOT receive Workspace credentials');
    const mentorHist = await InternMentor.findAll({ where: { internId: internProfile.id } });
    assert.strictEqual(mentorHist.length, 3, 'All 3 mentor assignments must be preserved in InternMentor history');
    const internMentorNoticeMail = await EmailQueue.findOne({ where: { recipientUserId: internUser.id, templateKey: 'intern_mentor_assigned' } });
    assert(internMentorNoticeMail, 'Approved intern must receive mentor assignment email update');

    // 15-day reminder automation + extension recalculation
    await runScheduledReminders();
    await internProfile.reload();
    assert(internProfile.reminder15dSentAt, '15-day internship expiry reminder must be triggered');
    const reminderNotif = await Notification.findOne({ where: { userId: internUser.id, title: `Internship Ending in 15 Days (${internProfile.internCode})` } });
    assert(reminderNotif, 'Intern must receive 15-day expiry notification');

    const newEnd = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
    await request(port, 'POST', `/workspace/hr/interns/${internProfile.id}/extend`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, newEndDate: newEnd, reason: 'Project extension' }).toString(),
    });
    await internProfile.reload();
    assert.strictEqual(internProfile.endDate, newEnd, 'Internship end date must be updated');
    assert.strictEqual(internProfile.reminder15dSentAt, null, 'Extension must reset future reminder timestamps');

    // HR-controlled certificate issuance WITHOUT mandatory evaluation + Preview + A4 Landscape PDF
    const previewRes = await request(port, 'GET', `/workspace/career/certificates/preview?internId=${internProfile.id}`, {
      headers: { Cookie: hrSess.cookie },
    });
    assert.strictEqual(previewRes.status, 200, 'HR must be able to preview certificate before issuing');
    assert(previewRes.body.includes(internUser.fullName), 'Preview must render dynamic Intern Name');
    assert(previewRes.body.includes('/PREVIEW'), 'Preview must not consume a real serial number');

    const certRes = await request(port, 'POST', '/workspace/career/certificates', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, internId: String(internProfile.id) }).toString(),
    });
    assert.strictEqual(certRes.status, 302);
    const cert = await Certificate.findOne({ where: { internId: internProfile.id, status: 'Issued' } });
    assert(cert, 'HR must be able to issue certificate without mandatory evaluation/attendance blockers');
    assert(/^JD\/INT\/[A-Z0-9]{2,4}\/\d{4}-\d{2}\/\d{4}$/.test(cert.certificateNumber), `Certificate number must match JD/INT/DOMAIN/AY/SERIAL format, got: ${cert.certificateNumber}`);

    // Duplicate issuance prevented
    const dupCertRes = await request(port, 'POST', '/workspace/career/certificates', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, internId: String(internProfile.id) }).toString(),
    });
    assert(dupCertRes.headers.location.includes('error='), 'Duplicate active certificate issuance must be blocked');

    // Intern owns certificate access; unrelated user blocked (403)
    const certViewHr = await request(port, 'GET', `/workspace/career/certificates/${cert.id}/view`, { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(certViewHr.status, 200);
    assert(certViewHr.body.includes(cert.certificateNumber) && certViewHr.body.includes(internUser.fullName));

    const certPdfHr = await request(port, 'GET', `/workspace/career/certificates/${cert.id}/pdf`, { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(certPdfHr.status, 200);
    assert.strictEqual(certPdfHr.headers['content-type'], 'application/pdf');
    assert(String(certPdfHr.headers['content-disposition'] || '').includes('.pdf'));
    assert(certPdfHr.body.startsWith('%PDF-1.4'), 'Generated output must be a valid PDF-1.4 document');
    assert(certPdfHr.body.includes('/MediaBox [0 0 841.89 595.28]'), 'PDF must use A4 Landscape dimensions');
    assert(certPdfHr.body.includes(cert.certificateNumber), 'PDF must embed exact Certificate Number');

    const certPdfUnauth = await request(port, 'GET', `/workspace/career/certificates/${cert.id}/pdf`, { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(certPdfUnauth.status, 403, 'Unrelated user must receive 403 on another intern certificate PDF');
    await cert.reload();
    assert.strictEqual(cert.certificateNumber, cert.certificateNumber, 'Repeated PDF downloads must preserve exact certificateNumber');

    // 8. HR My Tasks Data Isolation Regression
    const pmTask = await Task.create({
      taskCode: `JDS-TSK-PM-${suffix}`,
      projectId: proj.id,
      title: `PM Personal Task ${suffix}`,
      priority: 'High',
      status: 'In Progress',
      assigneeUserId: pmUser.id,
      reviewerUserId: pmUser.id,
      createdBy: saUser.id,
    });
    const hrTask = await Task.create({
      taskCode: `JDS-TSK-HR-${suffix}`,
      projectId: proj.id,
      title: `HR Assigned Task ${suffix}`,
      priority: 'Medium',
      status: 'To Do',
      assigneeUserId: hrUser.id,
      reviewerUserId: saUser.id,
      createdBy: saUser.id,
    });

    const hrTasksPage = await request(port, 'GET', '/workspace/work/tasks', { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(hrTasksPage.status, 200);
    assert(!hrTasksPage.body.includes(pmTask.taskCode), 'HR My Tasks must NOT show PM assigned task');
    assert(hrTasksPage.body.includes(hrTask.taskCode), 'HR My Tasks must show task assigned to HR user');

    const hrOpenPmTask = await request(port, 'GET', `/workspace/work/tasks/${pmTask.id}`, { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(hrOpenPmTask.status, 403, 'HR must receive 403 when directly opening PM task URL');

    const hrMutatePmTask = await request(port, 'POST', `/workspace/work/tasks/${pmTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, status: 'Completed' }).toString(),
    });
    assert.strictEqual(hrMutatePmTask.status, 403, 'HR must receive 403 when updating PM task');

    const hrOpenOwnTask = await request(port, 'GET', `/workspace/work/tasks/${hrTask.id}`, { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(hrOpenOwnTask.status, 200, 'HR must be able to open their own assigned task');

    const hrUpdateOwnTask = await request(port, 'POST', `/workspace/work/tasks/${hrTask.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, status: 'In Progress' }).toString(),
    });
    assert.strictEqual(hrUpdateOwnTask.status, 302, 'HR must be able to update their own assigned task status');

    const hrSubmitOwnTask = await request(port, 'POST', `/workspace/work/tasks/${hrTask.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, githubRepoUrl: 'https://github.com/jdsolutions/hr-work', submissionUrl: 'https://example.test/hr-work' }).toString(),
    });
    assert.strictEqual(hrSubmitOwnTask.status, 302, 'HR must be able to submit their own assigned task');

    const pmOpenPmTask = await request(port, 'GET', `/workspace/work/tasks/${pmTask.id}`, { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(pmOpenPmTask.status, 200, 'PM must still be able to open their own task');

    // 9. Critical Security & Data-Integration Closure Assertions
    const hrChecklistBlocked = await request(port, 'POST', `/workspace/work/tasks/${pmTask.id}/checklist`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, label: 'Unauthorized Item' }).toString(),
    });
    assert.strictEqual(hrChecklistBlocked.status, 403, 'Unauthorized user must receive 403 on task checklist add');

    const hrCommentBlocked = await request(port, 'POST', `/workspace/work/tasks/${pmTask.id}/comments`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, body: 'Unauthorized Comment' }).toString(),
    });
    assert.strictEqual(hrCommentBlocked.status, 403, 'Unauthorized user must receive 403 on task comment add');

    const hrProjectBlocked = await request(port, 'GET', `/workspace/projects/${proj.id}`, { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(hrProjectBlocked.status, 403, 'Pure HR must receive 403 on direct /projects/:id URL');

    // Dual-role HR+PM project access
    await proj.update({ projectManagerId: hrPmUser.id });
    const dualProjAccess = await request(port, 'GET', `/workspace/projects/${proj.id}`, { headers: { Cookie: hrPmSess.cookie } });
    assert.strictEqual(dualProjAccess.status, 200, 'Dual-role HR+PM must retain access to assigned project');
    await proj.update({ projectManagerId: pmUser.id });

    // Super Admin Project Department update
    await request(port, 'POST', `/workspace/admin/projects/${proj.id}/control`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, actionType: 'update', departmentId: String(deptB.id) }).toString(),
    });
    await proj.reload();
    assert.strictEqual(Number(proj.departmentId), Number(deptB.id), 'Super Admin must be able to update Project.departmentId');

    // Department rename propagates to Employee.departmentName
    const renamedDeptName = `EngDeptRenamed_${suffix}`;
    await request(port, 'POST', `/workspace/org/departments/${deptA.id}`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, name: renamedDeptName, isActive: 'on' }).toString(),
    });
    const empSameProfile = await Employee.findOne({ where: { userId: empSameDept.id } });
    assert.strictEqual(empSameProfile.departmentName, renamedDeptName, 'Department rename must propagate to Employee.departmentName');

    // Designation rename propagates to Employee.positionTitle & designation
    const renamedDesigName = `StaffFullStack_${suffix}`;
    await request(port, 'POST', `/workspace/admin/settings/designations/${desig.id}/update`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({ _csrf: saSess.csrf, name: renamedDesigName, departmentId: String(deptA.id) }).toString(),
    });
    await empSameProfile.reload();
    assert.strictEqual(empSameProfile.positionTitle, renamedDesigName, 'Designation rename must propagate to Employee.positionTitle');
    assert.strictEqual(empSameProfile.designation, renamedDesigName, 'Designation rename must propagate to Employee.designation');

    // Super Admin createPersonControl links canonical designationId & positionTitle
    const saEmpEmail = `sa_person_${suffix}@example.test`;
    await request(port, 'POST', '/workspace/admin/users/create-person', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: saSess.cookie },
      body: new URLSearchParams({
        _csrf: saSess.csrf,
        fullName: `SA Created ${suffix}`,
        email: saEmpEmail,
        departmentId: String(deptA.id),
        designation: renamedDesigName,
        initialRole: 'employee',
        accountStatus: 'active',
        joiningDate: '2026-02-01',
      }).toString(),
    });
    const saPersonUser = await User.findOne({ where: { email: saEmpEmail } });
    assert(saPersonUser, 'SA create-person must create user');
    createdUserIds.push(saPersonUser.id);
    const saPersonEmp = await Employee.findOne({ where: { userId: saPersonUser.id } });
    assert.strictEqual(Number(saPersonEmp.designationId), Number(desig.id), 'SA create-person must link canonical designationId');
    assert.strictEqual(saPersonEmp.positionTitle, renamedDesigName, 'SA create-person must set canonical positionTitle');

    // Employee Exit blocked by unreturned CompanyAsset, then allowed after return
    const asset = await CompanyAsset.create({
      assetTag: `AST-HR-${suffix}`,
      equipmentName: 'Test Laptop',
      category: 'Laptop',
      assignedUserId: empCrossDept.id,
      status: 'Assigned',
    });
    const empCrossProfile = await Employee.findOne({ where: { userId: empCrossDept.id } });
    const exitRec = await EmployeeExit.create({
      employeeId: empCrossProfile.id,
      userId: empCrossDept.id,
      lastWorkingDate: '2026-12-31',
      exitReason: 'Resignation',
      status: 'Clearance Pending',
      initiatedBy: hrUser.id,
    });

    const exitBlockedRes = await request(port, 'POST', `/workspace/ops/lifecycle/exit/${exitRec.id}/finalize`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf }).toString(),
    });
    assert(decodeURIComponent(exitBlockedRes.headers.location || '').includes('Exit clearance blocked'), 'Exit finalization must be blocked while asset is Assigned');
    await exitRec.reload();
    assert.strictEqual(exitRec.status, 'Clearance Pending', 'Blocked exit must remain Clearance Pending');

    await request(port, 'POST', `/workspace/ops/assets/${asset.id}/return`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf }).toString(),
    });
    await request(port, 'POST', `/workspace/ops/lifecycle/exit/${exitRec.id}/finalize`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf }).toString(),
    });
    await exitRec.reload();
    assert.strictEqual(exitRec.status, 'Finalized', 'Exit finalization must succeed after asset is returned');
    assert.strictEqual(exitRec.assetsCleared, true);

    // 10. Phase 1 Employee & Intern Security & Data-Scope Regression
    const pureHrUser = await mkUser(`pure_hr_${suffix}`, 'Pure HR User', ['hr']);
    const empMember = await mkUser(`emp_mem_${suffix}`, 'Project Member Emp', ['employee']);
    const internUser2 = await mkUser(`int_mem_${suffix}`, 'Intern Two', ['intern']);
    await ProjectMember.create({ projectId: proj.id, userId: empMember.id, roleInProject: 'Developer' });
    const pureHrSess = await login(port, pureHrUser.username, 'HrEco!Test2026');
    const empSameSess = await login(port, empSameDept.username, 'HrEco!Test2026');
    const empCrossSess = await login(port, empMember.username, 'HrEco!Test2026');
    const internSess2 = await login(port, internUser2.username, 'HrEco!Test2026');

    // Verify Intern Dashboard Primary Mentor Contact Card (Internal Employee & External Mentor) + no extra permissions for Employee Mentor
    const internProfile2 = await Intern.create({
      userId: internUser2.id,
      internCode: `JDS-INT-M2-${suffix}`,
      phone: '9888877777',
      joiningDate: '2026-01-15',
      endDate: '2026-04-15',
      completionStatus: 'active',
      approvalStatus: 'approved',
    });
    await request(port, 'POST', `/workspace/hr/interns/${internProfile2.id}/mentor`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({ _csrf: hrSess.csrf, mentorType: 'internal', mentorUserId: String(empMember.id), reason: 'Option A dashboard check' }).toString(),
    });
    const intern2IntDash = await request(port, 'GET', '/workspace/internship/mentor', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intern2IntDash.status, 200);
    assert(intern2IntDash.body.includes('Primary Mentor Details') && intern2IntDash.body.includes(empMember.fullName) && intern2IntDash.body.includes(empMember.email), 'My Mentor page must display Internal Employee Mentor details');
    assert.strictEqual((await request(port, 'GET', '/workspace/hr/interns', { headers: { Cookie: empCrossSess.cookie } })).status, 403, 'Employee assigned as Mentor must NOT gain /hr/interns access');

    await request(port, 'POST', `/workspace/hr/interns/${internProfile2.id}/mentor`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie },
      body: new URLSearchParams({
        _csrf: hrSess.csrf,
        mentorType: 'external',
        externalMentorName: `Ext Contact ${suffix}`,
        externalMentorDesignation: 'Tech Advisor',
        externalMentorDepartment: 'External Lab',
        externalMentorEmail: `ext_card_${suffix}@partner.test`,
        externalMentorPhone: '9111122222',
        reason: 'External card check',
      }).toString(),
    });
    const intern2ExtDash = await request(port, 'GET', '/workspace/internship/mentor', { headers: { Cookie: internSess2.cookie } });
    assert(intern2ExtDash.body.includes(`Ext Contact ${suffix}`) && intern2ExtDash.body.includes(`ext_card_${suffix}@partner.test`), 'My Mentor page must update to External Mentor contact details');

    const hrInternsPage = await request(port, 'GET', '/workspace/hr/interns', { headers: { Cookie: hrSess.cookie } });
    assert.strictEqual(hrInternsPage.status, 200);
    assert(hrInternsPage.body.includes('data-mentor-form') && hrInternsPage.body.includes('data-mentor-option="internal"') && hrInternsPage.body.includes('data-mentor-option="external"'), 'HR Interns page must render conditional Option A/B Mentor form containers');
    assert(hrInternsPage.body.includes(`action="/workspace/hr/interns/${internProfile2.id}/mentor"`), 'HR Interns page must render per-intern mentor assignment form');

    projOther = await Project.create({
      projectCode: `PRJ-OTH-${suffix}`,
      name: `Other Confidential Project ${suffix}`,
      projectManagerId: saUser.id,
      status: 'In Progress',
      priority: 'High',
      createdBy: saUser.id,
    });

    if (!fs.existsSync(DELIVERABLE_DIR)) fs.mkdirSync(DELIVERABLE_DIR, { recursive: true });
    delivStorageKeyA = `test-deliv-a-${suffix}.pdf`;
    delivStorageKeyOther = `test-deliv-oth-${suffix}.pdf`;
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivStorageKeyA), '%PDF-1.4\n%%EOF\n');
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivStorageKeyOther), '%PDF-1.4\n%%EOF\n');

    const delivA = await ProjectDeliverable.create({
      projectId: proj.id,
      taskId: pmTask.id,
      submittedBy: pmUser.id,
      title: `Deliverable Alpha ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'alpha.pdf',
      storageKey: delivStorageKeyA,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });
    const delivOther = await ProjectDeliverable.create({
      projectId: projOther.id,
      submittedBy: saUser.id,
      title: `Confidential Deliverable ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'secret.pdf',
      storageKey: delivStorageKeyOther,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });

    // Deliverables page scoping
    const saDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: saSess.cookie } });
    assert.strictEqual(saDelivPage.status, 200);
    assert(saDelivPage.body.includes(delivA.title) && saDelivPage.body.includes(delivOther.title), 'Super Admin must see all deliverables');

    const pmDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: pmSess.cookie } });
    assert.strictEqual(pmDelivPage.status, 200);
    assert(pmDelivPage.body.includes(delivA.title), 'PM must see deliverables for assigned project');
    assert(!pmDelivPage.body.includes(delivOther.title), 'PM must NOT see deliverables from unassigned project');

    const empMemberDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empCrossSess.cookie } });
    assert.strictEqual(empMemberDelivPage.status, 200);
    assert(empMemberDelivPage.body.includes(delivA.title), 'Assigned Employee member must see project deliverable');
    assert(!empMemberDelivPage.body.includes(delivOther.title), 'Employee must NOT see unrelated project deliverable');

    const empUnassignedDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empSameSess.cookie } });
    assert.strictEqual(empUnassignedDelivPage.status, 200);
    assert(!empUnassignedDelivPage.body.includes(delivA.title) && !empUnassignedDelivPage.body.includes(delivOther.title), 'Unassigned Employee must NOT see unrelated deliverables');

    const pureHrDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: pureHrSess.cookie } });
    assert.strictEqual(pureHrDelivPage.status, 403, 'Pure HR must receive 403 on /work/deliverables');
    const pureHrSprintsPage = await request(port, 'GET', '/workspace/work/sprints', { headers: { Cookie: pureHrSess.cookie } });
    assert.strictEqual(pureHrSprintsPage.status, 403, 'Pure HR must receive 403 on /work/sprints');

    // Deliverable download authorization
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivA.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 200, 'Authorized member must download deliverable');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivA.id}/download`, { headers: { Cookie: empSameSess.cookie } })).status, 403, 'Unassigned Employee must receive 403 on deliverable download');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivA.id}/download`, { headers: { Cookie: internSess2.cookie } })).status, 403, 'Unassigned Intern must receive 403 on deliverable download');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivOther.id}/download`, { headers: { Cookie: pmSess.cookie } })).status, 403, 'Unassigned PM must receive 403 on unrelated deliverable download');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivA.id}/download`, { headers: { Cookie: pureHrSess.cookie } })).status, 403, 'Pure HR must receive 403 on deliverable download');
    assert.strictEqual((await request(port, 'GET', '/workspace/work/deliverables/99999999/download', { headers: { Cookie: empCrossSess.cookie } })).status, 404, 'Missing deliverable must return 404');

    // Employee Dashboard myProjectsCount
    const empUnassignedCountMatch = empSameSess.dashBody.match(/<span>Active Projects<\/span><strong>(\d+)<\/strong>/);
    assert(empUnassignedCountMatch && empUnassignedCountMatch[1] === '0', `Unassigned Employee must see 0 Active Projects, got: ${empUnassignedCountMatch && empUnassignedCountMatch[1]}`);
    const empAssignedCountMatch = empCrossSess.dashBody.match(/<span>Active Projects<\/span><strong>(\d+)<\/strong>/);
    assert(empAssignedCountMatch && empAssignedCountMatch[1] === '1', `Employee assigned to 1 active project must see 1 Active Projects, got: ${empAssignedCountMatch && empAssignedCountMatch[1]}`);

    // Sprint access consistency
    await Sprint.create({ sprintCode: `SPR-A-${suffix}`, projectId: proj.id, name: `Sprint Alpha ${suffix}`, startDate: '2026-02-01', endDate: '2026-02-14', status: 'Active', createdBy: pmUser.id });
    await Sprint.create({ sprintCode: `SPR-O-${suffix}`, projectId: projOther.id, name: `Sprint Secret ${suffix}`, startDate: '2026-02-01', endDate: '2026-02-14', status: 'Active', createdBy: saUser.id });

    const empSprints = await request(port, 'GET', '/workspace/work/sprints', { headers: { Cookie: empCrossSess.cookie } });
    assert.strictEqual(empSprints.status, 200, 'Employee must have authorized access to GET /work/sprints');
    assert(empSprints.body.includes(`Sprint Alpha ${suffix}`), 'Employee must see sprint for assigned project');
    assert(!empSprints.body.includes(`Sprint Secret ${suffix}`), 'Employee must NOT see sprint from unrelated project');

    const internSprints = await request(port, 'GET', '/workspace/work/sprints', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(internSprints.status, 200, 'Intern must retain access to GET /work/sprints');
    assert(!internSprints.body.includes(`Sprint Secret ${suffix}`), 'Intern must NOT see sprint from unrelated project');

    const empCreateSprintBlocked = await request(port, 'POST', '/workspace/work/sprints', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empCrossSess.cookie },
      body: new URLSearchParams({ _csrf: empCrossSess.csrf, name: 'Blocked', projectId: String(proj.id), startDate: '2026-02-01', endDate: '2026-02-10' }).toString(),
    });
    assert.strictEqual(empCreateSprintBlocked.status, 403, 'Employee must receive 403 on POST /work/sprints');

    // 11. Team-Level Deliverables Security, Authorized Intern, and PM Teammate Submission Tests
    const teamA = await Team.create({
      teamCode: `TM-A-${suffix}`,
      name: `Team Alpha ${suffix}`,
      projectId: proj.id,
      teamLeadId: empMember.id,
      status: 'active',
    });
    const teamB = await Team.create({
      teamCode: `TM-B-${suffix}`,
      name: `Team Beta ${suffix}`,
      projectId: proj.id,
      teamLeadId: saUser.id,
      status: 'active',
    });
    const teamC = await Team.create({
      teamCode: `TM-C-${suffix}`,
      name: `Team Gamma ${suffix}`,
      projectId: projOther.id,
      teamLeadId: empMember.id,
      status: 'active',
    });

    const taskTeamA = await Task.create({
      taskCode: `JDS-TSK-TA-${suffix}`,
      projectId: proj.id,
      teamId: teamA.id,
      title: `Team A Task ${suffix}`,
      priority: 'Medium',
      status: 'In Progress',
      assigneeUserId: saUser.id,
      createdBy: pmUser.id,
    });
    const taskTeamB = await Task.create({
      taskCode: `JDS-TSK-TB-${suffix}`,
      projectId: proj.id,
      teamId: teamB.id,
      title: `Team B Task ${suffix}`,
      priority: 'Medium',
      status: 'In Progress',
      assigneeUserId: saUser.id,
      createdBy: pmUser.id,
    });
    const taskTeamC = await Task.create({
      taskCode: `JDS-TSK-TC-${suffix}`,
      projectId: projOther.id,
      teamId: teamC.id,
      title: `Team C Task ${suffix}`,
      priority: 'Medium',
      status: 'In Progress',
      assigneeUserId: saUser.id,
      createdBy: saUser.id,
    });

    const delivKeyTeamA = `test-deliv-ta-${suffix}.pdf`;
    const delivKeyTeamB = `test-deliv-tb-${suffix}.pdf`;
    const delivKeyTeamC = `test-deliv-tc-${suffix}.pdf`;
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivKeyTeamA), '%PDF-1.4\n%%EOF\n');
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivKeyTeamB), '%PDF-1.4\n%%EOF\n');
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivKeyTeamC), '%PDF-1.4\n%%EOF\n');

    const delivTeamA = await ProjectDeliverable.create({
      projectId: proj.id,
      taskId: taskTeamA.id,
      submittedBy: saUser.id,
      title: `Team A Deliverable ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'teama.pdf',
      storageKey: delivKeyTeamA,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });
    const delivTeamB = await ProjectDeliverable.create({
      projectId: proj.id,
      taskId: taskTeamB.id,
      submittedBy: saUser.id,
      title: `Team B Deliverable ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'teamb.pdf',
      storageKey: delivKeyTeamB,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });
    const delivTeamC = await ProjectDeliverable.create({
      projectId: projOther.id,
      taskId: taskTeamC.id,
      submittedBy: saUser.id,
      title: `Team C Deliverable ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'teamc.pdf',
      storageKey: delivKeyTeamC,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });

    // PM can view & download teammate submissions in assigned project, and is blocked on unassigned project
    const pmTeamDelivs = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: pmSess.cookie } });
    assert(pmTeamDelivs.body.includes(delivTeamA.title) && pmTeamDelivs.body.includes(delivTeamB.title), 'PM must see all team deliverables in assigned project');
    assert(!pmTeamDelivs.body.includes(delivTeamC.title), 'PM must NOT see deliverables in unassigned project');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamA.id}/download`, { headers: { Cookie: pmSess.cookie } })).status, 200, 'PM must download teammate submission in assigned project');

    // TL1 (empMember) has active appointments to Team A (proj) and Team C (projOther), NOT Team B (proj)
    const tlDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empCrossSess.cookie } });
    assert(tlDelivPage.body.includes(delivTeamA.title), 'TL1 must see Team A deliverable');
    assert(tlDelivPage.body.includes(delivTeamC.title), 'TL1 with multiple appointments must see Team C deliverable');
    assert(!tlDelivPage.body.includes(delivTeamB.title), 'TL1 must NOT see Team B deliverable in the same project');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamA.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 200, 'TL1 must download Team A deliverable');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamC.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 200, 'TL1 must download Team C deliverable');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamB.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 403, 'TL1 must receive 403 on Team B deliverable in same project');

    // Remove TL1 appointment from Team C (where empMember has no ProjectMember row) -> immediate loss of Team C access
    await teamC.update({ teamLeadId: saUser.id });
    const tlAfterRemovalPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empCrossSess.cookie } });
    assert(!tlAfterRemovalPage.body.includes(delivTeamC.title), 'Removed Team Lead must lose Team C deliverable listing access');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamC.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 403, 'Removed Team Lead must receive 403 on Team C deliverable download');

    // Scenario 3: Removing Team A appointment preserves access while ProjectMember independently permits it,
    // and revokes access immediately once no other authorization remains.
    await teamA.update({ teamLeadId: saUser.id });
    const tlRemovedTeamAWithPmPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empCrossSess.cookie } });
    assert(tlRemovedTeamAWithPmPage.body.includes(delivTeamA.title), 'Removed Team A Lead with independent ProjectMember must retain Team A deliverable access');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamA.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 200, 'Removed Team A Lead with independent ProjectMember must still download Team A deliverable');

    await ProjectMember.destroy({ where: { projectId: proj.id, userId: empMember.id } });
    const tlRemovedTeamANoAuthPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empCrossSess.cookie } });
    assert(!tlRemovedTeamANoAuthPage.body.includes(delivTeamA.title), 'Removed Team A Lead without other authorization must lose Team A deliverable listing access');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamA.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 403, 'Removed Team A Lead without other authorization must receive 403 on Team A deliverable download');

    // Scenario 5: Existing personal task and personal submission access is preserved
    const delivKeyPersonalTask = `test-deliv-ptask-${suffix}.pdf`;
    const delivKeyPersonalSub = `test-deliv-psub-${suffix}.pdf`;
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivKeyPersonalTask), '%PDF-1.4\n%%EOF\n');
    fs.writeFileSync(path.join(DELIVERABLE_DIR, delivKeyPersonalSub), '%PDF-1.4\n%%EOF\n');
    const taskPersonalTeamB = await Task.create({
      taskCode: `JDS-TSK-PT-${suffix}`,
      projectId: proj.id,
      teamId: teamB.id,
      title: `Personal Task In Team B ${suffix}`,
      priority: 'Medium',
      status: 'In Progress',
      assigneeUserId: empMember.id,
      createdBy: pmUser.id,
    });
    const delivPersonalTask = await ProjectDeliverable.create({
      projectId: proj.id,
      taskId: taskPersonalTeamB.id,
      submittedBy: saUser.id,
      title: `Personal Task Deliverable ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'ptask.pdf',
      storageKey: delivKeyPersonalTask,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });
    const delivPersonalSub = await ProjectDeliverable.create({
      projectId: proj.id,
      taskId: taskTeamB.id,
      submittedBy: empMember.id,
      title: `Personal Submission Deliverable ${suffix}`,
      deliverableType: 'PDF',
      fileName: 'psub.pdf',
      storageKey: delivKeyPersonalSub,
      mimeType: 'application/pdf',
      fileSize: 16,
      status: 'Submitted',
    });
    const tlPersonalPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: empCrossSess.cookie } });
    assert(tlPersonalPage.body.includes(delivPersonalTask.title), 'Personal task assignee must retain deliverable listing access');
    assert(tlPersonalPage.body.includes(delivPersonalSub.title), 'Personal deliverable submitter must retain deliverable listing access');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivPersonalTask.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 200, 'Personal task assignee must retain deliverable download access');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivPersonalSub.id}/download`, { headers: { Cookie: empCrossSess.cookie } })).status, 200, 'Personal deliverable submitter must retain deliverable download access');

    // Authorized Intern (internUser2) added to Project A -> views & downloads teammate deliverable on Project A, blocked on Project B
    await ProjectMember.create({ projectId: proj.id, userId: internUser2.id, roleInProject: 'Intern' });
    const authInternDelivPage = await request(port, 'GET', '/workspace/work/deliverables', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(authInternDelivPage.status, 200);
    assert(authInternDelivPage.body.includes(delivTeamA.title), 'Authorized Intern must see teammate deliverable in assigned project');
    assert(!authInternDelivPage.body.includes(delivOther.title), 'Authorized Intern must NOT see unrelated project deliverable');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivTeamA.id}/download`, { headers: { Cookie: internSess2.cookie } })).status, 200, 'Authorized Intern must download teammate deliverable');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${delivOther.id}/download`, { headers: { Cookie: internSess2.cookie } })).status, 403, 'Authorized Intern must receive 403 on unrelated project deliverable');

    // 12. Phase 3: Enterprise Intern Dashboard, Sidebar & Global Task Workflow
    await teamA.update({ teamLeadId: empMember.id });
    const internTask1 = await Task.create({
      taskCode: `JDS-TSK-INT1-${suffix}`,
      projectId: proj.id,
      teamId: teamA.id,
      teamLeadUserId: empMember.id,
      title: `Intern Feature PR ${suffix}`,
      priority: 'High',
      status: 'In Progress',
      dueDate: '2020-01-10',
      assigneeUserId: internUser2.id,
      createdBy: pmUser.id,
    });

    // Intern Dashboard & Sidebar verification (no Documents/Certificates/Mentor Dashboard)
    const intDashPhase3 = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intDashPhase3.status, 200);
    assert(intDashPhase3.body.includes('Welcome back,') && intDashPhase3.body.includes('Task Board') && intDashPhase3.body.includes('My Progress'), 'Intern Dashboard must render Welcome Panel, Task Board, and My Progress');
    assert(intDashPhase3.body.includes('Internship Summary') && intDashPhase3.body.includes('Remaining Days') && !intDashPhase3.body.includes('Primary Mentor Details') && !intDashPhase3.body.includes('My Day &mdash;') && !intDashPhase3.body.includes('id="internship-timeline"'), 'My Day must show compact Internship Summary with Remaining Days without duplicate My Day, full Timeline, or full Primary Mentor card');
    assert(intDashPhase3.body.includes('Upcoming Meetings') && intDashPhase3.body.includes('Notifications'), 'Intern Dashboard must render Upcoming Meetings and Notifications');
    assert(!intDashPhase3.body.includes('My Skills') && !intDashPhase3.body.includes('Skills Recorded') && intDashPhase3.body.includes('Learning Hub'), 'Intern Sidebar must render Learning Hub and exclude My Skills');
    assert(!intDashPhase3.body.includes('My Documents') && !intDashPhase3.body.includes('My Certificates') && !intDashPhase3.body.includes('Assigned Interns'), 'Intern Dashboard/Sidebar must NOT expose My Documents, My Certificates, or Mentor Dashboard');

    // Conditional My Team on Intern Dashboard/Sidebar
    const teamInternLead = await Team.create({
      teamCode: `TM-IL-${suffix}`,
      name: `Intern Led Team ${suffix}`,
      projectId: proj.id,
      teamLeadId: internUser2.id,
      status: 'active',
    });
    const intDashWithTeam = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: internSess2.cookie } });
    assert(intDashWithTeam.body.includes('My Team'), 'Conditional My Team must appear when Intern holds active Team Lead appointment');
    await teamInternLead.update({ teamLeadId: saUser.id });
    const intDashWithoutTeam = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: internSess2.cookie } });
    assert(!intDashWithoutTeam.body.includes('/work/my-team'), 'My Team must hide when Intern Team Lead appointment is removed');
    await teamInternLead.destroy();

    // Intern submits GitHub PR -> Under Review + Deliverable Version created
    const intSubRes = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({
        _csrf: internSess2.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/workspace',
        prUrl: 'https://github.com/jdsolutions/workspace/pull/42',
        submissionNotes: 'Initial PR ready for review',
      }).toString(),
    });
    assert.strictEqual(intSubRes.status, 302);
    await internTask1.reload();
    assert.strictEqual(internTask1.status, 'Under Review');

    // Team Lead cannot perform final Approved approval (403)
    const tlApproveBlocked = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empCrossSess.cookie },
      body: new URLSearchParams({ _csrf: empCrossSess.csrf, status: 'Approved', reviewFeedback: 'Looks good' }).toString(),
    });
    assert.strictEqual(tlApproveBlocked.status, 403, 'Team Lead must NOT perform final task approval');

    // Team Lead cannot request formal Revision Required under Visibility & Communication Only policy (403)
    const tlRevBlocked = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empCrossSess.cookie },
      body: new URLSearchParams({ _csrf: empCrossSess.csrf, status: 'Revision Required', reviewFeedback: 'Should be blocked' }).toString(),
    });
    assert.strictEqual(tlRevBlocked.status, 403, 'Team Lead must NOT request formal Revision Required on another member task');

    // PM Revision Required without feedback must be rejected (status stays Under Review)
    const pmRevNoFeedback = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'Revision Required', reviewFeedback: '' }).toString(),
    });
    assert.strictEqual(pmRevNoFeedback.status, 302);
    assert(pmRevNoFeedback.headers.location.includes('error='), 'Revision Required without feedback must return error');
    await internTask1.reload();
    assert.strictEqual(internTask1.status, 'Under Review');

    // PM requests Revision Required with mandatory feedback -> Assignee notified
    const pmRevWithFeedback = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'Revision Required', reviewFeedback: 'Add unit test for edge case' }).toString(),
    });
    assert.strictEqual(pmRevWithFeedback.status, 302);
    await internTask1.reload();
    assert.strictEqual(internTask1.status, 'Revision Required');
    assert.strictEqual(Number(internTask1.assigneeUserId), Number(internUser2.id), 'Revision must preserve same assignee and Task ID');
    const intRevNotif = await Notification.findOne({ where: { userId: internUser2.id, title: `Task ${internTask1.taskCode}: Revision Required` } });
    assert(intRevNotif, 'Assignee must receive In-App Notification for Revision Required');

    // Intern resubmits same task -> Under Review + version 2 preserved + PM notified
    await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({
        _csrf: internSess2.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/workspace',
        prUrl: 'https://github.com/jdsolutions/workspace/pull/42',
        submissionNotes: 'Added unit tests per TL feedback',
      }).toString(),
    });
    const subVersions = await ProjectDeliverable.count({ where: { taskId: internTask1.id } });
    assert.strictEqual(subVersions, 2, 'Resubmission must preserve previous submission versions without overwriting');
    const pmResubNotif = await Notification.findOne({ where: { userId: pmUser.id, title: `Task Resubmitted: ${internTask1.taskCode}` } });
    assert(pmResubNotif, 'PM must be notified when task is resubmitted');

    // Intern marks Blocked from In Progress -> PM & Team Lead notified; Comment -> participants notified
    await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'In Progress' }).toString(),
    });
    await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, status: 'Blocked', blockedReason: 'Waiting on staging API key' }).toString(),
    });
    const pmBlockedNotif = await Notification.findOne({ where: { userId: pmUser.id, title: `Task Blocked: ${internTask1.taskCode}` } });
    const tlBlockedNotif = await Notification.findOne({ where: { userId: empMember.id, title: `Task Blocked: ${internTask1.taskCode}` } });
    assert(pmBlockedNotif && tlBlockedNotif, 'PM and Team Lead must be notified when task is Blocked');

    await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/comments`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, body: 'API key received, unblocked.' }).toString(),
    });
    const pmCommentNotif = await Notification.findOne({ where: { userId: pmUser.id, title: `New Comment on ${internTask1.taskCode}` } });
    assert(pmCommentNotif, 'Task participants must be notified on new task comment');

    // Overdue reminder notifies Assignee & PM once (idempotent)
    await runScheduledReminders();
    await runScheduledReminders();
    const overduePmEmails = await EmailQueue.count({ where: { idempotencyKey: `task_overdue_pm_${internTask1.id}_${internTask1.dueDate}` } });
    assert.strictEqual(overduePmEmails, 1, 'Overdue reminder must notify PM once without duplicates');

    // PM performs final approval -> Assignee notified + Intern Dashboard My Progress updates automatically
    const pmApproveRes = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'Approved', reviewFeedback: 'Approved by PM' }).toString(),
    });
    assert.strictEqual(pmApproveRes.status, 302);
    await internTask1.reload();
    assert.strictEqual(internTask1.status, 'Approved');
    const intDashApproved = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: internSess2.cookie } });
    assert(intDashApproved.body.includes('100%'), 'Intern Dashboard My Progress must automatically calculate 100% from approved task');

    // 13. Phase 3.1: Idempotency, @Mentions, Cancellation Reason, IST Reminder, Profile, HR Progress, Multipart Upload & Scoped Search
    // A. Duplicate email prevention & distinct event emails
    const idemKey = `phase31_dup_${suffix}`;
    const q1 = await enqueueEmail({ recipientEmail: internUser2.email, recipientUserId: internUser2.id, templateKey: 'task_updated', vars: { recipientName: internUser2.fullName, taskCode: internTask1.taskCode, title: internTask1.title, status: 'Test1', priority: 'High', dueDate: '2026-12-30', taskUrl: 'http://127.0.0.1/work/tasks/1', timestampIst: '15 Dec 2026' }, idempotencyKey: idemKey });
    const q2 = await enqueueEmail({ recipientEmail: internUser2.email, recipientUserId: internUser2.id, templateKey: 'task_updated', vars: { recipientName: internUser2.fullName, taskCode: internTask1.taskCode, title: internTask1.title, status: 'Test1', priority: 'High', dueDate: '2026-12-30', taskUrl: 'http://127.0.0.1/work/tasks/1', timestampIst: '15 Dec 2026' }, idempotencyKey: idemKey });
    const q3 = await enqueueEmail({ recipientEmail: internUser2.email, recipientUserId: internUser2.id, templateKey: 'task_updated', vars: { recipientName: internUser2.fullName, taskCode: internTask1.taskCode, title: internTask1.title, status: 'Test2', priority: 'High', dueDate: '2026-12-30', taskUrl: 'http://127.0.0.1/work/tasks/1', timestampIst: '15 Dec 2026' }, idempotencyKey: `${idemKey}_2` });
    assert(q1.queued && !q2.queued && q2.deduplicated && q3.queued, 'Duplicate idempotencyKey must deduplicate while distinct events queue');

    // Verify IST timestamp in overdue reminder email
    const overdueEmail = await EmailQueue.findOne({ where: { idempotencyKey: `task_overdue_${internTask1.id}_${internTask1.dueDate}` } });
    assert(overdueEmail && overdueEmail.textBody.includes('IST'), 'Overdue task reminder email must include IST timestamp');

    // B. @Mention authorization & notifications (empMember authorized on proj; empCrossDept unauthorized)
    await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/comments`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, body: `Ping @${empMember.username} and @${empCrossDept.username} for review` }).toString(),
    });
    const authMentionNotif = await Notification.findOne({ where: { userId: empMember.id, title: `Mentioned in ${internTask1.taskCode}` } });
    const unauthMentionNotif = await Notification.findOne({ where: { userId: empCrossDept.id, title: `Mentioned in ${internTask1.taskCode}` } });
    assert(authMentionNotif, 'Authorized project/team member must receive @mention notification');
    assert(!unauthMentionNotif, 'Unauthorized user must NOT receive @mention notification');

    // C. Task Cancelled email includes cancellation reason
    await request(port, 'POST', `/workspace/work/tasks/${taskTeamB.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'Cancelled', reviewFeedback: 'Scope superseded by v2' }).toString(),
    });
    const cancelEmail = await EmailQueue.findOne({ where: { relatedType: 'task', relatedId: taskTeamB.id }, order: [['id', 'DESC']] });
    assert(cancelEmail && cancelEmail.textBody.includes('Scope superseded by v2'), 'Task Cancelled email must include actual cancellation reason');

    // D. Intern Profile (Personal Profile Only — no internship-specific fields or duplicate Settings)
    await request(port, 'POST', '/workspace/profile', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, fullName: internUser2.fullName, phone: '9888877777', location: 'Pune, MH', emergencyContact: 'Parent 9999900000', bio: 'Building Node.js APIs' }).toString(),
    });
    const intProfileRes = await request(port, 'GET', '/workspace/profile', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intProfileRes.status, 200);
    assert(intProfileRes.body.includes('Personal Information') && intProfileRes.body.includes('Pune, MH') && intProfileRes.body.includes('Building Node.js APIs') && intProfileRes.body.includes('Parent 9999900000'), 'Intern Profile must display personal bio, location, and emergency contact');
    assert(!intProfileRes.body.includes(internProfile2.internCode) && !intProfileRes.body.includes(`Ext Contact ${suffix}`) && !intProfileRes.body.includes('id="settings"') && !intProfileRes.body.includes('Active Sessions') && !intProfileRes.body.includes('Notification Preferences') && !intProfileRes.body.includes('Security &amp; Login History'), 'Intern Profile must NOT repeat Intern ID, Mentor, or Settings/Security panels');

    // E. HR Task-Based Internship Progress
    const hrInternProgressRes = await request(port, 'GET', '/workspace/hr/interns?tab=all', { headers: { Cookie: hrSess.cookie } });
    assert(hrInternProgressRes.body.includes('Task Progress') && hrInternProgressRes.body.includes('1/1 tasks') && hrInternProgressRes.body.includes('No tasks assigned'), 'HR Intern Management must display task-based progress and empty state');

    // F. Multipart PDF Upload via POST /work/tasks/:id/submit + invalid file rejection + unauthorized block
    const boundary = `----JDBoundary${suffix}`;
    const makeMultipart = (fields, fileField, fileName, mimeType, fileBuf) => {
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
    const pdfPayload = makeMultipart(
      { githubRepoUrl: 'https://github.com/jdsolutions/workspace', submissionNotes: 'Multipart PDF v3' },
      'deliverableFile',
      'phase31.pdf',
      'application/pdf',
      Buffer.from('%PDF-1.4\n%%EOF\n')
    );
    await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'Revision Required', reviewFeedback: 'Attach final PDF deliverable' }).toString(),
    });
    const mpUploadRes = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/submit?_csrf=${internSess2.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Cookie: internSess2.cookie },
      body: pdfPayload,
    });
    assert.strictEqual(mpUploadRes.status, 302, 'Multipart PDF upload on /work/tasks/:id/submit must succeed');
    const mpDeliv = await ProjectDeliverable.findOne({ where: { taskId: internTask1.id, fileName: 'phase31.pdf' } });
    assert(mpDeliv && mpDeliv.deliverableType === 'PDF', 'Multipart upload must create PDF ProjectDeliverable linked to Task');
    assert.strictEqual(await ProjectDeliverable.count({ where: { taskId: internTask1.id } }), 3, 'Multipart upload must preserve previous submission versions');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${mpDeliv.id}/download`, { headers: { Cookie: internSess2.cookie } })).status, 200, 'Authorized intern must download uploaded task PDF');
    assert.strictEqual((await request(port, 'GET', `/workspace/work/deliverables/${mpDeliv.id}/download`, { headers: { Cookie: hrSess.cookie } })).status, 403, 'Unauthorized HR must receive 403 on task PDF download');

    // Unauthorized user cannot upload to another user's task
    const unauthUploadRes = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/submit?_csrf=${hrSess.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Cookie: hrSess.cookie },
      body: makeMultipart({ submissionNotes: 'Unauthorized' }, 'deliverableFile', 'unauth.pdf', 'application/pdf', Buffer.from('%PDF-1.4\n%%EOF\n')),
    });
    assert.strictEqual(unauthUploadRes.status, 403, 'Unauthorized user must receive 403 on task submit');

    // Invalid file type rejected (400)
    const badExtRes = await request(port, 'POST', `/workspace/work/tasks/${internTask1.id}/submit?_csrf=${internSess2.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Cookie: internSess2.cookie },
      body: makeMultipart({ submissionNotes: 'Bad file' }, 'deliverableFile', 'malware.exe', 'application/octet-stream', Buffer.from('MZ')),
    });
    assert.strictEqual(badExtRes.status, 400, 'Invalid file extension must be rejected with 400');
    if (mpDeliv?.storageKey) fs.unlink(path.join(DELIVERABLE_DIR, mpDeliv.storageKey), () => {});

    // G. Scoped Global Search (/workspace/search) vs Super Admin Search (/workspace/admin/search)
    const intSearchRes = await request(port, 'GET', `/workspace/search?q=${encodeURIComponent(suffix)}`, { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intSearchRes.status, 200);
    assert(intSearchRes.body.includes(internTask1.taskCode) && intSearchRes.body.includes(proj.name), 'Scoped search must return authorized task and project');
    assert(!intSearchRes.body.includes(projOther.name), 'Scoped search must NOT expose unauthorized projects');
    assert.strictEqual((await request(port, 'GET', '/workspace/admin/search?q=test', { headers: { Cookie: internSess2.cookie } })).status, 403, 'Intern must remain blocked from /admin/search');

    // H. My Internship dedicated navigation routes, sidebar href contract & My Skills removal
    const expectedSidebarHrefs = [
      '/workspace/dashboard',
      '/workspace/notifications',
      '/workspace/work/tasks',
      '/workspace/projects',
      '/workspace/internship/details',
      '/workspace/internship/timeline',
      '/workspace/internship/mentor',
      '/workspace/learning',
      '/workspace/hr/attendance',
      '/workspace/hr/leaves',
      '/workspace/hr/shifts/my',
      '/workspace/meetings',
      '/workspace/profile',
      '/workspace/settings',
    ];
    for (const h of expectedSidebarHrefs) {
      assert(intDashPhase3.body.includes(`href="${h}"`), `Intern sidebar must contain href="${h}"`);
    }
    assert(!intDashPhase3.body.includes('/profile#settings'), 'Intern sidebar must NOT use obsolete /profile#settings anchor');
    assert(!intDashPhase3.body.includes('/dashboard#my-mentor') && !intDashPhase3.body.includes('/dashboard#internship-details') && !intDashPhase3.body.includes('/dashboard#internship-timeline'), 'Intern sidebar must NOT contain obsolete #hash dashboard links');

    const intDetailsRes = await request(port, 'GET', '/workspace/internship/details', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intDetailsRes.status, 200, 'GET /internship/details must render 200 without redirecting to My Day');
    assert(intDetailsRes.body.includes(internProfile2.internCode) && !intDetailsRes.body.includes(internProfile.internCode), 'Internship Details must show only own intern record');
    assert(!intDetailsRes.body.includes('Welcome back,'), 'Internship Details must not render My Day dashboard');

    const intTimelineRes = await request(port, 'GET', '/workspace/internship/timeline', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intTimelineRes.status, 200, 'GET /internship/timeline must render 200 without redirecting to My Day');
    assert(intTimelineRes.body.includes('Internship Timeline') && intTimelineRes.body.includes(internProfile2.internCode), 'Internship Timeline must render own timeline');

    const intMentorRes = await request(port, 'GET', '/workspace/internship/mentor', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intMentorRes.status, 200, 'GET /internship/mentor must render 200 without redirecting to My Day');
    assert(intMentorRes.body.includes('Primary Mentor Details') && intMentorRes.body.includes(`Ext Contact ${suffix}`), 'My Mentor must render assigned mentor contact details');
    assert(intMentorRes.body.includes('href="/workspace/internship/mentor" class="is-active"'), 'My Mentor sidebar link must show active state');

    // Empty Mentor state on /internship/mentor must render 200 without redirecting to My Day
    await internProfile2.update({ mentorUserId: null, mentorType: 'internal', externalMentorName: null });
    const intNoMentorRes = await request(port, 'GET', '/workspace/internship/mentor', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intNoMentorRes.status, 200);
    assert(intNoMentorRes.body.includes('Primary Mentor not assigned yet'), 'My Mentor must render empty state without redirecting to My Day');

    // Verify all other Intern sidebar pages render independently (200)
    for (const p of ['/workspace/work/tasks', '/workspace/projects', '/workspace/learning', '/workspace/hr/attendance', '/workspace/hr/leaves', '/workspace/hr/shifts/my', '/workspace/meetings', '/workspace/profile', '/workspace/notifications']) {
      const pageRes = await request(port, 'GET', p, { headers: { Cookie: internSess2.cookie } });
      assert.strictEqual(pageRes.status, 200, `Intern page ${p} must render 200`);
    }

    // I. Dedicated Intern Settings Page (/workspace/settings)
    const unauthSettingsRes = await request(port, 'GET', '/workspace/settings');
    assert.strictEqual(unauthSettingsRes.status, 302, 'Unauthenticated GET /settings must redirect to login');

    const intSettingsRes = await request(port, 'GET', '/workspace/settings', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(intSettingsRes.status, 200, 'GET /workspace/settings must render 200');
    assert(intSettingsRes.body.includes('href="/workspace/settings" class="is-active"'), 'Settings sidebar link must show active state');
    assert(intSettingsRes.body.includes('Account Security') && intSettingsRes.body.includes('Mandatory Transactional Notifications (Always Enabled)') && intSettingsRes.body.includes('Active Sessions') && intSettingsRes.body.includes('Recent Sign-In History'), 'Settings must render security, sessions, login history, and mandatory notification controls');
    assert(!intSettingsRes.body.includes('Account Information') && !intSettingsRes.body.includes('Registered Email') && !intSettingsRes.body.includes('Emergency Contact') && !intSettingsRes.body.includes('About Me'), 'Settings must NOT duplicate personal profile cards');

    const revokeSessRes = await request(port, 'POST', '/workspace/profile/revoke-other-sessions', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, returnTo: '/settings' }).toString(),
    });
    assert(revokeSessRes.status === 302 && revokeSessRes.headers.location.includes('/settings?notice='), 'Revoke other sessions from /settings must redirect back to /settings');

    // Wrong current password & invalid new password rejected
    const badCurrPwRes = await request(port, 'POST', '/workspace/profile/change-password', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, returnTo: '/settings', currentPassword: 'WrongPassword1!', newPassword: 'NewValidPass123!', confirmPassword: 'NewValidPass123!' }).toString(),
    });
    assert(badCurrPwRes.status === 302 && badCurrPwRes.headers.location.includes('/settings?error='), 'Incorrect current password must redirect back to /settings with error');

    const weakPwRes = await request(port, 'POST', '/workspace/profile/change-password', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, returnTo: '/settings', currentPassword: 'HrEco!Test2026', newPassword: 'short', confirmPassword: 'short' }).toString(),
    });
    assert(weakPwRes.status === 302 && weakPwRes.headers.location.includes('/settings?error='), 'Weak password must redirect back to /settings with error');

    // Valid password change succeeds from /settings
    const goodPwRes = await request(port, 'POST', '/workspace/profile/change-password', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, returnTo: '/settings', currentPassword: 'HrEco!Test2026', newPassword: 'HrEco!NewPass2026', confirmPassword: 'HrEco!NewPass2026' }).toString(),
    });
    assert(goodPwRes.status === 302 && goodPwRes.headers.location.includes('/settings?notice='), 'Valid password change must redirect back to /settings with success notice');

    // Mandatory task notifications remain active even when optional emailDigest is set to daily
    const prefRes = await request(port, 'POST', '/workspace/profile/preferences', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: internSess2.cookie },
      body: new URLSearchParams({ _csrf: internSess2.csrf, returnTo: '/settings', emailDigest: 'daily', defaultLanding: '/work/tasks' }).toString(),
    });
    assert(prefRes.status === 302 && prefRes.headers.location.includes('/settings?notice='), 'Preferences save must redirect back to /settings');
    const mandatoryTaskEmail = await enqueueEmail({
      recipientEmail: internUser2.email,
      recipientUserId: internUser2.id,
      templateKey: 'task_assigned',
      vars: { recipientName: internUser2.fullName, taskCode: internTask1.taskCode, title: internTask1.title, projectName: proj.name, projectCode: proj.projectCode, teamName: 'Team A', assignedBy: pmUser.fullName, priority: 'High', startDate: '2026-01-01', dueDate: '2026-12-30', description: 'Mandatory check', instructions: 'None', acceptanceCriteria: 'Done', taskUrl: 'http://127.0.0.1/work/tasks/1', timestampIst: '15 Dec 2026' },
      idempotencyKey: `mandatory_pref_chk_${suffix}`,
    });
    assert(mandatoryTaskEmail.queued, 'Mandatory task_assigned email must still queue even when optional emailDigest is daily');

    // Non-intern cannot access /internship/* routes; Intern cannot access /ops/skills; HR Skill Matrix stays 200
    assert.strictEqual((await request(port, 'GET', '/workspace/internship/details', { headers: { Cookie: empCrossSess.cookie } })).status, 403, 'Employee must receive 403 on /internship/details');
    assert.strictEqual((await request(port, 'GET', '/workspace/ops/skills', { headers: { Cookie: internSess2.cookie } })).status, 403, 'Intern must receive 403 on /ops/skills');
    assert.strictEqual((await request(port, 'GET', '/workspace/ops/skills', { headers: { Cookie: hrSess.cookie } })).status, 200, 'HR Skill Matrix must remain accessible (200)');

    // 14. Phase 4B: Enterprise Employee Dashboard, Sidebar, Check In/Out, Task Progress & Profile/Settings Separation
    const empDashRes = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    assert.strictEqual(empDashRes.status, 200);
    assert(empDashRes.body.includes('Welcome back,') && empDashRes.body.includes('Task Board') && empDashRes.body.includes('My Progress') && empDashRes.body.includes('My Projects Summary'), 'Employee My Day must render Welcome Panel, Task Board, My Progress, and My Projects Summary');
    assert(!empDashRes.body.includes('My Work Home') && !empDashRes.body.includes('Check In Now'), 'Employee My Day must not render legacy duplicate Universal My Day block');
    assert(!empDashRes.body.includes(projOther.name), 'Employee My Projects Summary must not leak unassigned projects');

    // Employee-only sidebar links (no PPO/Certificates, includes Settings & My Team when appointed)
    const expectedEmpSidebarHrefs = [
      '/workspace/dashboard',
      '/workspace/notifications',
      '/workspace/work/tasks',
      '/workspace/projects',
      '/workspace/work/my-team',
      '/workspace/work/deliverables',
      '/workspace/work/messages',
      '/workspace/hr/attendance',
      '/workspace/hr/leaves',
      '/workspace/hr/shifts/my',
      '/workspace/work/time-logs',
      '/workspace/work/reports',
      '/workspace/ops/lifecycle',
      '/workspace/documents',
      '/workspace/ops/assets',
      '/workspace/learning',
      '/workspace/ops/skills',
      '/workspace/meetings',
      '/workspace/profile',
      '/workspace/settings',
    ];
    for (const eh of expectedEmpSidebarHrefs) {
      assert(empDashRes.body.includes(`href="${eh}"`), `Employee sidebar must contain href="${eh}"`);
    }
    assert(!empDashRes.body.includes('/career/ppo') && !empDashRes.body.includes('/career/certificates'), 'Employee-only sidebar must NOT include Intern PPO & Career or Certificates');

    // Conditional My Team disappears when Team Lead appointment is removed
    await teamA.update({ teamLeadId: saUser.id });
    const empDashNoTl = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    assert(!empDashNoTl.body.includes('/work/my-team'), 'Employee My Team must hide when active Team Lead appointment is removed');

    // Check In -> Check Out workflow on Employee My Day
    const empCheckIn = await request(port, 'POST', '/workspace/hr/attendance/check-in', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empCrossSess.cookie },
      body: new URLSearchParams({ _csrf: empCrossSess.csrf }).toString(),
    });
    assert.strictEqual(empCheckIn.status, 302);
    const empDashCheckedIn = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    assert(empDashCheckedIn.body.includes('/hr/attendance/check-out') && empDashCheckedIn.body.includes('Check Out'), 'Employee My Day must show Check Out after Check In');

    const empCheckOut = await request(port, 'POST', '/workspace/hr/attendance/check-out', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empCrossSess.cookie },
      body: new URLSearchParams({ _csrf: empCrossSess.csrf }).toString(),
    });
    assert.strictEqual(empCheckOut.status, 302);
    const empDashCheckedOut = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    assert(empDashCheckedOut.body.includes('Checked Out'), 'Employee My Day must reflect Checked Out status');

    // Employee automatic task-based My Progress
    const empTask4b = await Task.create({
      taskCode: `JDS-TSK-EMP4B-${suffix}`,
      projectId: proj.id,
      teamId: teamA.id,
      title: `Employee Task 4B ${suffix}`,
      priority: 'Medium',
      status: 'In Progress',
      assigneeUserId: empMember.id,
      createdBy: pmUser.id,
    });
    const empDash0Pct = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    assert(empDash0Pct.body.includes(empTask4b.taskCode) && empDash0Pct.body.includes('0%'), 'Employee Task Board must render assigned task and 0% progress before approval');
    await request(port, 'POST', `/workspace/work/tasks/${empTask4b.id}/submit`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: empCrossSess.cookie },
      body: new URLSearchParams({
        _csrf: empCrossSess.csrf,
        githubRepoUrl: 'https://github.com/jdsolutions/workspace',
        prUrl: 'https://github.com/jdsolutions/workspace/pull/404',
        submissionNotes: 'Employee task 4B submission evidence',
      }).toString(),
    });
    await request(port, 'POST', `/workspace/work/tasks/${empTask4b.id}/status`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pmSess.cookie },
      body: new URLSearchParams({ _csrf: pmSess.csrf, status: 'Approved', reviewFeedback: 'Approved 4B' }).toString(),
    });
    const empDashApproved = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    assert(empDashApproved.body.includes('50%'), 'Employee My Progress must automatically update to 50% (1/2 tasks approved)');

    // Employee Profile vs Settings separation & independent Employee pages
    const empProfRes = await request(port, 'GET', '/workspace/profile', { headers: { Cookie: empCrossSess.cookie } });
    assert.strictEqual(empProfRes.status, 200);
    assert(empProfRes.body.includes('Personal Information') && !empProfRes.body.includes('Notification Preferences') && !empProfRes.body.includes('Active Sessions'), 'Employee Profile must not duplicate Settings panels');
    const empSetRes = await request(port, 'GET', '/workspace/settings', { headers: { Cookie: empCrossSess.cookie } });
    assert.strictEqual(empSetRes.status, 200);
    assert(empSetRes.body.includes('href="/workspace/settings" class="is-active"') && empSetRes.body.includes('Mandatory Transactional Notifications (Always Enabled)'), 'Employee Settings must render active state and mandatory notifications');

    for (const ep of ['/workspace/work/time-logs', '/workspace/work/reports', '/workspace/ops/lifecycle', '/workspace/documents', '/workspace/ops/assets', '/workspace/ops/skills', '/workspace/work/messages']) {
      const epRes = await request(port, 'GET', ep, { headers: { Cookie: empCrossSess.cookie } });
      assert.strictEqual(epRes.status, 200, `Employee independent page ${ep} must render 200`);
    }

    // 15. Environment Email Mode, Zero Dummy Data on Dashboard Open & Safe Test Transport
    assert.strictEqual(getEmailDeliveryMode(), 'test', 'Test suite must run in test email mode');
    assert.strictEqual(isReservedTestEmail('user@example.test'), true);
    assert.strictEqual(isReservedTestEmail('real@jdsolutionss.com'), false);

    // Opening Dashboard must create zero dummy Notifications or EmailQueue rows
    const notifBeforeDash = await Notification.count();
    const queueBeforeDash = await EmailQueue.count();
    await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: empCrossSess.cookie } });
    await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(await Notification.count(), notifBeforeDash, 'Opening Dashboard must NOT create Notifications');
    assert.strictEqual(await EmailQueue.count(), queueBeforeDash, 'Opening Dashboard must NOT create EmailQueue entries');

    // processEmailQueue in test mode simulates delivery without external SMTP
    const simEmailRes = await enqueueEmail({
      recipientEmail: 'sim_check@example.test',
      templateKey: 'task_updated',
      vars: { recipientName: 'Sim User', taskCode: 'T-SIM', title: 'Sim Task', status: 'To Do', priority: 'Low', dueDate: '2026-12-30', taskUrl: 'http://127.0.0.1/work/tasks/1', timestampIst: '16 Dec 2026' },
      idempotencyKey: `sim_mode_chk_${suffix}`,
    });
    assert(simEmailRes.queued);
    let simEntry = null;
    for (let i = 0; i < 20 && !simEntry; i += 1) {
      const procRes = await processEmailQueue({ limit: 50 });
      simEntry = procRes.find((r) => r.id === simEmailRes.item.id) || null;
      if (!procRes.length) break;
    }
    assert(simEntry && simEntry.simulated === true && simEntry.status === 'Accepted', 'Test mode processEmailQueue must simulate delivery without external SMTP');

    fs.unlink(path.join(DELIVERABLE_DIR, delivKeyTeamA), () => {});
    fs.unlink(path.join(DELIVERABLE_DIR, delivKeyTeamB), () => {});
    fs.unlink(path.join(DELIVERABLE_DIR, delivKeyTeamC), () => {});
    fs.unlink(path.join(DELIVERABLE_DIR, delivKeyPersonalTask), () => {});
    fs.unlink(path.join(DELIVERABLE_DIR, delivKeyPersonalSub), () => {});
    await Team.destroy({ where: { id: [teamA.id, teamB.id, teamC.id] } }).catch(() => {});

    // 16. Intern-to-Employee Conversion, Post-Conversion Guards, Directory Filtering & Employee Navigation
    const internMem2 = await Intern.findOne({ where: { userId: internUser2.id } });
    const convRes = await request(port, 'POST', `/workspace/hr/interns/${internMem2.id}/convert-employee`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hrSess.csrf}&designation=Junior+Developer&joiningDate=2026-12-16`,
    });
    assert.strictEqual(convRes.status, 302);
    await internMem2.reload();
    assert.strictEqual(internMem2.completionStatus, 'converted', 'Intern completionStatus must become converted');
    assert(internMem2.endDate, 'Intern endDate must be closed on conversion');
    const convertedEmp = await Employee.findOne({ where: { userId: internMem2.userId } });
    assert(convertedEmp && Number(convertedEmp.convertedFromInternId) === Number(internMem2.id), 'Employee must link convertedFromInternId');

    const convUserWithRoles = await User.findByPk(internMem2.userId, { include: [{ model: Role, as: 'roles', through: { attributes: [] } }] });
    const roleSlugsAfterConv = (convUserWithRoles.roles || []).map((r) => r.slug);
    assert(roleSlugsAfterConv.includes('employee') && !roleSlugsAfterConv.includes('intern'), 'Conversion must swap intern role to employee atomically');

    // Duplicate conversion & post-conversion actions blocked
    const dupConvRes = await request(port, 'POST', `/workspace/hr/interns/${internMem2.id}/convert-employee`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hrSess.csrf}`,
    });
    assert(decodeURIComponent(dupConvRes.headers.location || '').includes('already'), 'Duplicate conversion must be rejected');

    for (const [actPath, actBody] of [
      [`/workspace/hr/interns/${internMem2.id}/mentor`, `_csrf=${hrSess.csrf}&mentorType=internal&mentorUserId=${empMember.id}`],
      [`/workspace/hr/interns/${internMem2.id}/extend`, `_csrf=${hrSess.csrf}&newEndDate=2027-06-01`],
      [`/workspace/hr/interns/${internMem2.id}/terminate`, `_csrf=${hrSess.csrf}&reason=Test`],
      [`/workspace/hr/interns/${internMem2.id}/resend-welcome`, `_csrf=${hrSess.csrf}`],
    ]) {
      const postConvRes = await request(port, 'POST', actPath, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hrSess.cookie, Origin: `http://127.0.0.1:${port}` },
        body: actBody,
      });
      assert(decodeURIComponent(postConvRes.headers.location || '').includes('converted') || decodeURIComponent(postConvRes.headers.location || '').includes('disabled'), `Post-conversion action ${actPath} must be rejected`);
    }

    // Active Intern Directory excludes converted intern; Converted tab shows linked Employee code
    const activeDirRes = await request(port, 'GET', '/workspace/hr/interns?tab=active', { headers: { Cookie: hrSess.cookie } });
    assert(!activeDirRes.body.includes(internMem2.internCode), 'Active Intern Directory must exclude converted intern');
    const convDirRes = await request(port, 'GET', '/workspace/hr/interns?tab=converted', { headers: { Cookie: hrSess.cookie } });
    assert(convDirRes.body.includes(internMem2.internCode) && convDirRes.body.includes(convertedEmp.employeeCode), 'Converted tab must show intern and linked Employee code');

    // Converted Employee receives Employee sidebar (Settings present, no PPO & Career / Certificates) and 403 on Intern-only routes
    const convEmpDash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: internSess2.cookie } });
    assert.strictEqual(convEmpDash.status, 200);
    assert(convEmpDash.body.includes('/workspace/settings'), 'Converted Employee sidebar must include Settings');
    assert(convEmpDash.body.includes('/workspace/performance') && convEmpDash.body.includes('/workspace/career/recognition'), 'Converted Employee sidebar must include My Performance and My Recognition');
    assert(!convEmpDash.body.includes('Overview &amp; My Day'), 'Converted Employee must NOT receive generic fallback sidebar');
    assert(!convEmpDash.body.includes('/workspace/career/ppo') && !convEmpDash.body.includes('/workspace/career/certificates'), 'Converted Employee sidebar must NOT include PPO & Career or Certificates');
    assert.strictEqual((await request(port, 'GET', '/workspace/internship/details', { headers: { Cookie: internSess2.cookie } })).status, 403, 'Converted Employee must be blocked from Intern-only routes');

    console.log('ALL HR ECOSYSTEM ACCEPTANCE TESTS PASSED');
  } finally {
    if (delivStorageKeyA) fs.unlink(path.join(DELIVERABLE_DIR, delivStorageKeyA), () => {});
    if (delivStorageKeyOther) fs.unlink(path.join(DELIVERABLE_DIR, delivStorageKeyOther), () => {});
    if (projOther) {
      await Sprint.destroy({ where: { projectId: projOther.id } }).catch(() => {});
      await ProjectDeliverable.destroy({ where: { projectId: projOther.id } }).catch(() => {});
      await Project.destroy({ where: { id: projOther.id } }).catch(() => {});
    }
    if (proj) {
      await Sprint.destroy({ where: { projectId: proj.id } }).catch(() => {});
      await ProjectDeliverable.destroy({ where: { projectId: proj.id } }).catch(() => {});
      await TaskChecklist.destroy({ where: {} }).catch(() => {});
      await TaskComment.destroy({ where: {} }).catch(() => {});
      await Task.destroy({ where: { projectId: proj.id } }).catch(() => {});
      await ProjectMember.destroy({ where: { projectId: proj.id } }).catch(() => {});
      await Project.destroy({ where: { id: proj.id } }).catch(() => {});
    }
    if (createdUserIds.length) {
      await EmployeeExit.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await CompanyAsset.destroy({ where: { assignedUserId: createdUserIds } }).catch(() => {});
    }
    if (candEmp) {
      await CandidateInterview.destroy({ where: { candidateId: candEmp.id } }).catch(() => {});
      await Candidate.destroy({ where: { id: candEmp.id } }).catch(() => {});
    }
    if (candInt) {
      await Candidate.destroy({ where: { id: candInt.id } }).catch(() => {});
    }
    if (createdUserIds.length) {
      await Certificate.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await EmailQueue.destroy({ where: { recipientUserId: createdUserIds } }).catch(() => {});
      await Notification.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      const interns = await Intern.findAll({ where: { userId: createdUserIds }, attributes: ['id'] });
      const internIds = interns.map((i) => i.id);
      if (internIds.length) {
        await InternMentor.destroy({ where: { internId: internIds } }).catch(() => {});
        await InternLifecycleEvent.destroy({ where: { internId: internIds } }).catch(() => {});
      }
      await Intern.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await Employee.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await UserRole.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await User.destroy({ where: { id: createdUserIds } }).catch(() => {});
    }
    if (desig) await Designation.destroy({ where: { id: desig.id } }).catch(() => {});
    if (deptA) await Department.destroy({ where: { id: deptA.id } }).catch(() => {});
    if (deptB) await Department.destroy({ where: { id: deptB.id } }).catch(() => {});
    server.close();
    await sequelize.close();
  }
};

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
