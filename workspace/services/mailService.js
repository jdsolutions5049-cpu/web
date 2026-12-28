const net = require('net');
const tls = require('tls');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { EmailDeliveryLog, SmtpConfig, EmailTemplate, EmailQueue, Task, Project, Meeting, MeetingParticipant, User, SystemSetting, Intern, Notification, Role } = require('../models');

const getQueueKey = () => {
  const secret = process.env.EMAIL_QUEUE_SECRET || process.env.SESSION_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('EMAIL_QUEUE_SECRET or SESSION_SECRET must be set in production.');
  }
  return crypto.createHash('sha256').update(String(secret || 'jds-ws-dev-queue-key')).digest();
};

const getIstDateString = (date = new Date()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(date);

const encryptPayload = (obj) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getQueueKey(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
};

const decryptPayload = (str) => {
  const [ivHex, tagHex, dataHex] = String(str || '').split(':');
  if (!ivHex || !tagHex || !dataHex) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', getQueueKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return JSON.parse(dec.toString('utf8'));
};

const getSmtpConfig = () => {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASSWORD || '');
  const fromName = String(process.env.SMTP_FROM_NAME || 'JD WorkSpace').trim();
  const fromEmail = String(process.env.SMTP_FROM_EMAIL || user).trim();

  return { host, port, secure, user, pass, fromName, fromEmail, isEnabled: true, encryption: secure ? 'SSL' : 'TLS' };
};

const getEffectiveSmtpConfig = async () => {
  const envCfg = getSmtpConfig();
  const row = await SmtpConfig.findOne({ order: [['id', 'ASC']] }).catch(() => null);
  if (!row) return envCfg;
  return {
    providerName: row.providerName,
    host: row.host || envCfg.host,
    port: Number(row.port) || envCfg.port,
    encryption: row.encryption || envCfg.encryption,
    secure: row.encryption === 'SSL' || Number(row.port) === 465,
    user: row.username || envCfg.user,
    pass: envCfg.pass, // Always kept in environment, never stored as plaintext in DB
    fromName: row.senderName || envCfg.fromName,
    fromEmail: row.senderEmail || row.username || envCfg.fromEmail,
    isEnabled: Boolean(row.isEnabled),
  };
};

const isReservedTestEmail = (email = '') => /@(example\.test|partner\.test|test\.local|invalid\.test)$/i.test(String(email).trim());

const getEmailDeliveryMode = () => {
  if (process.env.NODE_ENV === 'test' || process.env.WORKSPACE_TEST_MODE === '1') {
    return 'test';
  }
  if (process.env.NODE_ENV === 'production') {
    return process.env.WORKSPACE_EMAIL_MODE === 'log' ? 'dev_simulated' : 'smtp';
  }
  if (process.env.WORKSPACE_ALLOW_DEV_SMTP === '1' || process.env.WORKSPACE_EMAIL_MODE === 'smtp') {
    return 'smtp';
  }
  return 'dev_simulated';
};

const isSmtpConfigured = (cfg = getSmtpConfig()) => Boolean(cfg.isEnabled !== false && cfg.host && cfg.user && cfg.pass && cfg.fromEmail);

