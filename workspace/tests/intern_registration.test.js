process.env.MYSQL_DATABASE = 'jd_workspace_test';
process.env.EMAIL_DELIVERY_MODE = 'test';
process.env.WORKSPACE_EMAIL_MODE = 'log';
process.env.WORKSPACE_TEST_MODE = '1';
process.env.WORKSPACE_DISABLE_SCHEDULER = '1';
require('c:/Projects/web/node_modules/dotenv').config({ path: 'c:/Projects/web/.env' });

const assert = require('assert');
const http = require('http');
const express = require('c:/Projects/web/node_modules/express');
const { Op } = require('c:/Projects/web/node_modules/sequelize');
const { sequelize } = require('c:/Projects/web/workspace/config/database');
const workspaceApp = require('c:/Projects/web/workspace/app');
const { User, Intern, Domain, Department, Designation, Batch, InternMentor, InternLifecycleEvent, Notification, AuditLog, UserRole, EmailQueue } = require('c:/Projects/web/workspace/models');

const makeJar = () => {
  const m = new Map();
  return {
    capture(res) {
      for (const l of (res.headers['set-cookie'] || [])) {
        const pair = l.split(';')[0];
        const eq = pair.indexOf('=');
        if (eq > 0) m.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    },
    header() { return Array.from(m.entries()).map(([k, v]) => `${k}=${v}`).join('; '); },
  };
};

const req = (port, method, urlPath, { jar, headers = {}, body = null } = {}) => new Promise((resolve, reject) => {
  const r = http.request({
    hostname: '127.0.0.1', port, path: urlPath, method,
    headers: { Origin: `http://127.0.0.1:${port}`, ...(jar?.header() ? { Cookie: jar.header() } : {}), ...headers },
  }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      if (jar) jar.capture(res);
      resolve({ status: res.statusCode, headers: res.headers, text: () => Buffer.concat(chunks).toString('utf8') });
    });
  });
  r.on('error', reject);
  if (body) r.write(body);
  r.end();
});

const extractCsrf = (html) => (html.match(/name="_csrf"\s+value="([^"]+)"/i) || [])[1] || '';

const login = async (port, username, password) => {
  const jar = makeJar();
  const lp = await req(port, 'GET', '/workspace/login', { jar });
  const csrf = extractCsrf(lp.text());
  const form = new URLSearchParams({ identifier: username, password, _csrf: csrf }).toString();
  const res = await req(port, 'POST', '/workspace/login', {
    jar, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) }, body: form,
  });
  assert([302, 303].includes(res.status), `Login failed for ${username}`);
  return { jar, csrf };
};

const cleanupByEmails = async (emails) => {
  for (const email of emails) {
    const u = await User.findOne({ where: { email } });
    if (!u) continue;
    const intern = await Intern.findOne({ where: { userId: u.id } });
    if (intern) {
      await AuditLog.destroy({ where: { targetType: 'intern', targetId: intern.id } });
      await InternLifecycleEvent.destroy({ where: { internId: intern.id } });
      await InternMentor.destroy({ where: { internId: intern.id } });
      await Notification.destroy({ where: { title: { [Op.like]: `%${intern.internCode}%` } } });
      await intern.destroy();
    }
    await EmailQueue.destroy({ where: { recipientEmail: email } });
    await UserRole.destroy({ where: { userId: u.id } });
    await u.destroy();
  }
};

