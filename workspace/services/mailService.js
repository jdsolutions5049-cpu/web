const net = require('net');
const tls = require('tls');
const { EmailDeliveryLog } = require('../models');

const getSmtpConfig = () => {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASSWORD || '');
  const fromName = String(process.env.SMTP_FROM_NAME || 'JD WorkSpace').trim();
  const fromEmail = String(process.env.SMTP_FROM_EMAIL || user).trim();

  return { host, port, secure, user, pass, fromName, fromEmail };
};

const isSmtpConfigured = (cfg = getSmtpConfig()) => Boolean(cfg.host && cfg.user && cfg.pass && cfg.fromEmail);

const getWorkspaceLoginUrl = () => {
  if (process.env.NODE_ENV === 'production') {
    const host = process.env.WORKSPACE_HOST || 'workspace.jdsolutionss.com';
    return `https://${host}/login`;
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://localhost:${port}/workspace/login`;
};

const readSmtpResponse = (socket) => new Promise((resolve, reject) => {
  let buffer = '';
  const onData = (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/).filter(Boolean);
    const last = lines[lines.length - 1] || '';
    if (/^\d{3} /.test(last)) {
      cleanup();
      resolve({ code: Number(last.slice(0, 3)), text: buffer });
    }
  };
  const onError = (err) => { cleanup(); reject(err); };
  const onClose = () => { cleanup(); reject(new Error('SMTP connection closed unexpectedly.')); };
  const cleanup = () => {
    socket.off('data', onData);
    socket.off('error', onError);
    socket.off('close', onClose);
  };
  socket.on('data', onData);
  socket.on('error', onError);
  socket.on('close', onClose);
});

const sendCmd = async (socket, command, expectedCodes) => {
  if (command !== null) {
    socket.write(`${command}\r\n`);
  }
  const res = await readSmtpResponse(socket);
  if (!expectedCodes.includes(res.code)) {
    throw new Error(`SMTP error ${res.code}`);
  }
  return res;
};