const getWorkspaceBaseUrl = () => {
  const explicit = String(process.env.WORKSPACE_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;
  if (process.env.NODE_ENV === 'production') {
    const siteHost = String(process.env.SITE_HOST || 'jdsolutionss.com').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return `https://${siteHost}/workspace`;
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://localhost:${port}/workspace`;
};

const getWorkspaceLoginUrl = () => `${getWorkspaceBaseUrl()}/login`;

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
  const deliveryMode = getEmailDeliveryMode();
  if (deliveryMode !== 'smtp' || isReservedTestEmail(to)) {
    const simReason = isReservedTestEmail(to)
      ? `Simulated (${deliveryMode}) — reserved test domain blocked from external SMTP`
      : `Simulated (${deliveryMode}) — external SMTP disabled in ${deliveryMode} mode`;
    console.info(`[JD WorkSpace Mail:${deliveryMode}] ${simReason} -> ${to} | ${templateKey} | ${subject}`);
    await EmailDeliveryLog.create({
      recipientEmail: to,
      recipientUserId,
      templateKey,
      subject,
      status: 'skipped',
      errorMessage: simReason.slice(0, 255),
      createdBy,
      createdAt: new Date(),
    }).catch(() => {});
    return { sent: false, status: 'skipped', simulated: true, mode: deliveryMode, reason: simReason };
  }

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

const buildWelcomeHtml = ({
  heading,
  fullName,
  codeLabel,
  codeValue,
  username,
  roleLabel,
  employmentType = null,
  departmentName,
  positionTitle = null,
  domainName,
  batchName,
  joiningDate,
  mentorDetails = null,
  hrContact = null,
  tempPassword,
  loginUrl,
  ttlHours,
}) => `
<div style="font-family:Arial,sans-serif;background:#f4f9fb;padding:24px;color:#023047;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d8e8ee;border-radius:14px;overflow:hidden;">
    <div style="background:#023047;color:#ffffff;padding:22px 26px;">
      <strong style="font-size:18px;">JD WorkSpace</strong>
      <div style="font-size:12px;color:#8ecae6;margin-top:4px;">Jay Dynamic Solutions Pvt. Ltd.</div>
    </div>
    <div style="padding:26px;">
      <h2 style="margin:0 0 12px;color:#023047;">${escapeHtml(heading)}</h2>
      <p style="margin:0 0 16px;color:#527080;">Hello ${escapeHtml(fullName)}, welcome to Jay Dynamic Solutions Pvt. Ltd. Your JD WorkSpace account is now active.</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:18px;">
        <tr><td style="padding:8px 0;color:#527080;">${escapeHtml(codeLabel)}</td><td style="padding:8px 0;font-weight:700;">${escapeHtml(codeValue)}</td></tr>
        <tr><td style="padding:8px 0;color:#527080;">User ID / Username</td><td style="padding:8px 0;font-weight:700;">${escapeHtml(username)}</td></tr>
        ${employmentType ? `<tr><td style="padding:8px 0;color:#527080;">Employment Type</td><td style="padding:8px 0;">${escapeHtml(employmentType)}</td></tr>` : ''}
        ${roleLabel ? `<tr><td style="padding:8px 0;color:#527080;">Role</td><td style="padding:8px 0;">${escapeHtml(roleLabel)}</td></tr>` : ''}
        ${departmentName ? `<tr><td style="padding:8px 0;color:#527080;">Department</td><td style="padding:8px 0;">${escapeHtml(departmentName)}</td></tr>` : ''}
        ${positionTitle ? `<tr><td style="padding:8px 0;color:#527080;">Position</td><td style="padding:8px 0;">${escapeHtml(positionTitle)}</td></tr>` : ''}
        ${domainName ? `<tr><td style="padding:8px 0;color:#527080;">Domain / Track</td><td style="padding:8px 0;">${escapeHtml(domainName)}</td></tr>` : ''}
        ${batchName ? `<tr><td style="padding:8px 0;color:#527080;">Batch</td><td style="padding:8px 0;">${escapeHtml(batchName)}</td></tr>` : ''}
        <tr><td style="padding:8px 0;color:#527080;">Joining Date</td><td style="padding:8px 0;">${escapeHtml(joiningDate || 'Not set')}</td></tr>
        ${mentorDetails ? `<tr><td style="padding:8px 0;color:#527080;">Assigned Mentor</td><td style="padding:8px 0;">${escapeHtml(mentorDetails)}</td></tr>` : ''}
        <tr><td style="padding:8px 0;color:#527080;">Temporary Password</td><td style="padding:8px 0;font-weight:700;color:#087c9e;">${escapeHtml(tempPassword)}</td></tr>
      </table>
      <p style="margin:0 0 12px;font-size:13px;color:#a43b08;"><strong>Important Security Policy:</strong> This temporary password is valid for ${ttlHours} hours. First login requires an immediate password change.</p>
      <p style="margin:0 0 16px;font-size:13px;color:#527080;">First Login Instructions: Visit the Workspace login link below, sign in with your User ID and Temporary Password, and set a strong permanent password.</p>
      ${hrContact ? `<p style="margin:0 0 16px;font-size:12px;color:#527080;">HR Support Contact: ${escapeHtml(hrContact)}</p>` : ''}
      <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:12px 22px;background:#fb8500;color:#023047;text-decoration:none;font-weight:700;border-radius:999px;">Sign In to JD WorkSpace</a>
    </div>
    <div style="background:#f4f9fb;padding:14px 26px;font-size:11px;color:#527080;border-top:1px solid #d8e8ee;">
      Jay Dynamic Solutions Pvt. Ltd. · Internal Enterprise Platform · Sent ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true }))} IST
    </div>
  </div>
</div>
`;

const sendInternWelcomeEmail = async ({
  user,
  intern,
  departmentName = null,
  positionTitle = null,
  domainName = null,
  batchName = null,
  mentorDetails = null,
  hrContact = null,
  tempPassword,
  createdBy,
  ttlHours = 24,
}) => {
  const loginUrl = getWorkspaceLoginUrl();
  const resolvedPosition = positionTitle || intern.positionTitle || 'Intern';
  const resolvedHr = hrContact || process.env.HR_CONTACT_EMAIL || 'hr@jaydynamicsolutions.com';
  const subject = `Welcome to JD WorkSpace — Your Intern ID (${intern.internCode})`;
  const text = [
    `Hello ${user.fullName},`,
    '',
    'Welcome to Jay Dynamic Solutions Pvt. Ltd. (JD WorkSpace).',
    `Intern ID: ${intern.internCode}`,
    `User ID / Username: ${user.username}`,
    'Employment Type: Intern',
    departmentName ? `Department: ${departmentName}` : '',
    `Position: ${resolvedPosition}`,
    domainName ? `Domain: ${domainName}` : '',
    batchName ? `Batch: ${batchName}` : '',
    `Joining Date: ${intern.joiningDate || 'Not set'}`,
    mentorDetails ? `Assigned Mentor: ${mentorDetails}` : '',
    `Temporary Password: ${tempPassword} (valid for ${ttlHours} hours)`,
    `Workspace Login URL: ${loginUrl}`,
    `HR Contact: ${resolvedHr}`,
    '',
    'First Login Instructions: Sign in with your User ID and temporary password; you will be required to change your password immediately.',
  ].filter(Boolean).join('\n');

  const html = buildWelcomeHtml({
    heading: 'Welcome to JD WorkSpace',
    fullName: user.fullName,
    codeLabel: 'Intern ID',
    codeValue: intern.internCode,
    username: user.username,
    roleLabel: 'Intern',
    employmentType: 'Intern',
    departmentName,
    positionTitle: resolvedPosition,
    domainName,
    batchName,
    joiningDate: intern.joiningDate || 'Not set',
    mentorDetails,
    hrContact: resolvedHr,
    tempPassword,
    loginUrl,
    ttlHours,
  });

  const res = await enqueueEmail({
    recipientEmail: user.email,
    recipientUserId: user.id,
    templateKey: 'intern_welcome',
    category: 'Onboarding',
    subjectOverride: subject,
    htmlOverride: html,
    textOverride: text,
    relatedType: 'intern',
    relatedId: intern.id,
    triggeredBy: createdBy,
    containsCredentials: true,
  });
  return { queued: res.queued, status: res.queued ? 'queued' : 'skipped' };
};

const sendEmployeeWelcomeEmail = async ({
  user,
  employee,
  tempPassword,
  createdBy,
  ttlHours = 24,
  roleLabel = 'Employee',
  hrContact = null,
}) => {
  const loginUrl = getWorkspaceLoginUrl();
  const resolvedPosition = employee.positionTitle || employee.designation || 'Employee';
  const resolvedHr = hrContact || process.env.HR_CONTACT_EMAIL || 'hr@jaydynamicsolutions.com';
  const subject = `Welcome to JD WorkSpace — Employee Onboarding (${employee.employeeCode})`;
  const text = [
    `Hello ${user.fullName},`,
    '',
    'Welcome to Jay Dynamic Solutions Pvt. Ltd. (JD WorkSpace).',
    `Employee ID: ${employee.employeeCode}`,
    `User ID / Username: ${user.username}`,
    `Employment Type: ${employee.employmentType || 'Full-Time'}`,
    `Role: ${roleLabel}`,
    `Department: ${employee.departmentName || 'General'}`,
    `Position: ${resolvedPosition}`,
    `Joining Date: ${employee.joiningDate || 'Not set'}`,
    `Temporary Password: ${tempPassword} (valid for ${ttlHours} hours)`,
    `Workspace Login URL: ${loginUrl}`,
    `HR Contact: ${resolvedHr}`,
    '',
    'First Login Instructions: Sign in with your User ID and temporary password; you will be required to change your password immediately.',
  ].join('\n');

  const html = buildWelcomeHtml({
    heading: 'Employee Onboarding — JD WorkSpace',
    fullName: user.fullName,
    codeLabel: 'Employee ID',
    codeValue: employee.employeeCode,
    username: user.username,
    roleLabel,
    employmentType: employee.employmentType || 'Full-Time',
    departmentName: employee.departmentName || 'General',
    positionTitle: resolvedPosition,
    joiningDate: employee.joiningDate || 'Not set',
    hrContact: resolvedHr,
    tempPassword,
    loginUrl,
    ttlHours,
  });

  const res = await enqueueEmail({
    recipientEmail: user.email,
    recipientUserId: user.id,
    templateKey: 'employee_welcome',
    category: 'Onboarding',
    subjectOverride: subject,
    htmlOverride: html,
    textOverride: text,
    relatedType: 'employee',
    relatedId: employee.id,
    triggeredBy: createdBy,
    containsCredentials: true,
  });
  return { queued: res.queued, status: res.queued ? 'queued' : 'skipped' };
};

const sendInternMentorAssignedEmail = async ({ user, intern, mentorName, mentorDesignation, mentorDepartment, mentorEmail, mentorPhone, createdBy }) => {
  if (!user || !user.email) return { queued: false, status: 'skipped' };
  const loginUrl = getWorkspaceLoginUrl();
  const subject = `JD WorkSpace — Primary Mentor Assigned (${intern.internCode})`;
  const text = [
    `Hello ${user.fullName},`,
    '',
    'Your Primary Mentor details in JD WorkSpace have been updated by HR:',
    `Mentor Name: ${mentorName}`,
    mentorDesignation ? `Position / Designation: ${mentorDesignation}` : '',
    mentorDepartment ? `Department / Organization: ${mentorDepartment}` : '',
    mentorEmail ? `Official Email: ${mentorEmail}` : '',
    mentorPhone ? `Contact: ${mentorPhone}` : '',
    '',
    `View in JD WorkSpace: ${loginUrl}`,
  ].filter(Boolean).join('\n');

  const html = `
<div style="font-family:Arial,sans-serif;background:#f4f9fb;padding:24px;color:#023047;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d8e8ee;border-radius:14px;overflow:hidden;">
    <div style="background:#023047;color:#ffffff;padding:20px 26px;">
      <strong style="font-size:18px;">JD WorkSpace</strong>
      <div style="font-size:12px;color:#8ecae6;margin-top:4px;">Jay Dynamic Solutions Pvt. Ltd.</div>
    </div>
    <div style="padding:24px;">
      <h2 style="margin:0 0 12px;color:#023047;">Primary Mentor Assigned</h2>
      <p style="margin:0 0 14px;color:#527080;">Hello ${escapeHtml(user.fullName)}, HR has assigned your Primary Mentor for internship <strong>${escapeHtml(intern.internCode)}</strong>.</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:18px;">
        <tr><td style="padding:6px 0;color:#527080;">Mentor Name</td><td style="padding:6px 0;font-weight:700;">${escapeHtml(mentorName)}</td></tr>
        ${mentorDesignation ? `<tr><td style="padding:6px 0;color:#527080;">Designation / Position</td><td style="padding:6px 0;">${escapeHtml(mentorDesignation)}</td></tr>` : ''}
        ${mentorDepartment ? `<tr><td style="padding:6px 0;color:#527080;">Department / Organization</td><td style="padding:6px 0;">${escapeHtml(mentorDepartment)}</td></tr>` : ''}
        ${mentorEmail ? `<tr><td style="padding:6px 0;color:#527080;">Official Email</td><td style="padding:6px 0;">${escapeHtml(mentorEmail)}</td></tr>` : ''}
        ${mentorPhone ? `<tr><td style="padding:6px 0;color:#527080;">Contact</td><td style="padding:6px 0;">${escapeHtml(mentorPhone)}</td></tr>` : ''}
      </table>
      <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:10px 20px;background:#fb8500;color:#023047;text-decoration:none;font-weight:700;border-radius:999px;">Open JD WorkSpace</a>
    </div>
  </div>
</div>`;

  const res = await enqueueEmail({
    recipientEmail: user.email,
    recipientUserId: user.id,
    templateKey: 'intern_mentor_assigned',
    category: 'Onboarding',
    subjectOverride: subject,
    htmlOverride: html,
    textOverride: text,
    relatedType: 'intern',
    relatedId: intern.id,
    triggeredBy: createdBy,
    containsCredentials: false,
  });
  return { queued: res.queued, status: res.queued ? 'queued' : 'skipped' };
};

const DEFAULT_TEMPLATES = [
  ['employee_onboarding', 'Onboarding', 'Employee Onboarding', 'Welcome to JD WorkSpace — Employee Onboarding ({{code}})', '<h2>Welcome {{fullName}}</h2><p>Role: {{role}} · Department: {{department}} · Employee ID: <strong>{{code}}</strong>. Joining Date: {{joiningDate}}. Sign in at <a href="{{loginUrl}}">{{loginUrl}}</a>.</p>', 'Hello {{fullName}}, Employee ID {{code}}, Role: {{role}}. Sign in at {{loginUrl}}.'],
  ['intern_onboarding', 'Onboarding', 'Intern Onboarding', 'Welcome to JD WorkSpace — Intern Onboarding ({{code}})', '<h2>Welcome {{fullName}}</h2><p>Role: Intern · Domain: {{domain}} · Intern ID: <strong>{{code}}</strong>. Sign in at <a href="{{loginUrl}}">{{loginUrl}}</a>.</p>', 'Hello {{fullName}}, Intern ID {{code}}. Sign in at {{loginUrl}}.'],
  ['account_approved', 'Approvals', 'Account Approved', 'JD WorkSpace Account Approved', '<h2>Account Approved</h2><p>Hello {{fullName}}, your account has been approved by Super Admin. Sign in at <a href="{{loginUrl}}">{{loginUrl}}</a>.</p>', 'Hello {{fullName}}, your account has been approved by Super Admin.'],
  ['account_rejected', 'Approvals', 'Account Rejected / Correction', 'JD WorkSpace Onboarding Update', '<h2>Action Required</h2><p>Hello {{fullName}}, onboarding status update: {{reason}}</p>', 'Hello {{fullName}}, reason: {{reason}}'],
  ['role_assigned', 'Roles', 'Operational Role Assigned', 'JD WorkSpace Role Assigned: {{roleName}}', '<h2>Role Assigned</h2><p>Hello {{fullName}} ({{employeeCode}}), you have been assigned the <strong>{{roleName}}</strong> role effective {{effectiveDate}} in {{department}}.</p><p>{{accessImpact}}</p>', 'Hello {{fullName}}, you were assigned role {{roleName}} effective {{effectiveDate}}. {{accessImpact}}'],
  ['role_removed', 'Roles', 'Operational Role Removed', 'JD WorkSpace Role Removed: {{roleName}}', '<h2>Role Updated</h2><p>Hello {{fullName}} ({{employeeCode}}), the <strong>{{roleName}}</strong> role has been removed effective {{effectiveDate}}.</p>', 'Hello {{fullName}}, role {{roleName}} was removed effective {{effectiveDate}}.'],
  ['password_reset', 'Security', 'Password Reset Link', 'JD WorkSpace Password Reset', '<h2>Password Reset Request</h2><p>Hello {{fullName}}, use this one-time link (valid 60 minutes) to reset your password: <a href="{{resetUrl}}">{{resetUrl}}</a></p><p>If you did not request this, contact Super Admin immediately.</p>', 'Hello {{fullName}}, one-time password reset link (valid 60 mins): {{resetUrl}}'],
  ['password_changed', 'Security', 'Password Change Confirmation', 'JD WorkSpace Password Changed', '<h2>Password Changed</h2><p>Hello {{fullName}}, your password was updated at {{timestampIst}} IST. Active sessions were refreshed for security.</p>', 'Hello {{fullName}}, your password was updated at {{timestampIst}} IST.'],
  ['leave_confirmation', 'Leave', 'Leave Request Confirmation', 'Leave Request Submitted ({{dates}})', '<h2>Leave Request Submitted</h2><p>Hello {{fullName}}, your {{leaveType}} leave request for {{dates}} has been submitted to {{approverName}}.</p>', '{{fullName}}, your {{leaveType}} leave for {{dates}} is pending review by {{approverName}}.'],
  ['leave_decision', 'Leave', 'Leave Approval / Rejection', 'Leave Request {{decision}} ({{dates}})', '<h2>Leave {{decision}}</h2><p>Hello {{fullName}}, your leave ({{dates}}) was <strong>{{decision}}</strong> by {{actorName}}. {{reason}}</p>', '{{fullName}}, your leave ({{dates}}) was {{decision}} by {{actorName}}. {{reason}}'],
  ['task_assigned', 'Tasks', 'Task Assignment', 'New Task Assigned to You — {{title}}', '<h2>Task Assigned</h2><p>Hello {{recipientName}},</p><p><strong>{{taskCode}}</strong> — {{title}} in <strong>{{projectCode}} · {{projectName}}</strong> (Team: {{teamName}})</p><p>Assigned By: {{assignedBy}} · Project Manager: {{pmName}} ({{pmEmail}}) · Priority: {{priority}} · Start: {{startDate}} · Deadline: {{dueDate}}</p><p>{{description}}</p><p><strong>Instructions:</strong> {{instructions}}</p><p><strong>Acceptance Criteria:</strong> {{acceptanceCriteria}}</p><p><a href="{{taskUrl}}">Open Task Workspace</a> · {{timestampIst}} IST</p>', 'Hello {{recipientName}}, Task {{taskCode}} ({{title}}) in {{projectCode}} (Team: {{teamName}}) assigned by {{assignedBy}}. PM: {{pmName}} ({{pmEmail}}). Priority: {{priority}}, Due: {{dueDate}}. {{taskUrl}}'],
  ['task_reassigned', 'Tasks', 'Task Reassignment', 'Task Reassigned: {{taskCode}} — {{title}}', '<h2>Task Reassignment</h2><p>Hello {{recipientName}},</p><p><strong>{{taskCode}}</strong> — {{title}}: {{roleNote}}</p><p>Reason: {{reason}}</p><p><a href="{{taskUrl}}">Open Task</a> · {{timestampIst}} IST</p>', 'Hello {{recipientName}}, Task {{taskCode}} ({{title}}): {{roleNote}} Reason: {{reason}} {{taskUrl}}'],
  ['team_lead_appointed', 'Teams', 'Team Lead Appointment', 'Team Lead Appointment: {{teamName}} ({{projectCode}})', '<h2>Team Lead Appointment</h2><p>Hello {{recipientName}},</p><p>{{roleNote}} for team <strong>{{teamName}}</strong> in project <strong>{{projectCode}} — {{projectName}}</strong>.</p><p>Appointed By: {{appointedBy}} · Project Deadline: {{targetDate}}</p><p><a href="{{projectUrl}}">Open Project Workspace</a></p>', 'Hello {{recipientName}}, {{roleNote}} for {{teamName}} in {{projectCode}} — {{projectName}}. Appointed by {{appointedBy}}. {{projectUrl}}'],
  ['team_membership_changed', 'Teams', 'Project Team Membership Update', 'Project Team Access Update: {{teamName}} ({{projectCode}})', '<h2>Team Membership Update</h2><p>Hello {{recipientName}},</p><p>{{changeNote}} for team <strong>{{teamName}}</strong> in project <strong>{{projectCode}} — {{projectName}}</strong>.</p><p>Team Lead: <strong>{{teamLeadName}}</strong><br>Assigned Project Manager: <strong>{{pmName}}</strong> ({{pmEmail}})<br>Updated By: {{actorName}}</p><p><a href="{{projectUrl}}">Open Project Workspace</a></p>', 'Hello {{recipientName}}, {{changeNote}} for {{teamName}} in {{projectCode}} — {{projectName}}. Team Lead: {{teamLeadName}}. PM: {{pmName}} ({{pmEmail}}). {{projectUrl}}'],
  ['task_ticket_created', 'Tasks', 'Task Issue / Ticket Raised', 'New Task Issue Ticket [{{ticketCode}}]: {{subject}}', '<h2>Task Issue / Ticket Raised</h2><p>Hello {{recipientName}},</p><p><strong>{{ticketCode}}</strong> was raised by <strong>{{raisedByName}}</strong> on task <strong>{{taskCode}} — {{taskTitle}}</strong> ({{projectCode}} — {{projectName}}).</p><p>Category: <strong>{{category}}</strong> · Status: <strong>{{status}}</strong></p><p><strong>Subject:</strong> {{subject}}</p><p>{{description}}</p><p><a href="{{ticketUrl}}">Open Ticket Workspace</a></p>', 'Ticket {{ticketCode}} raised by {{raisedByName}} on {{taskCode}} ({{projectCode}}). Category: {{category}}. Subject: {{subject}}. {{ticketUrl}}'],
  ['task_ticket_updated', 'Tasks', 'Task Issue / Ticket Updated', 'Ticket Update [{{ticketCode}}]: {{status}} — {{subject}}', '<h2>Task Issue / Ticket Update</h2><p>Hello {{recipientName}},</p><p><strong>{{ticketCode}}</strong> ({{taskCode}} — {{projectCode}}) has been updated by <strong>{{actorName}}</strong>.</p><p>Status: <strong>{{status}}</strong></p><p>{{updateNote}}</p><p><a href="{{ticketUrl}}">Open Ticket Workspace</a></p>', 'Ticket {{ticketCode}} ({{taskCode}}) updated by {{actorName}}. Status: {{status}}. {{updateNote}} {{ticketUrl}}'],
  ['document_shared', 'Documents', 'Official Document Shared', 'Document Shared: {{docTitle}} ({{projectCode}})', '<h2>Official Document Shared</h2><p>Hello {{recipientName}},</p><p><strong>{{docTitle}}</strong> (v{{versionNumber}}) in <strong>{{projectCode}} — {{projectName}}</strong> was shared with you ({{audienceLabel}}).</p><p><a href="{{docUrl}}">Open Document</a></p>', 'Hello {{recipientName}}, document {{docTitle}} (v{{versionNumber}}) in {{projectCode}} was shared with you. {{docUrl}}'],
  ['task_updated', 'Tasks', 'Task Status / Deadline Update', 'Task Updated: {{taskCode}} — {{status}}', '<h2>Task Update</h2><p>Hello {{recipientName}},</p><p><strong>{{taskCode}}</strong> — {{title}} is now <strong>{{status}}</strong> (Priority: {{priority}}, Deadline: {{dueDate}}).</p><p><a href="{{taskUrl}}">Open Task</a> · {{timestampIst}} IST</p>', 'Hello {{recipientName}}, Task {{taskCode}} ({{title}}) status: {{status}}, Due: {{dueDate}}. {{taskUrl}}'],
  ['task_submission', 'Tasks', 'Task Submission & Review', 'Task Review Update: {{taskCode}} — {{status}}', '<h2>Task Review Update</h2><p>Hello {{recipientName}},</p><p><strong>{{taskCode}}</strong> — {{title}} status: <strong>{{status}}</strong>.</p><p>{{feedback}}</p><p><a href="{{taskUrl}}">Open Task</a> · {{timestampIst}} IST</p>', 'Hello {{recipientName}}, Task {{taskCode}} status: {{status}}. {{feedback}} {{taskUrl}}'],
  ['task_reminder', 'Tasks', 'Task Due / Overdue Reminder', 'Task Reminder: {{taskCode}} — {{title}}', '<h2>Task Reminder</h2><p>Hello {{recipientName}},</p><p>{{reminderNote}} for <strong>{{taskCode}}</strong> — {{title}} (Due: {{dueDate}}).</p><p><a href="{{taskUrl}}">Open Task</a> · {{timestampIst}} IST</p>', 'Hello {{recipientName}}, {{reminderNote}} for {{taskCode}} ({{title}}, Due: {{dueDate}}) at {{timestampIst}} IST. {{taskUrl}}'],
  ['project_assigned', 'Projects', 'Project Assignment', 'Project Assigned: {{projectCode}} — {{projectName}}', '<h2>Project Assignment</h2><p>Hello {{recipientName}}, you have been assigned to <strong>{{projectCode}} — {{projectName}}</strong> ({{roleNote}}).</p><p>Client: {{clientName}} · Scope: {{scope}} · Priority: {{priority}} · Start: {{startDate}} · Deadline: {{targetDate}}</p><p><a href="{{projectUrl}}">Open Project Workspace</a></p>', 'Assigned to {{projectCode}} — {{projectName}} ({{roleNote}}). Priority: {{priority}}, Deadline: {{targetDate}}. {{projectUrl}}'],
  ['project_update', 'Projects', 'Project Deadline / Status Update', 'Project Update: {{projectCode}}', '<h2>Project Update</h2><p>{{projectCode}} status: <strong>{{status}}</strong> (Deadline: {{targetDate}}). {{updateNote}}</p><p><a href="{{projectUrl}}">Open Project Workspace</a></p>', 'Project {{projectCode}} status: {{status}} (Deadline: {{targetDate}}). {{updateNote}}'],
  ['meeting_invitation', 'Meetings', 'Meeting Invitation', 'Meeting Invitation: {{title}}', '<h2>Meeting Invitation</h2><p>Hello {{recipientName}}, you are invited to <strong>{{title}}</strong> ({{meetingType}}).</p><p>When: {{scheduledStart}} ({{timezone}}) · Location: {{location}}</p><p><a href="{{meetingUrl}}">View &amp; RSVP</a></p>', 'Invited to {{title}} ({{meetingType}}) at {{scheduledStart}} ({{timezone}}). {{meetingUrl}}'],
  ['meeting_rescheduled', 'Meetings', 'Meeting Rescheduled', 'Meeting Rescheduled: {{title}}', '<h2>Meeting Rescheduled</h2><p>Hello {{recipientName}}, <strong>{{title}}</strong> moved to {{scheduledStart}} ({{timezone}}). Reason: {{reason}}</p><p><a href="{{meetingUrl}}">View Meeting</a></p>', 'Meeting {{title}} rescheduled to {{scheduledStart}}. Reason: {{reason}}'],
  ['meeting_cancelled', 'Meetings', 'Meeting Cancelled', 'Meeting Cancelled: {{title}}', '<h2>Meeting Cancelled</h2><p>Hello {{recipientName}}, <strong>{{title}}</strong> has been cancelled. Reason: {{reason}}</p>', 'Meeting {{title}} cancelled. Reason: {{reason}}'],
  ['meeting_reminder', 'Meetings', 'Meeting 24h Reminder', 'Reminder: {{title}} in 24 Hours', '<h2>Meeting Reminder</h2><p>Hello {{recipientName}}, reminder for <strong>{{title}}</strong> at {{scheduledStart}} ({{timezone}}).</p><p><a href="{{meetingUrl}}">Open Meeting</a></p>', 'Reminder: {{title}} at {{scheduledStart}} ({{timezone}}). {{meetingUrl}}'],
  ['meeting_minutes_published', 'Meetings', 'Meeting Minutes Finalized', 'Minutes Published: {{title}}', '<h2>Minutes Published</h2><p>Hello {{recipientName}}, finalized minutes for <strong>{{title}}</strong> are now available.</p><p><a href="{{meetingUrl}}">Read Minutes</a></p>', 'Minutes published for {{title}}: {{meetingUrl}}'],
  ['meeting_action_item', 'Meetings', 'Meeting Action Item Assigned', 'Action Item Assigned: {{actionTitle}}', '<h2>Action Item Assigned</h2><p>Hello {{recipientName}}, you were assigned <strong>{{actionTitle}}</strong> from meeting "{{meetingTitle}}" (Due: {{dueDate}}).</p><p><a href="{{meetingUrl}}">View Action Item</a></p>', 'Action item "{{actionTitle}}" assigned (Due: {{dueDate}}). {{meetingUrl}}'],
  ['decision_published', 'Decisions', 'Decision Register Published', 'Decision Recorded: {{decisionCode}} — {{title}}', '<h2>Decision Recorded</h2><p><strong>{{decisionCode}}</strong> — {{title}} ({{scopeType}}).</p><p>{{decisionText}}</p><p><a href="{{decisionUrl}}">View Decision</a></p>', 'Decision {{decisionCode}}: {{title}} — {{decisionText}}. {{decisionUrl}}'],
  ['notification_email', 'Notifications', 'Notification Email', '[{{priority}}] {{title}}', '<h2>{{title}}</h2><p>{{message}}</p>', '[{{priority}}] {{title}}: {{message}}'],
  ['security_alert', 'Security', 'System / Security Alert', '[SECURITY ALERT] {{title}}', '<h2>Security Alert</h2><p>{{message}}</p>', 'SECURITY ALERT: {{title}} — {{message}}'],
  ['report_ready', 'Reports', 'Report Ready', 'JD WorkSpace Report Ready: {{reportName}}', '<h2>Report Ready</h2><p>Your {{reportName}} export is ready.</p>', 'Your {{reportName}} export is ready.'],
];

const seedDefaultTemplates = async () => {
  for (const [templateKey, category, name, subject, htmlBody, textBody] of DEFAULT_TEMPLATES) {
    await EmailTemplate.findOrCreate({
      where: { templateKey },
      defaults: { templateKey, category, name, subject, htmlBody, textBody, isEnabled: true },
    });
  }
};

const renderTemplateString = (template, vars = {}, { htmlEscape = false } = {}) => {
  return String(template || '').replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const val = vars[key] === undefined || vars[key] === null ? '' : String(vars[key]);
    return htmlEscape ? escapeHtml(val) : val;
  });
};

