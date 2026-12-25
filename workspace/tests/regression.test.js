require('dotenv').config();
const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  LoginHistory,
  AuditLog,
} = require('../models');
const { hashPassword } = require('../services/passwordService');

const request = (port, method, urlPath, { headers = {}, body = '' } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers }, (res) => {
    let data = '';
    res.on('data', (chunk) => { data += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
  });
  req.on('error', reject);
  if (body) req.write(body);
  req.end();
});

const extractCookie = (setCookie) => (setCookie && setCookie.length ? setCookie.map((c) => c.split(';')[0]).join('; ') : '');
const extractCsrf = (html) => {
  const match = html.match(/name="_csrf" value="([a-f0-9]+)"/);
  return match ? match[1] : '';
};

const run = async () => {
  await sequelize.authenticate();

  const roles = await Role.findAll();
  const roleBySlug = new Map(roles.map((r) => [r.slug, r]));
  const passHash = await hashPassword('Phase11Suite!99');

  const createdUsers = [];
  const createTempUser = async (slug, suffix, status = 'active') => {
    const user = await User.create({
      username: `suite_${slug}_${suffix}`,
      email: `suite_${slug}_${suffix}@example.com`,
      fullName: `Suite ${slug}`,
      passwordHash: passHash,
      status,
    });
    await UserRole.create({ userId: user.id, roleId: roleBySlug.get(slug).id });
    createdUsers.push(user);
    return user;
  };

  const suffix = Date.now().toString().slice(-5);
  const hrUser = await createTempUser('hr', suffix);
  const internUser = await createTempUser('intern', suffix);
  const inactiveUser = await createTempUser('intern', `inactive_${suffix}`, 'inactive');

  const port = 3089;
  const child = spawn('node', ['app.js'], {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const cleanup = async () => {
    child.kill();
    const ids = createdUsers.map((u) => u.id);
    if (ids.length) {
      await sequelize.query('DELETE FROM workspace_sessions WHERE user_id IN (:ids)', { replacements: { ids } });
      await LoginHistory.destroy({ where: { userId: ids } });
      await AuditLog.destroy({ where: { actorUserId: ids } });
      await UserRole.destroy({ where: { userId: ids } });
      await User.destroy({ where: { id: ids } });
    }
    await sequelize.close();
  };

  const loginAs = async (username, password) => {
    const lp = await request(port, 'GET', '/workspace/login');
    assert.strictEqual(lp.status, 200, 'Login page should return 200');
    const csrf = extractCsrf(lp.body);
    const cookie = extractCookie(lp.headers['set-cookie']);
    const res = await request(port, 'POST', '/workspace/login', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${csrf}&identifier=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });
    return { res, cookie: extractCookie(res.headers['set-cookie']) || cookie };
  };

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server startup timeout')), 9000);
      child.stdout.on('data', (d) => {
        if (/listening on port/i.test(d.toString())) {
          clearTimeout(timer);
          setTimeout(resolve, 1000);
        }
      });
    });

    // 1. Infrastructure & Hostname Routing
    const wsHealth = await request(port, 'GET', '/workspace/health');
    assert.strictEqual(wsHealth.status, 200);
    const hostHealth = await request(port, 'GET', '/health', { headers: { Host: 'workspace.jdsolutionss.com' } });
    assert.strictEqual(hostHealth.status, 200);
    const wsCss = await request(port, 'GET', '/workspace/css/workspace.css');
    assert.strictEqual(wsCss.status, 200);

    // 2. Main Website Regression
    const mainHome = await request(port, 'GET', '/');
    assert.strictEqual(mainHome.status, 200);
    const mainAbout = await request(port, 'GET', '/about');
    assert.strictEqual(mainAbout.status, 200);
    const mainContact = await request(port, 'GET', '/contact');
    assert.strictEqual(mainContact.status, 200);
    const mainAdmin = await request(port, 'GET', '/admin');
    assert.strictEqual(mainAdmin.status, 200);

    // 3. Authentication & Inactive Account
    const badLogin = await loginAs(internUser.username, 'WrongPass123!');
    assert.strictEqual(badLogin.res.status, 401);
    const inactiveLogin = await loginAs(inactiveUser.username, 'Phase11Suite!99');
    assert.strictEqual(inactiveLogin.res.status, 403);

    // 4. HR RBAC vs Super Admin Governance
    const hrSession = await loginAs(hrUser.username, 'Phase11Suite!99');
    assert.strictEqual(hrSession.res.status, 302);
    assert.strictEqual((await request(port, 'GET', '/workspace/hr/interns', { headers: { Cookie: hrSession.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', '/workspace/org/departments', { headers: { Cookie: hrSession.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', '/workspace/analytics', { headers: { Cookie: hrSession.cookie } })).status, 200);
    assert.strictEqual((await request(port, 'GET', '/workspace/admin/system', { headers: { Cookie: hrSession.cookie } })).status, 403);

    // 5. Intern RBAC & Logout
    const intSession = await loginAs(internUser.username, 'Phase11Suite!99');
    assert.strictEqual(intSession.res.status, 302);
    const intDash = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: intSession.cookie } });
    assert.strictEqual(intDash.status, 200);
    assert.strictEqual((await request(port, 'GET', '/workspace/hr/candidates', { headers: { Cookie: intSession.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'GET', '/workspace/work/clients', { headers: { Cookie: intSession.cookie } })).status, 403);
    assert.strictEqual((await request(port, 'GET', '/workspace/analytics', { headers: { Cookie: intSession.cookie } })).status, 403);

    const logoutCsrf = extractCsrf(intDash.body);
    const logoutRes = await request(port, 'POST', '/workspace/logout', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: intSession.cookie, Origin: `http://127.0.0.1:${port}` },
      body: `_csrf=${logoutCsrf}`,
    });
    assert.strictEqual(logoutRes.status, 302);
    const postLogout = await request(port, 'GET', '/workspace/dashboard', { headers: { Cookie: intSession.cookie } });
    assert.strictEqual(postLogout.status, 302);

    console.log('ALL PHASE 11 REGRESSION ASSERTIONS PASSED');
  } finally {
    await cleanup();
  }
};

run().catch((err) => {
  console.error('REGRESSION FAILED:', err);
  process.exit(1);
});