const sendSmtpRaw = async (cfg, { to, subject, text, html }) => {
  const connectSocket = () => new Promise((resolve, reject) => {
    const opts = { host: cfg.host, port: cfg.port };
    const sock = cfg.secure ? tls.connect(opts, () => resolve(sock)) : net.connect(opts, () => resolve(sock));
    sock.setTimeout(15000, () => sock.destroy(new Error('SMTP timeout')));
    sock.once('error', reject);
  });

  let socket = await connectSocket();
  try {
    await sendCmd(socket, null, [220]);
    await sendCmd(socket, 'EHLO jdsolutionss.com', [250]);

    if (!cfg.secure) {
      await sendCmd(socket, 'STARTTLS', [220]);
      socket = await new Promise((resolve, reject) => {
        const tlsSock = tls.connect({ socket, host: cfg.host }, () => resolve(tlsSock));
        tlsSock.once('error', reject);
      });
      await sendCmd(socket, 'EHLO jdsolutionss.com', [250]);
    }

    await sendCmd(socket, 'AUTH LOGIN', [334]);
    await sendCmd(socket, Buffer.from(cfg.user).toString('base64'), [334]);
    await sendCmd(socket, Buffer.from(cfg.pass).toString('base64'), [235]);

    await sendCmd(socket, `MAIL FROM:<${cfg.fromEmail}>`, [250]);
    await sendCmd(socket, `RCPT TO:<${to}>`, [250, 251]);
    await sendCmd(socket, 'DATA', [354]);

    const boundary = `jds_${Date.now()}`;
    const mime = [
      `From: "${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
      `To: <${to}>`,
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      text,
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset=utf-8',
      '',
      html,
      '',
      `--${boundary}--`,
      '.',
    ].join('\r\n');

    await sendCmd(socket, mime, [250]);
    await sendCmd(socket, 'QUIT', [221, 250]).catch(() => {});
  } finally {
    socket.destroy();
  }
};

const escapeHtml = (str) => String(str || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const sendTrackedEmail = async ({ to, recipientUserId = null, templateKey, subject, text, html, createdBy = null }) => {
  const cfg = getSmtpConfig();
  if (!isSmtpConfigured(cfg)) {
    await EmailDeliveryLog.create({
      recipientEmail: to,
      recipientUserId,
      templateKey,
      subject,
      status: 'skipped',
      errorMessage: 'SMTP not configured in environment.',
      createdBy,
      createdAt: new Date(),
    }).catch(() => {});
    return { sent: false, status: 'skipped', reason: 'SMTP is not configured.' };
  }

  try {
    await sendSmtpRaw(cfg, { to, subject, text, html });
    await EmailDeliveryLog.create({
      recipientEmail: to,
      recipientUserId,
      templateKey,
      subject,
      status: 'sent',
      sentAt: new Date(),
      createdBy,
      createdAt: new Date(),
    }).catch(() => {});
    return { sent: true, status: 'sent' };
  } catch (error) {
    await EmailDeliveryLog.create({
      recipientEmail: to,
      recipientUserId,
      templateKey,
      subject,
      status: 'failed',
      errorMessage: String(error.message || 'SMTP error').slice(0, 255),
      createdBy,
      createdAt: new Date(),
    }).catch(() => {});
    return { sent: false, status: 'failed', reason: error.message };
  }
};

const buildWelcomeHtml = ({ heading, fullName, codeLabel, codeValue, username, domainName, batchName, joiningDate, tempPassword, loginUrl, ttlHours }) => `
<div style="font-family:Arial,sans-serif;background:#f4f9fb;padding:24px;color:#023047;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d8e8ee;border-radius:14px;overflow:hidden;">
    <div style="background:#023047;color:#ffffff;padding:22px 26px;">
      <strong style="font-size:18px;">JD WorkSpace</strong>
      <div style="font-size:12px;color:#8ecae6;margin-top:4px;">Jay Dynamic Solutions Pvt. Ltd.</div>
    </div>
    <div style="padding:26px;">
      <h2 style="margin:0 0 12px;color:#023047;">${escapeHtml(heading)}</h2>
      <p style="margin:0 0 16px;color:#527080;">Hello ${escapeHtml(fullName)}, your JD WorkSpace account is ready.</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:18px;">
        <tr><td style="padding:8px 0;color:#527080;">${escapeHtml(codeLabel)}</td><td style="padding:8px 0;font-weight:700;">${escapeHtml(codeValue)}</td></tr>
        <tr><td style="padding:8px 0;color:#527080;">Username</td><td style="padding:8px 0;font-weight:700;">${escapeHtml(username)}</td></tr>
        ${domainName ? `<tr><td style="padding:8px 0;color:#527080;">Domain</td><td style="padding:8px 0;">${escapeHtml(domainName)}</td></tr>` : ''}
        ${batchName ? `<tr><td style="padding:8px 0;color:#527080;">Batch</td><td style="padding:8px 0;">${escapeHtml(batchName)}</td></tr>` : ''}
        <tr><td style="padding:8px 0;color:#527080;">Joining Date</td><td style="padding:8px 0;">${escapeHtml(joiningDate)}</td></tr>
        <tr><td style="padding:8px 0;color:#527080;">Temporary Password</td><td style="padding:8px 0;font-weight:700;color:#087c9e;">${escapeHtml(tempPassword)}</td></tr>
      </table>
      <p style="margin:0 0 18px;font-size:13px;color:#a43b08;"><strong>Important:</strong> This temporary password expires in ${ttlHours} hours. You will be required to change it immediately on first sign-in.</p>
      <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:12px 22px;background:#fb8500;color:#023047;text-decoration:none;font-weight:700;border-radius:999px;">Sign In to JD WorkSpace</a>
    </div>
  </div>
</div>
`;

const sendInternWelcomeEmail = async ({ user, intern, domainName, batchName, tempPassword, createdBy, ttlHours = 72 }) => {
  const loginUrl = getWorkspaceLoginUrl();
  const subject = `Welcome to JD WorkSpace — Your Intern ID (${intern.internCode})`;
  const text = [
    `Hello ${user.fullName},`,
    '',
    'Welcome to Jay Dynamic Solutions Pvt. Ltd. (JD WorkSpace).',
    `Intern ID: ${intern.internCode}`,
    `Username: ${user.username}`,
    domainName ? `Domain: ${domainName}` : '',
    batchName ? `Batch: ${batchName}` : '',
    `Joining Date: ${intern.joiningDate}`,
    `Temporary Password: ${tempPassword} (expires in ${ttlHours} hours)`,
    `Login URL: ${loginUrl}`,
    '',
    'You will be prompted to set a new password on your first sign-in.',
  ].filter(Boolean).join('\n');

  const html = buildWelcomeHtml({
    heading: 'Welcome to JD WorkSpace',
    fullName: user.fullName,
    codeLabel: 'Intern ID',
    codeValue: intern.internCode,
    username: user.username,
    domainName,
    batchName,
    joiningDate: intern.joiningDate,
    tempPassword,
    loginUrl,
    ttlHours,
  });

  return sendTrackedEmail({
    to: user.email,
    recipientUserId: user.id,
    templateKey: 'intern_welcome',
    subject,
    text,
    html,
    createdBy,
  });
};

const sendEmployeeWelcomeEmail = async ({ user, employee, tempPassword, createdBy, ttlHours = 72 }) => {
  const loginUrl = getWorkspaceLoginUrl();
  const subject = `Welcome to JD WorkSpace — Employee Onboarding (${employee.employeeCode})`;
  const text = [
    `Hello ${user.fullName},`,
    '',
    'Welcome to Jay Dynamic Solutions Pvt. Ltd. (JD WorkSpace).',
    `Employee ID: ${employee.employeeCode}`,
    `Username: ${user.username}`,
    `Designation: ${employee.designation}`,
    `Joining Date: ${employee.joiningDate}`,
    `Temporary Password: ${tempPassword} (expires in ${ttlHours} hours)`,
    `Login URL: ${loginUrl}`,
    '',
    'You will be prompted to set a new password on your first sign-in.',
  ].join('\n');

  const html = buildWelcomeHtml({
    heading: 'Employee Onboarding — JD WorkSpace',
    fullName: user.fullName,
    codeLabel: 'Employee ID',
    codeValue: employee.employeeCode,
    username: user.username,
    domainName: employee.designation,
    batchName: employee.departmentName,
    joiningDate: employee.joiningDate,
    tempPassword,
    loginUrl,
    ttlHours,
  });

  return sendTrackedEmail({
    to: user.email,
    recipientUserId: user.id,
    templateKey: 'employee_welcome',
    subject,
    text,
    html,
    createdBy,
  });
};

module.exports = {
  isSmtpConfigured,
  getWorkspaceLoginUrl,
  sendInternWelcomeEmail,
  sendEmployeeWelcomeEmail,
};
