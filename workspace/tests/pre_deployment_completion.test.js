process.env.MYSQL_DATABASE = 'jd_workspace_test';
process.env.EMAIL_DELIVERY_MODE = 'test';
process.env.EMAIL_MODE = 'test';
require('dotenv').config();

const assert = require('assert');
const { sequelize } = require('../config/database');
const {
  User,
  Project,
  Task,
  Team,
  TeamMember,
  ProjectOfficialDocument,
  ProjectDocumentAccessLog,
  TaskTicket,
  TaskTicketComment,
  Notification,
  Candidate,
  EmailQueue,
} = require('../models');
const {
  generateCandidateTemplateXlsx,
  generateCandidateTemplateCsv,
  parseUploadedSheet,
  validateCandidateRows,
  generateErrorCsv,
} = require('../services/candidateImportService');
const { seedDefaultTemplates } = require('../services/mailService');

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
};

(async () => {
  const [[dbRow]] = await sequelize.query('SELECT DATABASE() AS db');
  if (dbRow.db !== 'jd_workspace_test') {
    throw new Error(`SAFETY ABORT: Expected jd_workspace_test, got ${dbRow.db}`);
  }
  console.log(`Verified isolated test DB: ${dbRow.db}`);

  await seedDefaultTemplates();

  await test('Phase 1: project_official_documents accepts extended file_type (PPTX, XLSX, CSV, WEBP)', async () => {
    const [cols] = await sequelize.query("SHOW COLUMNS FROM project_official_documents LIKE 'file_type'");
    assert(String(cols[0].Type).toLowerCase().includes('varchar'), `Expected VARCHAR, got ${cols[0].Type}`);
    const sa = await User.findOne({ where: { username: 'uat_sa' } });
    const proj = await Project.findOne();
    assert(sa && proj, 'Test SA and Project must exist');
    const doc = await ProjectOfficialDocument.create({
      projectId: proj.id,
      title: 'Pre-Deploy Test Deck',
      documentCategory: 'SRS',
      fileType: 'PPTX',
      description: '[SRS / Technical Specification] Automated test',
      fileName: 'deck.pptx',
      storageKey: 'test-no-disk-file.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      fileSize: 1234,
      versionNumber: 1,
      visibility: 'AdminAndPM',
      audienceType: 'OwnerShare',
      uploadedBy: sa.id,
    });
    const log = await ProjectDocumentAccessLog.create({
      documentId: doc.id,
      userId: sa.id,
      action: 'upload',
      details: 'Test upload log',
    });
    assert(doc.id && log.id);
    await log.destroy();
    await doc.destroy();
  });

  await test('Phase 2: Email templates exist for task_assigned, team_membership_changed, task_ticket_created, task_ticket_updated', async () => {
    const [rows] = await sequelize.query(
      "SELECT template_key FROM email_templates WHERE template_key IN ('task_assigned','team_membership_changed','task_ticket_created','task_ticket_updated')"
    );
    const keys = new Set(rows.map((r) => r.template_key));
    assert(keys.has('task_assigned'), 'Missing task_assigned template');
    assert(keys.has('team_membership_changed'), 'Missing team_membership_changed template');
    assert(keys.has('task_ticket_created'), 'Missing task_ticket_created template');
    assert(keys.has('task_ticket_updated'), 'Missing task_ticket_updated template');
  });

  await test('Phase 3: TaskTicket & TaskTicketComment CRUD and status lifecycle on jd_workspace_test', async () => {
    const intern = await User.findOne({ where: { username: 'uat_int_a' } });
    const pm = await User.findOne({ where: { username: 'uat_pm' } });
    const task = await Task.findOne({ where: { assigneeUserId: intern.id } });
    assert(intern && pm && task, 'Required UAT fixtures missing');
    const code = `JDS-TKT-TEST-${Date.now()}`;
    const ticket = await TaskTicket.create({
      ticketCode: code,
      projectId: task.projectId,
      taskId: task.id,
      raisedByUserId: intern.id,
      assignedPmUserId: pm.id,
      category: 'Task Requirement Clarification',
      subject: 'Clarify API response shape',
      description: 'Need clarification on the expected JSON payload fields for this task.',
      status: 'Open',
    });
    const comment = await TaskTicketComment.create({
      ticketId: ticket.id,
      authorUserId: pm.id,
      body: 'Use { ok: true, data: [...] } format.',
    });
    await ticket.update({ status: 'Resolved', resolvedAt: new Date() });
    const reloaded = await TaskTicket.findByPk(ticket.id, { include: [{ model: TaskTicketComment, as: 'comments' }] });
    assert.strictEqual(reloaded.status, 'Resolved');
    assert.strictEqual(reloaded.comments.length, 1);
    await comment.destroy();
    await ticket.destroy();
  });

  await test('Phase 4: Bulk notification delete removes ONLY the target user notifications', async () => {
    const u1 = await User.findOne({ where: { username: 'uat_int_a' } });
    const u2 = await User.findOne({ where: { username: 'uat_int_b' } });
    assert(u1 && u2);
    const n1 = await Notification.create({ userId: u1.id, title: 'Bulk Del A1', message: 'test', isRead: false, notificationType: 'system', priority: 'Normal', deliveryStatus: 'InApp' });
    const n2 = await Notification.create({ userId: u1.id, title: 'Bulk Del A2', message: 'test', isRead: true, notificationType: 'system', priority: 'Normal', deliveryStatus: 'InApp' });
    const nOther = await Notification.create({ userId: u2.id, title: 'Keep Other User', message: 'test', isRead: false, notificationType: 'system', priority: 'Normal', deliveryStatus: 'InApp' });
    const deleted = await Notification.destroy({ where: { userId: u1.id, id: [n1.id, n2.id] } });
    assert.strictEqual(deleted, 2);
    const stillExists = await Notification.findByPk(nOther.id);
    assert(stillExists, 'Other user notification must NOT be deleted');
    await nOther.destroy();
  });

  await test('Phase 5: Candidate XLSX & CSV template generation, parsing, validation, dedupe & error CSV', async () => {
    const xlsxBuf = generateCandidateTemplateXlsx();
    const csvBuf = generateCandidateTemplateCsv();
    assert(xlsxBuf.length > 500 && xlsxBuf[0] === 0x50 && xlsxBuf[1] === 0x4b, 'Valid XLSX ZIP header required');
    assert(csvBuf.toString('utf8').includes('Full Name,Email,Phone'));

    const xlsxRows = parseUploadedSheet({ ext: '.xlsx', buffer: xlsxBuf });
    assert(xlsxRows.length >= 2, 'XLSX parser must extract header + sample row');
    assert.strictEqual(xlsxRows[0][0], 'Full Name');

    const testCsv = Buffer.from([
      'Full Name,Email,Phone,Applied Role',
      'Alice Valid,alice.predeploy.test@example.com,9991112223,intern',
      'Bob Dup In File,alice.predeploy.test@example.com,9991112224,intern',
      'Charlie Bad Role,charlie.predeploy.test@example.com,9991112225,super_admin',
      'Dave Existing Email,uat_sa@example.com,9991112226,employee',
      ',missingname@example.com,123,intern',
    ].join('\r\n'), 'utf8');

    const parsed = parseUploadedSheet({ ext: '.csv', buffer: testCsv });
    const result = validateCandidateRows(parsed, [], [{ email: 'uat_sa@example.com' }]);
    assert.strictEqual(result.error, null);
    assert.strictEqual(result.validRows.length, 1);
    assert.strictEqual(result.validRows[0].email, 'alice.predeploy.test@example.com');
    assert.strictEqual(result.rejectedRows.length, 4);

    const errCsv = generateErrorCsv(result.rejectedRows).toString('utf8');
    assert(errCsv.includes('Rejection Reason'));
    assert(errCsv.includes('Duplicate email within uploaded file'));
    assert(errCsv.includes('super_admin'));
  });

  await test('Phase 6: deleteProjectPermanent blocks deletion when TaskTicket history exists', async () => {
    const sa = await User.findOne({ where: { username: 'uat_sa' } });
    const pm = await User.findOne({ where: { username: 'uat_pm' } });
    const intern = await User.findOne({ where: { username: 'uat_int_a' } });
    const uniq = Date.now();
    const project = await Project.create({
      projectCode: `JDS-PRJ-DEL-${uniq}`,
      name: `Ticket Retention Guard ${uniq}`,
      category: 'Software',
      projectScope: 'Internal',
      projectManagerId: pm.id,
      priority: 'Medium',
      status: 'Planning',
      createdBy: sa.id,
    });
    const task = await Task.create({
      taskCode: `JDS-TSK-DEL-${uniq}`,
      projectId: project.id,
      title: 'Protected Task',
      assigneeUserId: intern.id,
      priority: 'Medium',
      status: 'To Do',
      createdBy: pm.id,
    });
    const ticket = await TaskTicket.create({
      ticketCode: `JDS-TKT-DEL-${uniq}`,
      projectId: project.id,
      taskId: task.id,
      raisedByUserId: intern.id,
      assignedPmUserId: pm.id,
      category: 'Technical Error',
      subject: 'Historical ticket must block project delete',
      description: 'Retention guard regression check.',
      status: 'Open',
    });
    const comment = await TaskTicketComment.create({
      ticketId: ticket.id,
      authorUserId: pm.id,
      body: 'Preserved comment.',
    });

    const { deleteProjectPermanent } = require('../controllers/superAdminController');
    let redirectUrl = null;
    const mockReq = {
      baseUrl: '/workspace',
      params: { id: project.id },
      body: { confirmCode: project.projectCode },
      wsUser: { id: sa.id, fullName: sa.fullName, roles: ['super_admin'] },
    };
    const mockRes = {
      redirect(url) { redirectUrl = url; },
    };
    await deleteProjectPermanent(mockReq, mockRes, (e) => { throw e; });

    assert(redirectUrl && decodeURIComponent(redirectUrl).includes('This project cannot be permanently deleted because it contains task ticket history.'), `Expected ticket retention block redirect, got: ${redirectUrl}`);
    assert(await Project.findByPk(project.id), 'Project must remain intact');
    assert(await Task.findByPk(task.id), 'Task must remain intact');
    assert(await TaskTicket.findByPk(ticket.id), 'TaskTicket must remain intact');
    assert(await TaskTicketComment.findByPk(comment.id), 'TaskTicketComment must remain intact');

    // Clean up isolated synthetic records
    await comment.destroy();
    await ticket.destroy();
    await task.destroy();
    await project.destroy();
  });

  await test('Phase 7: editRejectedIntern validates internal Employee mentor via validateActiveMentorUser and preserves Intern ID', async () => {
    const { Role, UserRole, AuditLog } = require('../models');
    const hr = await User.findOne({ where: { username: 'uat_hr' } });
    const empMentor = await User.findOne({ where: { username: 'uat_emp' } });
    const internRole = await Role.findOne({ where: { slug: 'intern' } });
    const uniq = Date.now();
    const origCode = `JDS-INT-MNT-${String(uniq).slice(-6)}`;

    const u = await User.create({
      fullName: 'Mentor Regression Intern',
      username: `mnt_reg_${String(uniq).slice(-6)}`,
      email: `mnt.reg.${uniq}@example.test`,
      passwordHash: '$2b$10$dummyhash0000000000000000000000000000000000000000000',
      status: 'pending',
    });
    await UserRole.create({ userId: u.id, roleId: internRole.id });
    const intern = await require('../models').Intern.create({
      userId: u.id,
      internCode: origCode,
      phone: '9800001122',
      mode: 'Offline',
      joiningDate: '2026-12-01',
      mentorType: 'internal',
      mentorUserId: null,
      completionStatus: 'onboarding',
      approvalStatus: 'rejected',
      rejectionReason: 'Missing mentor',
    });

    const { editRejectedIntern } = require('../controllers/hrController');
    const makeRes = () => {
      const out = { redirectUrl: null };
      out.redirect = (url) => { out.redirectUrl = url; };
      return out;
    };

    // 1. Save Changes with valid internal Employee mentor -> stays rejected
    const res1 = makeRes();
    await editRejectedIntern({
      baseUrl: '/workspace',
      params: { id: intern.id },
      body: {
        fullName: 'Mentor Regression Intern Updated',
        email: `mnt.reg.${uniq}@example.test`,
        phone: '9800001199',
        joiningDate: '2026-12-01',
        endDate: '2027-03-01',
        mode: 'Hybrid',
        mentorType: 'internal',
        mentorUserId: String(empMentor.id),
        submitAction: 'save',
      },
      wsUser: { id: hr.id, fullName: hr.fullName, roles: ['hr'] },
    }, res1, (e) => { throw e; });

    await intern.reload();
    assert.strictEqual(intern.approvalStatus, 'rejected');
    assert.strictEqual(intern.internCode, origCode);
    assert.strictEqual(Number(intern.mentorUserId), Number(empMentor.id));

    // 2. Save & Resubmit with valid internal Employee mentor -> pending_approval
    const res2 = makeRes();
    await editRejectedIntern({
      baseUrl: '/workspace',
      params: { id: intern.id },
      body: {
        fullName: 'Mentor Regression Intern Updated',
        email: `mnt.reg.${uniq}@example.test`,
        phone: '9800001199',
        joiningDate: '2026-12-01',
        endDate: '2027-03-01',
        mode: 'Hybrid',
        mentorType: 'internal',
        mentorUserId: String(empMentor.id),
        submitAction: 'resubmit',
      },
      wsUser: { id: hr.id, fullName: hr.fullName, roles: ['hr'] },
    }, res2, (e) => { throw e; });

    await intern.reload();
    await u.reload();
    assert.strictEqual(intern.approvalStatus, 'pending_approval');
    assert.strictEqual(intern.internCode, origCode);
    assert.strictEqual(u.status, 'pending');

    // Clean up isolated records
    await AuditLog.destroy({ where: { targetType: 'intern', targetId: intern.id } });
    await EmailQueue.destroy({ where: { relatedType: 'intern', relatedId: intern.id } });
    await Notification.destroy({ where: { title: { [require('sequelize').Op.like]: `%${origCode}%` } } });
    await intern.destroy();
    await UserRole.destroy({ where: { userId: u.id } });
    await u.destroy();
  });

  await test('Phase 8: User defaultScope excludes passwordHash; withPasswordHash includes it and verifies scrypt login', async () => {
    const { hashPassword, verifyPassword } = require('../services/passwordService');
    const { Role, UserRole } = require('../models');
    const uniq = Date.now();
    const rawPass = `ScryptVerify!${String(uniq).slice(-6)}`;
    const hash = await hashPassword(rawPass);
    const saRole = await Role.findOne({ where: { slug: 'super_admin' } });
    const tempUser = await User.create({
      fullName: 'Auth Scope Test User',
      username: `scope_auth_${String(uniq).slice(-6)}`,
      email: `scope.auth.${uniq}@example.test`,
      passwordHash: hash,
      status: 'active',
    });
    if (saRole) await UserRole.create({ userId: tempUser.id, roleId: saRole.id });

    try {
      // 1. Default query MUST exclude passwordHash
      const defaultUser = await User.findByPk(tempUser.id);
      assert(defaultUser, 'User must be found');
      assert.strictEqual(defaultUser.passwordHash, undefined, 'defaultScope must exclude passwordHash');

      // 2. withPasswordHash scope alone MUST include passwordHash exactly once
      const scopedUser = await User.scope('withPasswordHash').findByPk(tempUser.id);
      assert(scopedUser && typeof scopedUser.passwordHash === 'string', 'withPasswordHash must include passwordHash');
      assert.strictEqual(scopedUser.passwordHash, hash);

      // 3. withPasswordHash WITH Role include (exact authController.js login query) must NOT duplicate passwordHash column
      const { Op } = require('sequelize');
      const loginUser = await User.scope('withPasswordHash').findOne({
        where: { [Op.or]: [{ username: tempUser.username }, { email: tempUser.email }] },
        include: [{ model: Role, as: 'roles', through: { attributes: [] } }],
      });
      assert(loginUser && loginUser.passwordHash === hash, 'login query with Role include must return passwordHash once');
      assert(Array.isArray(loginUser.roles) && loginUser.roles.length >= 1, 'Role association must load');

      // 4. scrypt verification matches correct password and rejects wrong password
      assert.strictEqual(await verifyPassword(rawPass, loginUser.passwordHash), true, 'Valid password must pass verifyPassword');
      assert.strictEqual(await verifyPassword(`${rawPass}_wrong`, loginUser.passwordHash), false, 'Wrong password must fail verifyPassword');
    } finally {
      await UserRole.destroy({ where: { userId: tempUser.id } });
      await tempUser.destroy();
    }
  });

  console.log(`\nALL ${passed} PRE-DEPLOYMENT COMPLETION TESTS PASSED.`);
  await sequelize.close();
})().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
