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
  Project,
  ProjectMember,
  Task,
  AttendanceLog,
  AttendanceBreak,
  TaskTimeLog,
  ProjectDeliverable,
  LoginHistory,
  AuditLog,
} = require('../models');
const { DELIVERABLE_DIR } = require('../middleware/upload');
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
  const passHash = await hashPassword('M3TestPass!2026');
  const suffix = Date.now().toString().slice(-5);

  const mkUser = async (slug, tag, name) => {
    const u = await User.create({
      username: `m3_${tag}_${suffix}`,
      email: `m3_${tag}_${suffix}@example.test`,
      fullName: name,
      passwordHash: passHash,
      status: 'active',
    });
    await UserRole.create({ userId: u.id, roleId: roleMap.get(slug).id });
    return u;
  };

  const hrUser = await mkUser('hr', 'hr', 'M3 HR');
  const pmUser = await mkUser('project_manager', 'pm', 'M3 PM');
  const empUser = await mkUser('employee', 'emp', 'M3 Emp');
  const outsiderUser = await mkUser('employee', 'out', 'M3 Outsider');
  const allUserIds = [hrUser.id, pmUser.id, empUser.id, outsiderUser.id];

  const prj = await Project.create({
    projectCode: `JDS-PRJ-M3-${suffix.slice(-3)}`,
    name: `M3 Project ${suffix}`,
    projectManagerId: pmUser.id,
    status: 'In Progress',
  });
  await ProjectMember.create({ projectId: prj.id, userId: empUser.id, memberRole: 'Developer' });
  const task = await Task.create({
    taskCode: `JDS-TSK-M3-${suffix.slice(-4)}`,
    title: 'M3 Streaming Upload Task',
    projectId: prj.id,
    assigneeUserId: empUser.id,
    status: 'In Progress',
  });

  const port = 3089;
  const child = spawn('node', ['app.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });

  const cleanup = async () => {
    child.kill();
    const deliverables = await ProjectDeliverable.findAll({ where: { projectId: prj.id } });
    for (const d of deliverables) {
      if (d.storageKey) {
        const p = path.join(DELIVERABLE_DIR, d.storageKey);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
    await ProjectDeliverable.destroy({ where: { projectId: prj.id } });
    await TaskTimeLog.destroy({ where: { projectId: prj.id } });
    await AttendanceBreak.destroy({ where: { userId: allUserIds } });
    await AttendanceLog.destroy({ where: { userId: allUserIds } });
    await Task.destroy({ where: { id: task.id } });
    await ProjectMember.destroy({ where: { projectId: prj.id } });
    await Project.destroy({ where: { id: prj.id } });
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
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent('M3TestPass!2026')}`,
    });
    const nextCookie = extractCookie(res.headers['set-cookie']) || cookie;
    const dash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: nextCookie } });
    return { cookie: nextCookie, csrf: extractCsrf(dash.body) || csrf };
  };

  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Startup timeout')), 20000);
      child.stdout.on('data', (d) => { if (/listening on port/i.test(d.toString())) { clearTimeout(t); setTimeout(resolve, 1000); } });
    });

    const hr = await loginAs(hrUser.username);
    const pm = await loginAs(pmUser.username);
    const emp = await loginAs(empUser.username);
    const outsider = await loginAs(outsiderUser.username);

    // 1. WFH Check-In + Multiple Breaks + Open-Break Checkout Guard + Check-Out
    const today = new Date().toISOString().slice(0, 10);
    await request(port, 'POST', '/workspace/hr/attendance/check-in', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&mode=Work+From+Home`,
    });
    const att = await AttendanceLog.findOne({ where: { userId: empUser.id, attendanceDate: today, isVoided: false } });
    assert.strictEqual(att.mode, 'Work From Home');

    await request(port, 'POST', '/workspace/hr/attendance/break/start', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&breakNote=Tea+break`,
    });
    // Checkout must be blocked while break is open
    await request(port, 'POST', '/workspace/hr/attendance/check-out', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await att.reload();
    assert.strictEqual(att.checkOutAt, null, 'Checkout must be prevented while a break is open');

    await request(port, 'POST', '/workspace/hr/attendance/break/end', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await att.reload();
    assert(att.totalBreakMinutes >= 1, 'Break duration must be accumulated');

    await request(port, 'POST', '/workspace/hr/attendance/check-out', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await att.reload();
    assert(att.checkOutAt && att.netWorkingHours !== null, 'Net working hours must be recorded on checkout');

    // 2. Missed-Checkout Detection on Past Date
    const pastAtt = await AttendanceLog.create({
      userId: outsiderUser.id,
      attendanceDate: '2026-11-15',
      checkInAt: new Date('2026-11-15T09:30:00Z'),
      mode: 'Office',
      status: 'Present',
      isVoided: false,
    });
    await request(port, 'GET', '/workspace/hr/attendance', { headers: { Cookie: hr.cookie } });
    await pastAtt.reload();
    assert.strictEqual(pastAtt.isMissedCheckout, true, 'Past check-in without checkout must be flagged as missed checkout');

    // 3. Task Time Logs + Approved Lock (409 on silent edit)
    await request(port, 'POST', '/workspace/work/time-logs', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&taskId=${task.id}&logDate=${today}&durationMinutes=90&workNote=Implemented+feature`,
    });
    const tlog = await TaskTimeLog.findOne({ where: { userId: empUser.id, taskId: task.id } });
    assert(tlog && tlog.status === 'Logged');

    await request(port, 'POST', `/workspace/work/time-logs/${tlog.id}/decide`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&status=Approved`,
    });
    const silentEdit = await request(port, 'POST', `/workspace/work/time-logs/${tlog.id}/update`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&durationMinutes=120&workNote=Tampered`,
    });
    assert.strictEqual(silentEdit.status, 409, 'Approved time log must reject silent modification (409)');

    // 4. Team Availability Board (PM allowed, pure HR blocked)
    const availRes = await request(port, 'GET', '/workspace/work/availability', { headers: { Cookie: pm.cookie } });
    assert.strictEqual(availRes.status, 200);
    const hrAvailBlocked = await request(port, 'GET', '/workspace/work/availability', { headers: { Cookie: hr.cookie } });
    assert.strictEqual(hrAvailBlocked.status, 403);
    assert(availRes.body.includes(empUser.fullName));

    // 5. Streaming Deliverable Upload (valid ZIP, not extracted) + Spoofed Reject (400) + Unauthorized Download (403)
    const buildZipMultipart = (filename, contentBuf) => {
      const b = '----JDSM3Deliverable';
      const head = Buffer.from([
        `--${b}`,
        'Content-Disposition: form-data; name="projectId"',
        '',
        String(prj.id),
        `--${b}`,
        'Content-Disposition: form-data; name="title"',
        '',
        'Sprint Source Archive',
        `--${b}`,
        'Content-Disposition: form-data; name="deliverableType"',
        '',
        'ZIP',
        `--${b}`,
        `Content-Disposition: form-data; name="deliverable"; filename="${filename}"`,
        'Content-Type: application/zip',
        '',
        '',
      ].join('\r\n'));
      const tail = Buffer.from(`\r\n--${b}--\r\n`);
      return { boundary: b, payload: Buffer.concat([head, contentBuf, tail]) };
    };

    const validZip = buildZipMultipart('release.zip', Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]));
    await request(port, 'POST', `/workspace/work/deliverables?_csrf=${emp.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${validZip.boundary}`, 'Content-Length': validZip.payload.length, Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: validZip.payload,
    });
    const deliv = await ProjectDeliverable.findOne({ where: { projectId: prj.id, title: 'Sprint Source Archive' } });
    assert(deliv && deliv.storageKey, 'Deliverable must be stored privately');
    assert(fs.existsSync(path.join(DELIVERABLE_DIR, deliv.storageKey)), 'Deliverable file must exist on disk');

    const outsiderDl = await request(port, 'GET', `/workspace/work/deliverables/${deliv.id}/download`, { headers: { Cookie: outsider.cookie } });
    assert.strictEqual(outsiderDl.status, 403, 'Non-member employee must receive 403 on deliverable download');
    const empDl = await request(port, 'GET', `/workspace/work/deliverables/${deliv.id}/download`, { headers: { Cookie: emp.cookie } });
    assert.strictEqual(empDl.status, 200);

    const spoofZip = buildZipMultipart('fake.zip', Buffer.from('NOT_A_ZIP_HEADER'));
    const spoofRes = await request(port, 'POST', `/workspace/work/deliverables?_csrf=${emp.csrf}`, {
      headers: { 'Content-Type': `multipart/form-data; boundary=${spoofZip.boundary}`, 'Content-Length': spoofZip.payload.length, Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: spoofZip.payload,
    });
    assert.strictEqual(spoofRes.status, 400, 'Spoofed ZIP signature must return 400');

    console.log('ALL MILESTONE 3 ACCEPTANCE TESTS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('MILESTONE 3 TEST FAILED:', err);
  process.exit(1);
});