const wrapBrandedHtml = (innerHtml) => `
<div style="font-family:Arial,sans-serif;background:#f4f9fb;padding:24px;color:#023047;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d8e8ee;border-radius:14px;overflow:hidden;">
    <div style="background:#023047;color:#ffffff;padding:18px 24px;">
      <strong style="font-size:18px;">JD WorkSpace</strong>
      <div style="font-size:12px;color:#8ecae6;margin-top:2px;">Jay Dynamic Solutions Pvt. Ltd.</div>
    </div>
    <div style="padding:24px;">${innerHtml}</div>
  </div>
</div>`;

const enqueueEmail = async ({
  recipientEmail,
  recipientUserId = null,
  templateKey,
  category = 'system',
  vars = {},
  subjectOverride = null,
  htmlOverride = null,
  textOverride = null,
  relatedType = null,
  relatedId = null,
  triggeredBy = null,
  idempotencyKey = null,
  containsCredentials = false,
}) => {
  if (idempotencyKey) {
    const existing = await EmailQueue.findOne({ where: { idempotencyKey } });
    if (existing) return { queued: false, deduplicated: true, item: existing };
  }

  let subject = subjectOverride || `JD WorkSpace Notification`;
  let htmlBody = htmlOverride || '';
  let textBody = textOverride || '';

  const tpl = await EmailTemplate.findOne({ where: { templateKey } }).catch(() => null);
  if (tpl && !tpl.isEnabled) {
    return { queued: false, disabled: true };
  }
  const MANDATORY_TEMPLATES = new Set([
    'employee_welcome', 'intern_welcome', 'employee_onboarding', 'intern_onboarding',
    'account_approved', 'account_rejected', 'password_reset', 'password_changed', 'security_alert',
    'task_assigned', 'task_reassigned', 'task_updated', 'task_submission', 'task_reminder',
  ]);
  if (recipientUserId && !MANDATORY_TEMPLATES.has(templateKey) && templateKey === 'notification_email') {
    const prefRow = await SystemSetting.findOne({ where: { settingKey: `user_pref_${recipientUserId}` } }).catch(() => null);
    if (prefRow?.settingValue) {
      try {
        const pref = JSON.parse(prefRow.settingValue);
        if (pref.emailDigest === 'daily') {
          return { queued: false, deferredByPreference: true };
        }
      } catch (_) {}
    }
  }
  if (tpl) {
    subject = subjectOverride || renderTemplateString(tpl.subject, vars, { htmlEscape: false });
    htmlBody = htmlOverride || wrapBrandedHtml(renderTemplateString(tpl.htmlBody, vars, { htmlEscape: true }));
    textBody = textOverride || renderTemplateString(tpl.textBody, vars, { htmlEscape: false });
  } else if (!htmlBody) {
    htmlBody = wrapBrandedHtml(`<p>${escapeHtml(textBody || subject)}</p>`);
  }

  const shouldEncrypt = Boolean(containsCredentials || ['password_reset', 'employee_welcome', 'intern_welcome'].includes(templateKey));
  const encryptedPayload = shouldEncrypt ? encryptPayload({ htmlBody, textBody: textBody || subject }) : null;

  const item = await EmailQueue.create({
    idempotencyKey,
    recipientEmail: String(recipientEmail).trim().slice(0, 254),
    recipientUserId,
    templateKey,
    category: tpl ? tpl.category : category,
    subject: String(subject).slice(0, 200),
    htmlBody: shouldEncrypt ? '[ENCRYPTED_TRANSIENT_PAYLOAD]' : htmlBody,
    textBody: shouldEncrypt ? '[ENCRYPTED_TRANSIENT_PAYLOAD]' : (textBody || subject),
    encryptedPayload,
    relatedType,
    relatedId,
    triggeredBy,
    status: 'Queued',
    attemptCount: 0,
    maxAttempts: 3,
    nextRetryAt: new Date(),
  });

  return { queued: true, item };
};

