const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Domain,
  Batch,
  Candidate,
  Intern,
  Employee,
  EmailDeliveryLog,
} = require('../models');
const {
  generateInternCode,
  generateEmployeeCode,
  generateBatchCode,
  generateUniqueUsername,
  generateTemporaryPassword,
} = require('../services/idGenerator');
const { hashPassword } = require('../services/passwordService');
const {
  sendInternWelcomeEmail,
  sendEmployeeWelcomeEmail,
} = require('../services/mailService');
const { recordAuditEvent } = require('../services/auditService');

const TEMP_PASSWORD_TTL_HOURS = Number(process.env.TEMP_PASSWORD_TTL_HOURS) || 72;

const CANDIDATE_STATUSES = [
  'Applied',
  'Under Review',
  'Aptitude Test',
  'Technical Interview',
  'HR Interview',
  'Selected',
  'Rejected',
  'Waitlisted',
  'Joining Confirmed',
];

const getTempExpiry = () => new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000);

const onboardInternTransaction = async ({
  fullName,
  email,
  phone,
  college,
  degree,
  branch,
  academicYear,
  city,
  domainId,
  batchId,
  mentorUserId,
  mode,
  durationLabel,
  joiningDate,
  endDate,
  candidateId = null,
  actorUserId,
}) => {
  const internRole = await Role.findOne({ where: { slug: 'intern' } });
  if (!internRole) throw new Error('Intern role is not configured.');

  const tempPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(tempPassword);
  const tempExpiresAt = getTempExpiry();

  const result = await sequelize.transaction(async (transaction) => {
    const existing = await User.findOne({ where: { email }, attributes: ['id'], transaction });
    if (existing) {
      const err = new Error('An account with this email address already exists.');
      err.status = 409;
      throw err;
    }

    const internCode = await generateInternCode(sequelize, transaction);
    const username = await generateUniqueUsername(fullName, transaction);

    const user = await User.create({
      username,
      email,
      fullName,
      phone,
      passwordHash,
      status: 'active',
      mustChangePassword: true,
      tempPasswordExpiresAt: tempExpiresAt,
    }, { transaction });

    await UserRole.create({
      userId: user.id,
      roleId: internRole.id,
      assignedBy: actorUserId,
    }, { transaction });

    const intern = await Intern.create({
      userId: user.id,
      internCode,
      candidateId,
      batchId: batchId || null,
      domainId: domainId || null,
      mentorUserId: mentorUserId || null,
      phone,
      college: college || null,
      degree: degree || null,
      branch: branch || null,
      academicYear: academicYear || null,
      city: city || null,
      mode: mode || 'Offline',
      durationLabel: durationLabel || null,
      joiningDate,
      endDate: endDate || null,
      completionStatus: 'onboarding',
    }, { transaction });

    if (candidateId) {
      await Candidate.update(
        { convertedUserId: user.id, status: 'Joining Confirmed' },
        { where: { id: candidateId }, transaction }
      );
    }

    return { user, intern };
  });

  const [domain, batch] = await Promise.all([
    domainId ? Domain.findByPk(domainId) : null,
    batchId ? Batch.findByPk(batchId) : null,
  ]);

  const mailResult = await sendInternWelcomeEmail({
    user: result.user,
    intern: result.intern,
    domainName: domain ? domain.name : null,
    batchName: batch ? `${batch.name} (${batch.batchCode})` : null,
    tempPassword,
    createdBy: actorUserId,
    ttlHours: TEMP_PASSWORD_TTL_HOURS,
  });

  return { ...result, mailResult };
};