(async () => {
  const [[db]] = await sequelize.query('SELECT DATABASE() AS db');
  if (db.db !== 'jd_workspace_test') throw new Error(`SAFETY ABORT: ${db.db}`);

  const app = express();
  app.use('/workspace', workspaceApp);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  const uniq = Date.now();
  const validEmail = `reg.e2e.${uniq}@example.test`;
  const testEmails = [validEmail, `bad.dom.${uniq}@example.test`, `bad.bat.${uniq}@example.test`, `bad.dep.${uniq}@example.test`, `bad.des.${uniq}@example.test`, `bad.mnt.${uniq}@example.test`, `bad.dt.${uniq}@example.test`, `bad.ext.${uniq}@example.test`];

  try {
    // Clean any leftover rows from prior audit script
    const oldUsers = await User.findAll({ where: { email: { [Op.like]: '%.intern.%@example.test' } }, attributes: ['email'] });
    const oldBad = await User.findAll({ where: { email: { [Op.like]: 'bad.%@example.test' } }, attributes: ['email'] });
    await cleanupByEmails([...oldUsers.map((x) => x.email), ...oldBad.map((x) => x.email)]);

    const [domain, dept, desig, batch, empMentor, intUser] = await Promise.all([
      Domain.findOne({ where: { isActive: true } }),
      Department.findOne({ where: { isActive: true } }),
      Designation.findOne({ where: { isActive: true } }),
      Batch.findOne(),
      User.findOne({ where: { username: 'uat_emp' } }),
      User.findOne({ where: { username: 'uat_int_a' } }),
    ]);

    const hr = await login(port, 'uat_hr', 'UatPass!2026');
    const sa = await login(port, 'uat_sa', 'UatPass!2026');
    const page = await req(port, 'GET', '/workspace/hr/interns', { jar: hr.jar });
    const csrf = extractCsrf(page.text());

    const postIntern = async (payload) => {
      const body = new URLSearchParams({ _csrf: csrf, ...payload }).toString();
      const res = await req(port, 'POST', '/workspace/hr/interns', {
        jar: hr.jar, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }, body,
      });
      return { status: res.status, loc: decodeURIComponent(res.headers.location || '') };
    };

    // 1. Valid submission -> creates pending User + Intern, redirects to tab=pending, visible in SA approvals, 0 creds
    const rValid = await postIntern({
      fullName: 'E2E Valid Intern', email: validEmail, phone: '9876543210',
      joiningDate: '2027-01-10', endDate: '2027-07-10',
      domainId: domain ? String(domain.id) : '', departmentId: dept ? String(dept.id) : '',
      designationId: desig ? String(desig.id) : '', batchId: batch ? String(batch.id) : '',
      mode: 'Hybrid', college: 'Pune Institute', durationLabel: '6 Months',
      mentorType: 'internal', mentorUserId: empMentor ? String(empMentor.id) : '',
    });
    assert(rValid.loc.includes('tab=pending') && rValid.loc.includes('notice='), `Expected pending notice redirect, got ${rValid.loc}`);
    const u = await User.findOne({ where: { email: validEmail } });
    const i = await Intern.findOne({ where: { userId: u.id } });
    assert(u && i && u.status === 'pending' && i.approvalStatus === 'pending_approval');
    assert.strictEqual(await EmailQueue.count({ where: { recipientEmail: validEmail, templateKey: 'intern_welcome' } }), 0);
    console.log('[PASS] 1. Valid submission -> pending User+Intern, tab=pending redirect, 0 creds');

    // 2. Duplicate email rejected
    const rDup = await postIntern({ fullName: 'Dup Intern', email: validEmail, phone: '9876543210', joiningDate: '2027-01-10', mode: 'Offline', mentorType: 'internal' });
    assert(rDup.loc.includes('error=') && rDup.loc.includes('already exists'), `Expected duplicate error, got ${rDup.loc}`);
    // Draft preservation check!
    const draftPage = await req(port, 'GET', '/workspace/hr/interns', { jar: hr.jar });
    assert(draftPage.text().includes('value="Dup Intern"'), 'Form draft must preserve Full Name after validation error');
    console.log('[PASS] 2. Duplicate email rejected + form draft preserved across redirect');

    // 3. Field-specific validation errors
    const rNoName = await postIntern({ fullName: '', email: `a.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10' });
    assert(rNoName.loc.includes('Full Name'), `Expected Full Name error, got ${rNoName.loc}`);
    const rBadEmail = await postIntern({ fullName: 'X Y', email: 'not-an-email', phone: '9876543210', joiningDate: '2027-01-10' });
    assert(rBadEmail.loc.includes('Email'), `Expected Email error, got ${rBadEmail.loc}`);
    const rBadPhone = await postIntern({ fullName: 'X Y', email: `a.${uniq}@example.test`, phone: '123', joiningDate: '2027-01-10' });
    assert(rBadPhone.loc.includes('Phone'), `Expected Phone error, got ${rBadPhone.loc}`);
    const rBadDate = await postIntern({ fullName: 'X Y', email: `bad.dt.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-07-10', endDate: '2027-01-10' });
    assert(rBadDate.loc.includes('on or after'), `Expected date order error, got ${rBadDate.loc}`);
    console.log('[PASS] 3. Field-specific validation errors (name, email, phone, endDate < joiningDate)');

    // 4. Invalid master records rejected without partial User/Intern rows
    const rDom = await postIntern({ fullName: 'Bad Dom', email: `bad.dom.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10', domainId: '999999' });
    assert(rDom.loc.includes('domain'), `Expected domain error, got ${rDom.loc}`);
    const rBat = await postIntern({ fullName: 'Bad Bat', email: `bad.bat.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10', batchId: '999999' });
    assert(rBat.loc.includes('batch'), `Expected batch error, got ${rBat.loc}`);
    const rDep = await postIntern({ fullName: 'Bad Dep', email: `bad.dep.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10', departmentId: '999999' });
    assert(rDep.loc.includes('department'), `Expected department error, got ${rDep.loc}`);
    const rDes = await postIntern({ fullName: 'Bad Des', email: `bad.des.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10', designationId: '999999' });
    assert(rDes.loc.includes('designation'), `Expected designation error, got ${rDes.loc}`);
    const rMnt = await postIntern({ fullName: 'Bad Mnt', email: `bad.mnt.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10', mentorType: 'internal', mentorUserId: String(intUser.id) });
    assert(rMnt.loc.includes('active Employee'), `Expected mentor error, got ${rMnt.loc}`);
    const rExt = await postIntern({ fullName: 'Bad Ext', email: `bad.ext.${uniq}@example.test`, phone: '9876543210', joiningDate: '2027-01-10', mentorType: 'external', externalMentorName: '' });
    assert(rExt.loc.includes('External Mentor Full Name'), `Expected external mentor error, got ${rExt.loc}`);

    for (const badEmail of testEmails.slice(1)) {
      assert.strictEqual(await User.count({ where: { email: badEmail } }), 0, `Partial user leaked for ${badEmail}`);
    }
    console.log('[PASS] 4. Invalid domain/batch/department/designation/mentor/external mentor rejected with 0 partial rows');

    // 5. SA sees & approves the newly created intern
    const saPage = await req(port, 'GET', '/workspace/admin/approvals', { jar: sa.jar });
    assert(saPage.text().includes(i.internCode), 'SA approvals queue must show new intern');
    const saCsrf = extractCsrf(saPage.text());
    const appForm = new URLSearchParams({ _csrf: saCsrf }).toString();
    const appRes = await req(port, 'POST', `/workspace/admin/approvals/intern/${i.id}/approve`, {
      jar: sa.jar, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(appForm) }, body: appForm,
    });
    assert([302, 303].includes(appRes.status));
    await u.reload();
    await i.reload();
    assert.strictEqual(u.status, 'active');
    assert.strictEqual(i.approvalStatus, 'approved');
    console.log('[PASS] 5. Super Admin approval queue shows new intern and approves successfully');

    console.log('\nALL 5 END-TO-END INTERN REGISTRATION SCENARIOS PASSED ON jd_workspace_test');
  } finally {
    await cleanupByEmails(testEmails);
    server.close();
    await sequelize.close();
  }
})().catch((e) => { console.error('TEST FAILED:', e); process.exit(1); });