const processEmailQueue = async ({ limit = 20, transportFn = null } = {}) => {
  const cfg = await getEffectiveSmtpConfig();
  const now = new Date();
  const items = await EmailQueue.findAll({
    where: {
      status: { [Op.in]: ['Queued', 'Retry Pending'] },
      [Op.or]: [{ nextRetryAt: null }, { nextRetryAt: { [Op.lte]: now } }],
    },
    order: [['id', 'ASC']],
    limit,
  });

  const deliveryMode = getEmailDeliveryMode();
  const results = [];
  for (const item of items) {
    await item.update({ status: 'Processing', lastAttemptAt: new Date() });
    const nextAttempt = item.attemptCount + 1;

    if (!transportFn && (deliveryMode !== 'smtp' || isReservedTestEmail(item.recipientEmail))) {
      const simMsg = isReservedTestEmail(item.recipientEmail)
        ? `Simulated (${deliveryMode}) — reserved test domain blocked`
        : `Simulated (${deliveryMode}) — no external SMTP sent`;
      console.info(`[JD WorkSpace Mail:${deliveryMode}] ${simMsg} -> ${item.recipientEmail} | ${item.templateKey} | ${item.subject}`);
      await item.update({
        attemptCount: nextAttempt,
        status: 'Accepted',
        nextRetryAt: null,
        smtpResponse: simMsg.slice(0, 255),
        ...(item.encryptedPayload ? { encryptedPayload: null, payloadPurgedAt: new Date() } : {}),
      });
      await EmailDeliveryLog.create({
        recipientEmail: item.recipientEmail,
        recipientUserId: item.recipientUserId,
        templateKey: item.templateKey,
        subject: item.subject,
        status: 'skipped',
        errorMessage: simMsg.slice(0, 255),
        createdBy: item.triggeredBy,
        createdAt: new Date(),
      }).catch(() => {});
      results.push({ id: item.id, status: 'Accepted', simulated: true, mode: deliveryMode });
      continue;
    }

    if (!transportFn && !isSmtpConfigured(cfg)) {
      const nextStatus = nextAttempt >= item.maxAttempts ? 'Permanently Failed' : 'Retry Pending';
      const backoffMs = nextAttempt * 60 * 1000;
      const purgeUpdates = nextStatus === 'Permanently Failed' && item.encryptedPayload
        ? { encryptedPayload: null, payloadPurgedAt: new Date() }
        : {};
      await item.update({
        attemptCount: nextAttempt,
        status: nextStatus,
        nextRetryAt: nextStatus === 'Retry Pending' ? new Date(Date.now() + backoffMs) : null,
        smtpResponse: 'SMTP not configured or disabled.',
        ...purgeUpdates,
      });
      await EmailDeliveryLog.create({
        recipientEmail: item.recipientEmail,
        recipientUserId: item.recipientUserId,
        templateKey: item.templateKey,
        subject: item.subject,
        status: nextStatus === 'Permanently Failed' ? 'permanently_failed' : 'retry_pending',
        errorMessage: 'SMTP not configured or disabled.',
        createdBy: item.triggeredBy,
        createdAt: new Date(),
      }).catch(() => {});
      results.push({ id: item.id, status: nextStatus });
      continue;
    }

    try {
      const decrypted = item.encryptedPayload ? decryptPayload(item.encryptedPayload) : null;
      const sendHtml = decrypted ? decrypted.htmlBody : item.htmlBody;
      const sendText = decrypted ? decrypted.textBody : item.textBody;
      const sender = transportFn || sendSmtpRaw;
      await sender(cfg, { to: item.recipientEmail, subject: item.subject, text: sendText, html: sendHtml });
      await item.update({
        attemptCount: nextAttempt,
        status: 'Accepted',
        nextRetryAt: null,
        smtpResponse: '250 Accepted by SMTP server',
        ...(item.encryptedPayload ? { encryptedPayload: null, payloadPurgedAt: new Date() } : {}),
      });
      await EmailDeliveryLog.create({
        recipientEmail: item.recipientEmail,
        recipientUserId: item.recipientUserId,
        templateKey: item.templateKey,
        subject: item.subject,
        status: 'accepted',
        sentAt: new Date(),
        createdBy: item.triggeredBy,
        createdAt: new Date(),
      }).catch(() => {});
      results.push({ id: item.id, status: 'Accepted' });
    } catch (error) {
      const nextStatus = nextAttempt >= item.maxAttempts ? 'Permanently Failed' : 'Retry Pending';
      const backoffMs = nextAttempt * 60 * 1000;
      const errMsg = String(error.message || 'SMTP error').slice(0, 255);
      await item.update({
        attemptCount: nextAttempt,
        status: nextStatus,
        nextRetryAt: nextStatus === 'Retry Pending' ? new Date(Date.now() + backoffMs) : null,
        smtpResponse: errMsg,
      });
      await EmailDeliveryLog.create({
        recipientEmail: item.recipientEmail,
        recipientUserId: item.recipientUserId,
        templateKey: item.templateKey,
        subject: item.subject,
        status: nextStatus === 'Permanently Failed' ? 'permanently_failed' : 'retry_pending',
        errorMessage: errMsg,
        createdBy: item.triggeredBy,
        createdAt: new Date(),
      }).catch(() => {});
      results.push({ id: item.id, status: nextStatus, error: errMsg });
    }
  }
  return results;
};

