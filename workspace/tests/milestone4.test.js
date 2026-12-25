require('dotenv').config();
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Employee,
  Project,
  UserSkill,
  EmployeeOnboardingItem,
  EmployeeExit,
  KnowledgeArticle,
  CompanyAsset,
  ProjectRisk,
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
  const passHash = await hashPassword('M4TestPass!2026');
  const suffix = Date.now().toString().slice(-5);

  const mkUser = async (slug, tag, name) => {
    const u = await User.create({
      username: `m4_${tag}_${suffix}`,
      email: `m4_${tag}_${suffix}@example.test`,
      fullName: name,
      passwordHash: passHash,
      status: 'active',
    });
    await UserRole.create({ userId: u.id, roleId: roleMap.get(slug).id });
    return u;
  };

  const hrUser = await mkUser('hr', 'hr', 'M4 HR');
  const pmUser = await mkUser('project_manager', 'pm', 'M4 PM');
  const empUser = await mkUser('employee', 'emp', 'M4 Emp');
  const allUserIds = [hrUser.id, pmUser.id, empUser.id];

  const empRec = await Employee.create({
    userId: empUser.id,
    employeeCode: `JDS-EMP-M4-${suffix.slice(-4)}`,
    designation: 'QA Engineer',
    joiningDate: '2026-12-01',
    employmentStatus: 'active',
    approvalStatus: 'approved',
  });
  const prj = await Project.create({
    projectCode: `JDS-PRJ-M4-${suffix.slice(-3)}`,
    name: `M4 Project ${suffix}`,
    projectManagerId: pmUser.id,
    status: 'In Progress',
  });

  const port = 3090;
  const child = spawn('node', ['app.js'], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });

  const cleanup = async () => {
    child.kill();
    await ProjectRisk.destroy({ where: { projectId: prj.id } });
    await CompanyAsset.destroy({ where: { assetTag: `JDS-AST-M4-${suffix}` } });
    await KnowledgeArticle.destroy({ where: { createdBy: hrUser.id } });
    await EmployeeExit.destroy({ where: { employeeId: empRec.id } });
    await EmployeeOnboardingItem.destroy({ where: { employeeId: empRec.id } });
    await UserSkill.destroy({ where: { userId: allUserIds } });
    await Project.destroy({ where: { id: prj.id } });
    await Employee.destroy({ where: { id: empRec.id } });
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
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent('M4TestPass!2026')}`,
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

    // 1. Skill Matrix + Verify + Advisory Resource Finder
    await request(port, 'POST', '/workspace/ops/skills', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}&skillName=Playwright&category=QA&proficiency=Expert&experienceMonths=24`,
    });
    const skill = await UserSkill.findOne({ where: { userId: empUser.id, skillName: 'Playwright' } });
    assert(skill && skill.verificationStatus === 'Pending');

    await request(port, 'POST', `/workspace/ops/skills/${skill.id}/verify`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}`,
    });
    await skill.reload();
    assert.strictEqual(skill.verificationStatus, 'Verified');

    const finderRes = await request(port, 'GET', '/workspace/ops/resource-finder?q=Playwright', { headers: { Cookie: pm.cookie } });
    assert.strictEqual(finderRes.status, 200);
    assert(finderRes.body.includes(empUser.fullName) && finderRes.body.includes('open task(s)'));

    // 2. Onboarding Checklist + Employee Acknowledgement
    await request(port, 'POST', '/workspace/ops/lifecycle/onboarding', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&employeeId=${empRec.id}&category=Orientation&title=Read+SOP`,
    });
    const onbItem = await EmployeeOnboardingItem.findOne({ where: { employeeId: empRec.id, title: 'Read SOP' } });
    await request(port, 'POST', `/workspace/ops/lifecycle/onboarding/${onbItem.id}/ack`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: emp.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${emp.csrf}`,
    });
    await onbItem.reload();
    assert.strictEqual(onbItem.acknowledgedByEmployee, true);

    // 3. Knowledge Base
    await request(port, 'POST', '/workspace/ops/knowledge', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&title=M4+WFH+Policy&category=WFH+Guidelines&content=Core+hours+10am-6pm`,
    });
    const kbRes = await request(port, 'GET', '/workspace/ops/knowledge?q=M4+WFH', { headers: { Cookie: emp.cookie } });
    assert.strictEqual(kbRes.status, 200);
    assert(kbRes.body.includes('M4 WFH Policy'));

    // 4. Asset Management
    await request(port, 'POST', '/workspace/ops/assets', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&assetTag=JDS-AST-M4-${suffix}&equipmentName=MacBook+Pro&category=Laptop&assignedUserId=${empUser.id}`,
    });
    const asset = await CompanyAsset.findOne({ where: { assetTag: `JDS-AST-M4-${suffix}` } });
    assert.strictEqual(asset.status, 'Assigned');
    await request(port, 'POST', `/workspace/ops/assets/${asset.id}/return`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}`,
    });
    await asset.reload();
    assert.strictEqual(asset.status, 'Returned');

    // 5. Project Risks & Issues
    await request(port, 'POST', '/workspace/ops/risks', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: pm.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${pm.csrf}&projectId=${prj.id}&itemType=Risk&title=API+Latency&severity=High&ownerUserId=${pmUser.id}`,
    });
    const risk = await ProjectRisk.findOne({ where: { projectId: prj.id, title: 'API Latency' } });
    assert(risk && risk.severity === 'High');

    // 6. Employee Exit Finalization + Immediate Session Eviction
    await request(port, 'POST', '/workspace/ops/lifecycle/exit', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}&employeeId=${empRec.id}&lastWorkingDate=2026-12-31&exitReason=Resignation`,
    });
    const exitRec = await EmployeeExit.findOne({ where: { employeeId: empRec.id } });
    await request(port, 'POST', `/workspace/ops/lifecycle/exit/${exitRec.id}/finalize`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: hr.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${hr.csrf}`,
    });
    await empRec.reload();
    await empUser.reload();
    assert.strictEqual(empRec.employmentStatus, 'resigned');
    assert.strictEqual(empUser.status, 'inactive');
    const postExitDash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: emp.cookie } });
    assert.strictEqual(postExitDash.status, 302, 'Exited employee session must be revoked immediately');

    console.log('ALL MILESTONE 4 ACCEPTANCE TESTS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('MILESTONE 4 TEST FAILED:', err);
  process.exit(1);
});