// Candidates
exports.listCandidates = async (req, res, next) => {
  try {
    const statusFilter = String(req.query.status || '').trim();
    const search = String(req.query.q || '').trim();
    const where = {};

    if (statusFilter && CANDIDATE_STATUSES.includes(statusFilter)) {
      where.status = statusFilter;
    }
    if (search) {
      where[Op.or] = [
        { fullName: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
        { phone: { [Op.like]: `%${search}%` } },
      ];
    }

    const [candidates, domains, batches] = await Promise.all([
      Candidate.findAll({
        where,
        include: [{ model: Domain, as: 'domain' }],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      Domain.findAll({ where: { isActive: true }, order: [['category', 'ASC'], ['name', 'ASC']] }),
      Batch.findAll({ where: { status: { [Op.in]: ['upcoming', 'active'] } }, order: [['startDate', 'DESC']] }),
    ]);

    res.render('hr/candidates', {
      title: 'Candidates & Recruitment',
      candidates,
      domains,
      batches,
      statuses: CANDIDATE_STATUSES,
      statusFilter,
      search,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createCandidate = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const fullName = String(req.body.fullName || '').trim().slice(0, 120);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 254);
  const phone = String(req.body.phone || '').trim().slice(0, 32);

  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 7) {
    return res.redirect(`${basePath}/hr/candidates?error=Valid+name,+email,+and+phone+are+required.`);
  }

  try {
    const candidate = await Candidate.create({
      fullName,
      email,
      phone,
      college: String(req.body.college || '').trim().slice(0, 160) || null,
      degree: String(req.body.degree || '').trim().slice(0, 100) || null,
      branch: String(req.body.branch || '').trim().slice(0, 100) || null,
      academicYear: String(req.body.academicYear || '').trim().slice(0, 40) || null,
      city: String(req.body.city || '').trim().slice(0, 100) || null,
      appliedRole: req.body.appliedRole === 'employee' ? 'employee' : 'intern',
      domainId: req.body.domainId ? Number(req.body.domainId) : null,
      status: 'Applied',
      createdBy: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CANDIDATE_CREATED',
      targetType: 'candidate',
      targetId: candidate.id,
    });

    res.redirect(`${basePath}/hr/candidates?notice=Candidate+added+successfully.`);
  } catch (error) {
    next(error);
  }
};

exports.updateCandidateStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const status = String(req.body.status || '').trim();
  if (!CANDIDATE_STATUSES.includes(status)) {
    return res.redirect(`${basePath}/hr/candidates?error=Invalid+candidate+status.`);
  }

  try {
    const candidate = await Candidate.findByPk(req.params.id);
    if (!candidate) {
      return res.redirect(`${basePath}/hr/candidates?error=Candidate+not+found.`);
    }

    await candidate.update({
      status,
      aptitudeStatus: String(req.body.aptitudeStatus || '').trim().slice(0, 60) || candidate.aptitudeStatus,
      interviewFeedback: String(req.body.interviewFeedback || '').trim().slice(0, 2000) || candidate.interviewFeedback,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CANDIDATE_STATUS_UPDATED',
      targetType: 'candidate',
      targetId: candidate.id,
      details: { status },
    });

    res.redirect(`${basePath}/hr/candidates?notice=Candidate+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.convertCandidateToIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const candidate = await Candidate.findByPk(req.params.id);
    if (!candidate) {
      return res.redirect(`${basePath}/hr/candidates?error=Candidate+not+found.`);
    }
    if (candidate.convertedUserId) {
      return res.redirect(`${basePath}/hr/candidates?error=Candidate+has+already+been+converted.`);
    }
    if (!['Selected', 'Joining Confirmed'].includes(candidate.status)) {
      return res.redirect(`${basePath}/hr/candidates?error=Only+Selected+or+Joining+Confirmed+candidates+can+be+converted.`);
    }

    const joiningDate = String(req.body.joiningDate || '').trim() || new Date().toISOString().slice(0, 10);
    const { user, intern, mailResult } = await onboardInternTransaction({
      fullName: candidate.fullName,
      email: candidate.email,
      phone: candidate.phone,
      college: candidate.college,
      degree: candidate.degree,
      branch: candidate.branch,
      academicYear: candidate.academicYear,
      city: candidate.city,
      domainId: candidate.domainId,
      batchId: req.body.batchId ? Number(req.body.batchId) : null,
      mode: req.body.mode || 'Offline',
      joiningDate,
      candidateId: candidate.id,
      actorUserId: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_CREATED_FROM_CANDIDATE',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, userId: user.id, candidateId: candidate.id, emailStatus: mailResult.status },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Intern ${intern.internCode} created (${mailResult.status}).`)}`);
  } catch (error) {
    if (error.status === 409) {
      return res.redirect(`${basePath}/hr/candidates?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

// Batches & Domains
exports.listBatches = async (req, res, next) => {
  try {
    const [batches, domains] = await Promise.all([
      Batch.findAll({
        include: [
          { model: Domain, as: 'domain' },
          { model: User, as: 'hrOwner', attributes: ['id', 'fullName'] },
        ],
        order: [['startDate', 'DESC']],
      }),
      Domain.findAll({ order: [['category', 'ASC'], ['name', 'ASC']] }),
    ]);

    res.render('hr/batches', {
      title: 'Batches & Domains',
      batches,
      domains,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createDomain = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 100);
  const category = ['IT', 'Mechanical', 'Other'].includes(req.body.category) ? req.body.category : 'IT';
  if (!name) return res.redirect(`${basePath}/hr/batches?error=Domain+name+is+required.`);

  try {
    await Domain.create({ name, category, isActive: true, createdBy: req.wsUser.id });
    await recordAuditEvent({ req, actorUserId: req.wsUser.id, action: 'DOMAIN_CREATED', targetType: 'domain', details: { name, category } });
    res.redirect(`${basePath}/hr/batches?notice=Domain+added.`);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${basePath}/hr/batches?error=Domain+already+exists.`);
    }
    next(error);
  }
};

exports.createBatch = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 120);
  const startDate = String(req.body.startDate || '').trim();
  const endDate = String(req.body.endDate || '').trim();

  if (!name || !startDate || !endDate) {
    return res.redirect(`${basePath}/hr/batches?error=Batch+name,+start+date,+and+end+date+are+required.`);
  }

  try {
    const batch = await sequelize.transaction(async (transaction) => {
      const batchCode = await generateBatchCode(sequelize, transaction);
      return Batch.create({
        batchCode,
        name,
        domainId: req.body.domainId ? Number(req.body.domainId) : null,
        mode: ['Online', 'Offline', 'Hybrid'].includes(req.body.mode) ? req.body.mode : 'Offline',
        startDate,
        endDate,
        durationLabel: String(req.body.durationLabel || '').trim().slice(0, 60) || null,
        hrUserId: req.wsUser.id,
        status: ['upcoming', 'active'].includes(req.body.status) ? req.body.status : 'active',
      }, { transaction });
    });

    await recordAuditEvent({ req, actorUserId: req.wsUser.id, action: 'BATCH_CREATED', targetType: 'batch', targetId: batch.id, details: { batchCode: batch.batchCode } });
    res.redirect(`${basePath}/hr/batches?notice=${encodeURIComponent(`Batch ${batch.batchCode} created.`)}`);
  } catch (error) {
    next(error);
  }
};

// Interns
exports.listInterns = async (req, res, next) => {
  try {
    const isMentorOnly = !req.wsUser.roles.some((r) => r === 'super_admin' || r === 'hr');
    const search = String(req.query.q || '').trim();
    const where = isMentorOnly ? { mentorUserId: req.wsUser.id } : {};

    const [interns, domains, batches, mentors, emailLogs] = await Promise.all([
      Intern.findAll({
        where,
        include: [
          {
            model: User,
            as: 'user',
            attributes: ['id', 'username', 'email', 'fullName', 'status'],
            where: search ? {
              [Op.or]: [
                { fullName: { [Op.like]: `%${search}%` } },
                { email: { [Op.like]: `%${search}%` } },
                { username: { [Op.like]: `%${search}%` } },
              ],
            } : undefined,
          },
          { model: Domain, as: 'domain' },
          { model: Batch, as: 'batch' },
          { model: User, as: 'mentor', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      Domain.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Batch.findAll({ order: [['startDate', 'DESC']] }),
      User.findAll({
        include: [{ model: Role, as: 'roles', where: { slug: 'mentor' }, required: true }],
        attributes: ['id', 'fullName'],
      }),
      isMentorOnly ? [] : EmailDeliveryLog.findAll({
        where: { templateKey: 'intern_welcome' },
        order: [['createdAt', 'DESC']],
        limit: 15,
      }),
    ]);

    res.render('hr/interns', {
      title: isMentorOnly ? 'Assigned Interns' : 'Intern Management',
      interns,
      domains,
      batches,
      mentors,
      emailLogs,
      isMentorOnly,
      search,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const fullName = String(req.body.fullName || '').trim().slice(0, 120);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 254);
  const phone = String(req.body.phone || '').trim().slice(0, 32);
  const joiningDate = String(req.body.joiningDate || '').trim();

  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 7 || !joiningDate) {
    return res.redirect(`${basePath}/hr/interns?error=Full+name,+valid+email,+phone,+and+joining+date+are+required.`);
  }

  try {
    const { user, intern, mailResult } = await onboardInternTransaction({
      fullName,
      email,
      phone,
      college: String(req.body.college || '').trim().slice(0, 160),
      degree: String(req.body.degree || '').trim().slice(0, 100),
      branch: String(req.body.branch || '').trim().slice(0, 100),
      academicYear: String(req.body.academicYear || '').trim().slice(0, 40),
      city: String(req.body.city || '').trim().slice(0, 100),
      domainId: req.body.domainId ? Number(req.body.domainId) : null,
      batchId: req.body.batchId ? Number(req.body.batchId) : null,
      mentorUserId: req.body.mentorUserId ? Number(req.body.mentorUserId) : null,
      mode: ['Online', 'Offline', 'Hybrid'].includes(req.body.mode) ? req.body.mode : 'Offline',
      durationLabel: String(req.body.durationLabel || '').trim().slice(0, 60),
      joiningDate,
      endDate: String(req.body.endDate || '').trim() || null,
      actorUserId: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_CREATED',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, userId: user.id, emailStatus: mailResult.status },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Intern ${intern.internCode} onboarded (email: ${mailResult.status}).`)}`);
  } catch (error) {
    if (error.status === 409) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.resendInternWelcome = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id, {
      include: [
        { model: User, as: 'user' },
        { model: Domain, as: 'domain' },
        { model: Batch, as: 'batch' },
      ],
    });
    if (!intern || !intern.user) {
      return res.redirect(`${basePath}/hr/interns?error=Intern+not+found.`);
    }

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    await intern.user.update({
      passwordHash,
      mustChangePassword: true,
      tempPasswordExpiresAt: getTempExpiry(),
    });

    const mailResult = await sendInternWelcomeEmail({
      user: intern.user,
      intern,
      domainName: intern.domain ? intern.domain.name : null,
      batchName: intern.batch ? `${intern.batch.name} (${intern.batch.batchCode})` : null,
      tempPassword,
      createdBy: req.wsUser.id,
      ttlHours: TEMP_PASSWORD_TTL_HOURS,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_WELCOME_RESENT',
      targetType: 'intern',
      targetId: intern.id,
      details: { emailStatus: mailResult.status },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Welcome email ${mailResult.status} for ${intern.internCode}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.convertInternToEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id, {
      include: [{ model: User, as: 'user' }],
    });
    if (!intern || !intern.user) {
      return res.redirect(`${basePath}/hr/interns?error=Intern+not+found.`);
    }
    if (intern.completionStatus === 'converted') {
      return res.redirect(`${basePath}/hr/interns?error=Intern+is+already+converted.`);
    }

    const designation = String(req.body.designation || 'Software Engineer').trim().slice(0, 100);
    const departmentName = String(req.body.departmentName || 'Engineering').trim().slice(0, 100);
    const joiningDate = String(req.body.joiningDate || '').trim() || new Date().toISOString().slice(0, 10);

    const employee = await sequelize.transaction(async (transaction) => {
      const employeeCode = await generateEmployeeCode(sequelize, transaction);
      const created = await Employee.create({
        userId: intern.userId,
        employeeCode,
        convertedFromInternId: intern.id,
        departmentName,
        designation,
        employmentType: 'Full-Time',
        phone: intern.phone,
        joiningDate,
        employmentStatus: 'active',
      }, { transaction });

      await intern.update({ completionStatus: 'converted' }, { transaction });
      return created;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_CONVERTED_TO_EMPLOYEE',
      targetType: 'employee',
      targetId: employee.id,
      details: { employeeCode: employee.employeeCode, internCode: intern.internCode },
    });

    res.redirect(`${basePath}/hr/employees?notice=${encodeURIComponent(`Intern ${intern.internCode} converted to ${employee.employeeCode}.`)}`);
  } catch (error) {
    next(error);
  }
};

// Employees
exports.listEmployees = async (req, res, next) => {
  try {
    const [employees, roles] = await Promise.all([
      Employee.findAll({
        include: [
          { model: User, as: 'user', attributes: ['id', 'username', 'email', 'fullName', 'status'] },
          { model: User, as: 'reportingManager', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      Role.findAll({
        where: { slug: { [Op.in]: ['hr', 'project_manager', 'team_lead', 'mentor'] } },
        order: [['hierarchyLevel', 'DESC']],
      }),
    ]);

    res.render('hr/employees', {
      title: 'Employee Management',
      employees,
      roles,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const fullName = String(req.body.fullName || '').trim().slice(0, 120);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 254);
  const designation = String(req.body.designation || '').trim().slice(0, 100);
  const joiningDate = String(req.body.joiningDate || '').trim();
  const roleSlug = String(req.body.roleSlug || 'mentor').trim();

  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !designation || !joiningDate) {
    return res.redirect(`${basePath}/hr/employees?error=Full+name,+valid+email,+designation,+and+joining+date+are+required.`);
  }

  const allowedStaffRoles = ['hr', 'project_manager', 'team_lead', 'mentor'];
  if (!allowedStaffRoles.includes(roleSlug)) {
    return res.redirect(`${basePath}/hr/employees?error=Invalid+staff+role+selected.`);
  }

  try {
    const role = await Role.findOne({ where: { slug: roleSlug } });
    if (!role) return res.redirect(`${basePath}/hr/employees?error=Role+not+found.`);

    const tempPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(tempPassword);
    const phone = String(req.body.phone || '').trim().slice(0, 32) || null;

    const { user, employee } = await sequelize.transaction(async (transaction) => {
      const existing = await User.findOne({ where: { email }, attributes: ['id'], transaction });
      if (existing) {
        const err = new Error('An account with this email address already exists.');
        err.status = 409;
        throw err;
      }

      const employeeCode = await generateEmployeeCode(sequelize, transaction);
      const username = await generateUniqueUsername(fullName, transaction);

      const createdUser = await User.create({
        username,
        email,
        fullName,
        phone,
        passwordHash,
        status: 'active',
        mustChangePassword: true,
        tempPasswordExpiresAt: getTempExpiry(),
      }, { transaction });

      await UserRole.create({
        userId: createdUser.id,
        roleId: role.id,
        assignedBy: req.wsUser.id,
      }, { transaction });

      const createdEmployee = await Employee.create({
        userId: createdUser.id,
        employeeCode,
        departmentName: String(req.body.departmentName || '').trim().slice(0, 100) || null,
        designation,
        employmentType: ['Full-Time', 'Part-Time', 'Contract', 'Probation'].includes(req.body.employmentType)
          ? req.body.employmentType
          : 'Full-Time',
        phone,
        joiningDate,
        employmentStatus: 'active',
      }, { transaction });

      return { user: createdUser, employee: createdEmployee };
    });

    const mailResult = await sendEmployeeWelcomeEmail({
      user,
      employee,
      tempPassword,
      createdBy: req.wsUser.id,
      ttlHours: TEMP_PASSWORD_TTL_HOURS,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_CREATED',
      targetType: 'employee',
      targetId: employee.id,
      details: { employeeCode: employee.employeeCode, role: roleSlug, emailStatus: mailResult.status },
    });

    res.redirect(`${basePath}/hr/employees?notice=${encodeURIComponent(`Employee ${employee.employeeCode} created (email: ${mailResult.status}).`)}`);
  } catch (error) {
    if (error.status === 409) {
      return res.redirect(`${basePath}/hr/employees?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};