const testSmtpConnection = async ({ transportCheckFn = null } = {}) => {
  const cfg = await getEffectiveSmtpConfig();
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return { ok: false, status: 'unconfigured', message: 'SMTP host, username, or password (SMTP_PASSWORD env) is missing.' };
  }
  if (transportCheckFn) {
    return transportCheckFn(cfg);
  }
  return new Promise((resolve) => {
    const sock = cfg.secure
      ? tls.connect({ host: cfg.host, port: cfg.port }, () => { sock.destroy(); resolve({ ok: true, status: 'connected', message: `TLS connected to ${cfg.host}:${cfg.port}` }); })
      : net.connect({ host: cfg.host, port: cfg.port }, () => { sock.destroy(); resolve({ ok: true, status: 'connected', message: `TCP connected to ${cfg.host}:${cfg.port}` }); });
    sock.setTimeout(8000, () => { sock.destroy(); resolve({ ok: false, status: 'timeout', message: 'SMTP connection timed out.' }); });
    sock.on('error', (err) => resolve({ ok: false, status: 'error', message: err.message }));
  });
};

const sendTestEmail = async ({ to, actorUserId = null, transportFn = null } = {}) => {
  const cfg = await getEffectiveSmtpConfig();
  if (!transportFn && !isSmtpConfigured(cfg)) {
    return { sent: false, status: 'skipped', reason: 'SMTP is not configured or disabled.' };
  }
  const subject = 'JD WorkSpace — SMTP Test Email';
  const text = 'This is a test email from the JD WorkSpace Super Admin SMTP Configuration Center.';
  const html = wrapBrandedHtml('<h2>SMTP Configuration Test</h2><p>This is a test email from JD WorkSpace.</p>');
  try {
    const sender = transportFn || sendSmtpRaw;
    await sender(cfg, { to, subject, text, html });
    await EmailDeliveryLog.create({
      recipientEmail: to,
      templateKey: 'smtp_test',
      subject,
      status: 'accepted',
      sentAt: new Date(),
      createdBy: actorUserId,
      createdAt: new Date(),
    }).catch(() => {});
    return { sent: true, status: 'accepted' };
  } catch (error) {
    await EmailDeliveryLog.create({
      recipientEmail: to,
      templateKey: 'smtp_test',
      subject,
      status: 'failed',
      errorMessage: String(error.message || 'SMTP error').slice(0, 255),
      createdBy: actorUserId,
      createdAt: new Date(),
    }).catch(() => {});
    return { sent: false, status: 'failed', reason: error.message };
  }
};

const runScheduledReminders = async () => {
  const now = new Date();
  const todayStr = getIstDateString(now);
  const tomorrowStr = getIstDateString(new Date(now.getTime() + 86400000));
  const next24h = new Date(now.getTime() + 86400000);
  const baseUrl = getWorkspaceBaseUrl();

  // 1. Tasks due tomorrow (24h before due date, once per deadline)
  const dueTomorrow = await Task.findAll({
    where: {
      dueDate: tomorrowStr,
      reminder24hSentAt: null,
      assigneeUserId: { [Op.ne]: null },
      status: { [Op.notIn]: ['Approved', 'Completed', 'Cancelled'] },
    },
    include: [{ model: User, as: 'assignee', attributes: ['id', 'fullName', 'email'] }],
  });
  for (const t of dueTomorrow) {
    if (t.assignee?.email) {
      await enqueueEmail({
        recipientEmail: t.assignee.email,
        recipientUserId: t.assignee.id,
        templateKey: 'task_reminder',
        vars: { recipientName: t.assignee.fullName, taskCode: t.taskCode, title: t.title, dueDate: t.dueDate, reminderNote: `24-hour due date reminder (${now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })} IST)`, timestampIst: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true }), taskUrl: `${baseUrl}/work/tasks/${t.id}` },
        relatedType: 'task',
        relatedId: t.id,
        idempotencyKey: `task_24h_${t.id}_${t.dueDate}`,
      }).catch(() => {});
    }
    await t.update({ reminder24hSentAt: now });
  }

  // 2. Tasks overdue (single overdue email + in-app notification to Assignee and PM, no daily repeat)
  const overdueTasks = await Task.findAll({
    where: {
      dueDate: { [Op.lt]: todayStr },
      overdueAlertSentAt: null,
      assigneeUserId: { [Op.ne]: null },
      status: { [Op.notIn]: ['Approved', 'Completed', 'Cancelled'] },
    },
    include: [
      { model: User, as: 'assignee', attributes: ['id', 'fullName', 'email'] },
      {
        model: Project,
        as: 'project',
        attributes: ['id', 'projectCode', 'name', 'projectManagerId'],
        include: [{ model: User, as: 'projectManager', attributes: ['id', 'fullName', 'email'] }],
      },
    ],
  });
  for (const t of overdueTasks) {
    if (t.assignee?.email) {
      await enqueueEmail({
        recipientEmail: t.assignee.email,
        recipientUserId: t.assignee.id,
        templateKey: 'task_reminder',
        vars: { recipientName: t.assignee.fullName, taskCode: t.taskCode, title: t.title, dueDate: t.dueDate, reminderNote: `Overdue task notice (${now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })} IST)`, timestampIst: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true }), taskUrl: `${baseUrl}/work/tasks/${t.id}` },
        relatedType: 'task',
        relatedId: t.id,
        idempotencyKey: `task_overdue_${t.id}_${t.dueDate}`,
      }).catch(() => {});
    }
    await Notification.create({
      userId: t.assigneeUserId,
      title: `Task Overdue: ${t.taskCode}`,
      message: `${t.title} was due on ${t.dueDate}. Please update status or submit work.`,
      linkPath: `/work/tasks/${t.id}`,
      isRead: false,
    }).catch(() => {});

    const pm = t.project?.projectManager;
    if (pm && Number(pm.id) !== Number(t.assigneeUserId)) {
      if (pm.email) {
        await enqueueEmail({
          recipientEmail: pm.email,
          recipientUserId: pm.id,
          templateKey: 'task_reminder',
          vars: { recipientName: pm.fullName, taskCode: t.taskCode, title: t.title, dueDate: t.dueDate, reminderNote: `Overdue task alert (${t.assignee ? t.assignee.fullName : 'Assignee'}) (${now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })} IST)`, timestampIst: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true }), taskUrl: `${baseUrl}/work/tasks/${t.id}` },
          relatedType: 'task',
          relatedId: t.id,
          idempotencyKey: `task_overdue_pm_${t.id}_${t.dueDate}`,
        }).catch(() => {});
      }
      await Notification.create({
        userId: pm.id,
        title: `Task Overdue: ${t.taskCode}`,
        message: `${t.title} (${t.project.projectCode}) assigned to ${t.assignee ? t.assignee.fullName : 'member'} is overdue (due ${t.dueDate}).`,
        linkPath: `/work/tasks/${t.id}`,
        isRead: false,
      }).catch(() => {});
    }
    await t.update({ overdueAlertSentAt: now });
  }

  // 3. Meetings starting within 24 hours (single reminder per meeting)
  const upcomingMeetings = await Meeting.findAll({
    where: {
      scheduledStart: { [Op.between]: [now, next24h] },
      reminder24hSentAt: null,
      status: { [Op.in]: ['Scheduled', 'Rescheduled'] },
    },
    include: [{ model: MeetingParticipant, as: 'participants', include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'email'] }] }],
  });
  for (const m of upcomingMeetings) {
    for (const p of (m.participants || [])) {
      if (p.user?.email) {
        await enqueueEmail({
          recipientEmail: p.user.email,
          recipientUserId: p.user.id,
          templateKey: 'meeting_reminder',
          vars: { recipientName: p.user.fullName, title: m.title, scheduledStart: m.scheduledStart.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true }), timezone: m.timezone || 'Asia/Kolkata', meetingUrl: `${baseUrl}/meetings/${m.id}` },
          relatedType: 'meeting',
          relatedId: m.id,
          idempotencyKey: `meeting_24h_${m.id}_${p.user.id}`,
        }).catch(() => {});
      }
    }
    await m.update({ reminder24hSentAt: now });
  }

  // 4. Internship expiry reminders (15 days, 7 days, and end date) for active interns
  const addDaysIst = (days) => getIstDateString(new Date(now.getTime() + days * 86400000));
  const dateIn15Days = addDaysIst(15);
  const dateIn7Days = addDaysIst(7);

  const activeInterns = await Intern.findAll({
    where: {
      approvalStatus: 'approved',
      completionStatus: 'active',
      endDate: { [Op.ne]: null },
    },
    include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
  }).catch(() => []);

  if (activeInterns.length) {
    const hrUsers = await User.findAll({
      where: { status: 'active' },
      include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
      attributes: ['id'],
    }).catch(() => []);
    const hrIds = hrUsers.map((u) => u.id);

    for (const intern of activeInterns) {
      const milestones = [];
      if (intern.endDate <= dateIn15Days && intern.endDate > dateIn7Days && !intern.reminder15dSentAt) {
        milestones.push({ field: 'reminder15dSentAt', label: '15 days remaining', title: `Internship Ending in 15 Days (${intern.internCode})` });
      }
      if (intern.endDate <= dateIn7Days && intern.endDate > todayStr && !intern.reminder7dSentAt) {
        milestones.push({ field: 'reminder7dSentAt', label: '7 days remaining', title: `Internship Ending in 7 Days (${intern.internCode})` });
      }
      if (intern.endDate <= todayStr && !intern.reminderEndSentAt) {
        milestones.push({ field: 'reminderEndSentAt', label: 'End date reached', title: `Internship End Date Reached (${intern.internCode})` });
      }

      for (const ms of milestones) {
        const recipients = Array.from(new Set([intern.userId, ...hrIds].filter(Boolean)));
        await Notification.bulkCreate(
          recipients.map((uid) => ({
            userId: uid,
            title: ms.title.slice(0, 180),
            message: `${intern.user ? intern.user.fullName : intern.internCode} internship end date is ${intern.endDate} (${ms.label}).`,
            linkPath: uid === intern.userId ? '/dashboard' : '/hr/interns',
            isRead: false,
            createdAt: now,
          }))
        ).catch(() => {});
        await intern.update({ [ms.field]: now }).catch(() => {});
      }
    }
  }
};

const resolveInvitationStatus = (user, latestQueue = null, latestLog = null) => {
  if (!user) {
    return { code: 'not_invited', label: 'Not Invited', badgeClass: 'badge-muted', detail: 'No user record found.' };
  }
  if (user.lastLoginAt) {
    if (!user.mustChangePassword) {
      return { code: 'activated', label: 'Activated', badgeClass: 'badge-success', detail: 'User has logged in and completed password setup.' };
    }
    return { code: 'activated', label: 'Activated (Password Setup Pending)', badgeClass: 'badge-info', detail: 'User logged in; password change still required.' };
  }
  if (!user.mustChangePassword && !user.tempPasswordIssuedAt) {
    return { code: 'not_invited', label: 'Not Invited', badgeClass: 'badge-muted', detail: 'No temporary onboarding invitation has been issued.' };
  }
  if (user.tempPasswordExpiresAt && new Date(user.tempPasswordExpiresAt).getTime() <= Date.now()) {
    return { code: 'expired', label: 'Expired', badgeClass: 'badge-danger', detail: 'Temporary invitation password has expired before first login.' };
  }
  const queueErr = latestQueue && latestQueue.lastError ? String(latestQueue.lastError) : '';
  const logErr = latestLog && latestLog.errorMessage ? String(latestLog.errorMessage) : '';
  if ((latestLog && latestLog.status === 'skipped') || queueErr.toLowerCase().includes('smtp not configured')) {
    return {
      code: 'skipped',
      label: 'Skipped (SMTP Not Configured)',
      badgeClass: 'badge-warning',
      detail: logErr || queueErr || 'SMTP not configured in environment.',
    };
  }
  if ((latestQueue && (latestQueue.status === 'Failed' || latestQueue.status === 'Permanently Failed')) || (latestLog && latestLog.status === 'failed')) {
    return {
      code: 'failed',
      label: 'Failed',
      badgeClass: 'badge-danger',
      detail: logErr || queueErr || 'Invitation email delivery failed.',
    };
  }
  if (latestQueue && (latestQueue.status === 'Pending' || latestQueue.status === 'Processing')) {
    return {
      code: 'queued',
      label: 'Queued',
      badgeClass: 'badge-info',
      detail: 'Invitation email is queued for SMTP delivery.',
    };
  }
  if ((latestLog && latestLog.status === 'sent') || (latestQueue && latestQueue.status === 'Sent')) {
    return {
      code: 'awaiting_first_login',
      label: 'Accepted by SMTP Provider — Awaiting First Login',
      badgeClass: 'badge-info',
      detail: 'Invitation accepted by SMTP provider; awaiting first login.',
    };
  }
  return {
    code: 'awaiting_first_login',
    label: 'Awaiting First Login',
    badgeClass: 'badge-warning',
    detail: 'Temporary password issued; awaiting first login.',
  };
};

module.exports = {
  isSmtpConfigured,
  getEffectiveSmtpConfig,
  getWorkspaceBaseUrl,
  getWorkspaceLoginUrl,
  seedDefaultTemplates,
  renderTemplateString,
  enqueueEmail,
  processEmailQueue,
  runScheduledReminders,
  testSmtpConnection,
  sendTestEmail,
  sendInternWelcomeEmail,
  sendEmployeeWelcomeEmail,
  sendInternMentorAssignedEmail,
  resolveInvitationStatus,
  getEmailDeliveryMode,
  isReservedTestEmail,
};
