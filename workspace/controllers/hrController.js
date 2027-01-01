const path = require('path');
const fs = require('fs');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Role,
  UserRole,
  Department,
  Designation,
  Domain,
  Batch,
  Candidate,
  CandidateInterview,
  Intern,
  InternLifecycleEvent,
  InternMentor,
  Employee,
  Shift,
  UserShiftAssignment,
  EmailDeliveryLog,
  Notification,
  Task,
} = require('../models');
const {
  generateInternCode,
  generateEmployeeCode,
  generateBatchCode,
  generateUniqueUsername,
  generateTemporaryPassword,
} = require('../services/idGenerator');
const { hashPassword } = require('../services/passwordService');
const { sendInternWelcomeEmail, sendInternMentorAssignedEmail, enqueueEmail, getWorkspaceBaseUrl } = require('../services/mailService');
const { RESUME_DIR } = require('../middleware/upload');
const { recordAuditEvent } = require('../services/auditService');
const { computeTaskTrackingSummary } = require('../services/projectTrackingService');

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

const CANDIDATE_STAGE_TRANSITIONS = {
  Applied: new Set(['Applied', 'Under Review', 'Aptitude Test', 'Technical Interview', 'HR Interview', 'Rejected']),
  'Under Review': new Set(['Under Review', 'Aptitude Test', 'Technical Interview', 'HR Interview', 'Waitlisted', 'Rejected']),
  'Aptitude Test': new Set(['Aptitude Test', 'Technical Interview', 'HR Interview', 'Selected', 'Waitlisted', 'Rejected']),
  'Technical Interview': new Set(['Technical Interview', 'HR Interview', 'Selected', 'Waitlisted', 'Rejected']),
  'HR Interview': new Set(['HR Interview', 'Selected', 'Waitlisted', 'Rejected']),
  Waitlisted: new Set(['Waitlisted', 'Technical Interview', 'HR Interview', 'Selected', 'Rejected']),
  Selected: new Set(['Selected', 'Joining Confirmed', 'Waitlisted', 'Rejected']),
  'Joining Confirmed': new Set(['Joining Confirmed', 'Selected', 'Rejected']),
  Rejected: new Set(['Rejected', 'Under Review']),
};

const computeDurationLabel = (joiningDate, endDate, fallbackLabel = null) => {
  if (!joiningDate || !endDate) return fallbackLabel || null;
  const start = new Date(`${joiningDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return fallbackLabel || null;
  const days = Math.round((end - start) / 86400000) + 1;
  if (days >= 28) {
    const months = Math.max(1, Math.round(days / 30));
    return `${months} Month${months > 1 ? 's' : ''} (${days} days)`;
  }
  return `${days} Day${days > 1 ? 's' : ''}`;
};

const resolveCanonicalDesignation = async ({ designationId, positionTitle, fallbackTitle = null }) => {
  if (designationId) {
    const des = await Designation.findByPk(Number(designationId));
    if (des) return { designationId: des.id, positionTitle: des.name };
  }
  const clean = String(positionTitle || fallbackTitle || '').trim().slice(0, 120) || null;
  return { designationId: null, positionTitle: clean };
};

const notifyHrUsers = async (title, message, linkPath = '/hr/interns') => {
  const hrUsers = await User.findAll({
    where: { status: 'active' },
    include: [{ model: Role, as: 'roles', where: { slug: 'hr' }, required: true, through: { attributes: [] } }],
    attributes: ['id'],
  });
  if (!hrUsers.length) return;
  const now = new Date();
  await Notification.bulkCreate(
    hrUsers.map((u) => ({
      userId: u.id,
      title: title.slice(0, 180),
      message: message.slice(0, 500),
      linkPath,
      isRead: false,
      createdAt: now,
    }))
  ).catch(() => {});
};

const validateActiveMentorUser = async (mentorUserId) => {
  if (!mentorUserId) return null;
  const mentor = await User.findOne({
    where: { id: Number(mentorUserId), status: 'active' },
    include: [
      { model: Role, as: 'roles', required: false, through: { attributes: [] } },
      {
        model: Employee,
        as: 'employeeProfile',
        attributes: ['id', 'departmentId', 'departmentName', 'designation', 'positionTitle', 'employmentStatus', 'approvalStatus'],
        required: false,
      },
    ],
  });
  const hasActiveEmployeeProfile = Boolean(
    mentor?.employeeProfile && ['active', 'on_leave'].includes(mentor.employeeProfile.employmentStatus)
  );
  const hasEmployeeRole = Boolean(mentor?.roles?.some((r) => r.slug === 'employee'));
  if (!mentor || (!hasActiveEmployeeProfile && !hasEmployeeRole)) {
    const err = new Error('Selected Mentor must be an active Employee.');
    err.status = 400;
    throw err;
  }
  return mentor;
};

const getTempExpiry = () => new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 60 * 60 * 1000);

const notifySuperAdmins = async (title, message, linkPath = '/admin/approvals', { emailKey = null, relatedType = null, relatedId = null, triggeredBy = null } = {}) => {
  const admins = await User.findAll({
    where: { status: 'active' },
    include: [{ model: Role, as: 'roles', where: { slug: 'super_admin' }, required: true, through: { attributes: [] } }],
    attributes: ['id', 'email', 'fullName'],
  });
  if (!admins.length) return;
  const now = new Date();
  await Notification.bulkCreate(
    admins.map((a) => ({
      userId: a.id,
      title: title.slice(0, 180),
      message: message.slice(0, 500),
      linkPath,
      isRead: false,
      createdAt: now,
    }))
  ).catch(() => {});
  if (emailKey) {
    const destUrl = `${getWorkspaceBaseUrl()}${linkPath.startsWith('/') ? linkPath : `/${linkPath}`}`;
    for (const a of admins) {
      if (!a.email) continue;
      await enqueueEmail({
        recipientEmail: a.email,
        recipientUserId: a.id,
        templateKey: 'notification_email',
        vars: {
          priority: 'Important',
          title: title.slice(0, 180),
          message: `${message}\n\nReview in JD WorkSpace: ${destUrl}`,
        },
        relatedType: relatedType || 'intern',
        relatedId: relatedId || null,
        triggeredBy: triggeredBy || null,
        idempotencyKey: `${emailKey}_${a.id}`,
      }).catch(() => {});
    }
  }
};

const resolveDomainId = async ({ domainId, newDomainName, newDomainCategory, actorUserId, transaction }) => {
  const trimmedNew = String(newDomainName || '').trim().slice(0, 100);
  if (trimmedNew) {
    const category = ['IT', 'Mechanical', 'Other'].includes(newDomainCategory) ? newDomainCategory : 'IT';
    const existing = await Domain.findOne({
      where: sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), trimmedNew.toLowerCase()),
      transaction,
    });
    if (existing) {
      if (!existing.isActive) {
        const err = new Error(`Domain "${existing.name}" already exists and is inactive.`);
        err.status = 409;
        throw err;
      }
      return existing.id;
    }
    const created = await Domain.create({
      name: trimmedNew,
      category,
      isActive: true,
      createdBy: actorUserId,
    }, { transaction });
    return created.id;
  }

  if (domainId) {
    const selected = await Domain.findOne({ where: { id: Number(domainId), isActive: true }, transaction });
    if (!selected) {
      const err = new Error('Selected domain is inactive or not found.');
      err.status = 400;
      throw err;
    }
    return selected.id;
  }

  return null;
};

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
  newDomainName,
  newDomainCategory,
  departmentId,
  designationId = null,
  positionTitle = null,
  batchId,
  mentorUserId,
  mentorType = null,
  externalMentorName = null,
  externalMentorDesignation = null,
  externalMentorDepartment = null,
  externalMentorEmail = null,
  externalMentorPhone = null,
  mode,
  durationLabel,
  joiningDate,
  endDate,
  candidateId = null,
  actorUserId,
}) => {
  const internRole = await Role.findOne({ where: { slug: 'intern' } });
  if (!internRole) throw new Error('Intern role is not configured.');

  const isExternalMentor = mentorType === 'external' && Boolean(String(externalMentorName || '').trim());
  const activeInternalMentor = !isExternalMentor && mentorUserId ? await validateActiveMentorUser(mentorUserId) : null;
  if (departmentId) {
    const dept = await Department.findOne({ where: { id: Number(departmentId), isActive: true }, attributes: ['id'] });
    if (!dept) {
      const err = new Error('Selected department is invalid or inactive.');
      err.status = 400;
      throw err;
    }
  }
  if (batchId) {
    const batch = await Batch.findByPk(Number(batchId), { attributes: ['id'] });
    if (!batch) {
      const err = new Error('Selected batch is invalid or not found.');
      err.status = 400;
      throw err;
    }
  }
  if (designationId) {
    const des = await Designation.findOne({ where: { id: Number(designationId), isActive: true }, attributes: ['id'] });
    if (!des) {
      const err = new Error('Selected position / designation is invalid or inactive.');
      err.status = 400;
      throw err;
    }
  }
  const canonicalDesig = await resolveCanonicalDesignation({ designationId, positionTitle, fallbackTitle: 'Intern' });
  const computedDuration = computeDurationLabel(joiningDate, endDate, durationLabel);

  const placeholderPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(placeholderPassword);

  const result = await sequelize.transaction(async (transaction) => {
    const existing = await User.findOne({ where: { email }, attributes: ['id'], transaction });
    if (existing) {
      const err = new Error('An account with this email address already exists.');
      err.status = 409;
      throw err;
    }

    const resolvedDomainId = await resolveDomainId({
      domainId,
      newDomainName,
      newDomainCategory,
      actorUserId,
      transaction,
    });

    const internCode = await generateInternCode(sequelize, transaction);
    const username = await generateUniqueUsername(fullName, transaction);

    // Account starts pending until Super Admin approves
    const user = await User.create({
      username,
      email,
      fullName,
      phone,
      passwordHash,
      status: 'pending',
      mustChangePassword: true,
      tempPasswordExpiresAt: null,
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
      domainId: resolvedDomainId,
      departmentId: departmentId || null,
      designationId: canonicalDesig.designationId,
      positionTitle: canonicalDesig.positionTitle,
      mentorUserId: activeInternalMentor ? activeInternalMentor.id : null,
      mentorType: isExternalMentor ? 'external' : (activeInternalMentor ? 'internal' : null),
      externalMentorName: isExternalMentor ? String(externalMentorName).trim().slice(0, 120) : null,
      externalMentorDesignation: isExternalMentor ? String(externalMentorDesignation || '').trim().slice(0, 120) || null : null,
      externalMentorDepartment: isExternalMentor ? String(externalMentorDepartment || '').trim().slice(0, 120) || null : null,
      externalMentorEmail: isExternalMentor ? String(externalMentorEmail || '').trim().toLowerCase().slice(0, 254) || null : null,
      externalMentorPhone: isExternalMentor ? String(externalMentorPhone || '').trim().slice(0, 32) || null : null,
      phone,
      college: college || null,
      degree: degree || null,
      branch: branch || null,
      academicYear: academicYear || null,
      city: city || null,
      mode: mode || 'Offline',
      durationLabel: computedDuration,
      joiningDate,
      endDate: endDate || null,
      completionStatus: 'onboarding',
      approvalStatus: 'pending_approval',
    }, { transaction });

    if (activeInternalMentor) {
      await InternMentor.create({
        internId: intern.id,
        mentorType: 'internal',
        mentorUserId: activeInternalMentor.id,
        fullName: activeInternalMentor.fullName,
        designation: activeInternalMentor.employeeProfile ? (activeInternalMentor.employeeProfile.positionTitle || activeInternalMentor.employeeProfile.designation) : 'Mentor',
        departmentName: activeInternalMentor.employeeProfile ? activeInternalMentor.employeeProfile.departmentName : null,
        email: activeInternalMentor.email,
        phone: activeInternalMentor.phone,
        isActive: true,
        reason: 'Initial mentor assignment during onboarding',
        assignedBy: actorUserId,
        assignedAt: new Date(),
      }, { transaction });
      await InternLifecycleEvent.create({
        internId: intern.id,
        eventType: 'mentor_assigned',
        previousMentorId: null,
        newMentorId: activeInternalMentor.id,
        reason: 'Initial mentor assignment during onboarding',
        actorUserId,
        createdAt: new Date(),
      }, { transaction });
    } else if (isExternalMentor) {
      await InternMentor.create({
        internId: intern.id,
        mentorType: 'external',
        mentorUserId: null,
        fullName: intern.externalMentorName,
        designation: intern.externalMentorDesignation,
        departmentName: intern.externalMentorDepartment,
        email: intern.externalMentorEmail,
        phone: intern.externalMentorPhone,
        isActive: true,
        reason: 'Initial external mentor assignment during onboarding',
        assignedBy: actorUserId,
        assignedAt: new Date(),
      }, { transaction });
      await InternLifecycleEvent.create({
        internId: intern.id,
        eventType: 'mentor_assigned',
        previousMentorId: null,
        newMentorId: null,
        reason: `External Mentor assigned: ${intern.externalMentorName}`,
        actorUserId,
        createdAt: new Date(),
      }, { transaction });
    }

    if (candidateId) {
      await Candidate.update(
        { convertedUserId: user.id, status: 'Joining Confirmed' },
        { where: { id: candidateId }, transaction }
      );
    }

    return { user, intern };
  });

  await notifySuperAdmins(
    `Pending Intern Approval (${result.intern.internCode})`,
    `${result.user.fullName} has been submitted by HR for Super Admin approval.`
  );

  return result;
};

// ==================== CANDIDATES ====================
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

    const [candidates, domains, departments, designations, batches, interviewers] = await Promise.all([
      Candidate.findAll({
        where,
        include: [
          { model: Domain, as: 'domain' },
          { model: Department, as: 'department', attributes: ['id', 'name', 'code'] },
          {
            model: CandidateInterview,
            as: 'interviews',
            include: [{ model: User, as: 'interviewer', attributes: ['id', 'fullName'] }],
            required: false,
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      Domain.findAll({ where: { isActive: true }, order: [['category', 'ASC'], ['name', 'ASC']] }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Designation.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Batch.findAll({ where: { status: { [Op.in]: ['upcoming', 'active'] } }, order: [['startDate', 'DESC']] }),
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: { [Op.in]: ['hr', 'project_manager', 'team_lead', 'mentor'] } }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName'],
        order: [['fullName', 'ASC']],
      }),
    ]);

    res.render('hr/candidates', {
      title: 'Candidates & Recruitment',
      candidates,
      domains,
      departments,
      designations,
      batches,
      interviewers,
      statuses: CANDIDATE_STATUSES,
      stageTransitions: CANDIDATE_STAGE_TRANSITIONS,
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
    const existingCandidate = await Candidate.findOne({
      where: {
        [Op.or]: [{ email }, { phone }],
        status: { [Op.ne]: 'Rejected' },
      },
      attributes: ['id', 'fullName', 'email', 'status'],
    });
    if (existingCandidate) {
      return res.redirect(`${basePath}/hr/candidates?error=${encodeURIComponent(`An active candidate profile already exists for ${existingCandidate.fullName} (${existingCandidate.email} — ${existingCandidate.status}).`)}`);
    }

    const resume = req.uploadedResume || null;
    const candidate = await sequelize.transaction(async (transaction) => {
      const resolvedDomainId = await resolveDomainId({
        domainId: req.body.domainId,
        newDomainName: req.body.newDomainName,
        newDomainCategory: req.body.newDomainCategory,
        actorUserId: req.wsUser.id,
        transaction,
      });

      return Candidate.create({
        fullName,
        email,
        phone,
        college: String(req.body.college || '').trim().slice(0, 160) || null,
        degree: String(req.body.degree || '').trim().slice(0, 100) || null,
        branch: String(req.body.branch || '').trim().slice(0, 100) || null,
        academicYear: String(req.body.academicYear || '').trim().slice(0, 40) || null,
        city: String(req.body.city || '').trim().slice(0, 100) || null,
        appliedRole: req.body.appliedRole === 'employee' ? 'employee' : 'intern',
        domainId: resolvedDomainId,
        departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
        positionTitle: String(req.body.positionTitle || '').trim().slice(0, 120) || null,
        skills: String(req.body.skills || '').trim().slice(0, 1000) || null,
        education: String(req.body.education || '').trim().slice(0, 255) || null,
        experienceSummary: String(req.body.experienceSummary || '').trim().slice(0, 255) || null,
        applicationSource: String(req.body.applicationSource || '').trim().slice(0, 80) || null,
        resumeStorageKey: resume ? resume.storageKey : null,
        resumeFileName: resume ? resume.fileName : null,
        resumeMimeType: resume ? resume.mimeType : null,
        resumeFileSize: resume ? resume.fileSize : null,
        hrRemarks: String(req.body.hrRemarks || '').trim().slice(0, 2000) || null,
        status: 'Applied',
        createdBy: req.wsUser.id,
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CANDIDATE_CREATED',
      targetType: 'candidate',
      targetId: candidate.id,
      details: { hasResume: Boolean(resume) },
    });

    res.redirect(`${basePath}/hr/candidates?notice=Candidate+added+successfully.`);
  } catch (error) {
    if (error.status === 400 || error.status === 409) {
      return res.redirect(`${basePath}/hr/candidates?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.downloadCandidateResume = async (req, res, next) => {
  try {
    const candidate = await Candidate.findByPk(req.params.id);
    if (!candidate || !candidate.resumeStorageKey) {
      return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Candidate resume not found.' });
    }
    const resolvedPath = path.resolve(RESUME_DIR, candidate.resumeStorageKey);
    if (!resolvedPath.startsWith(path.resolve(RESUME_DIR)) || !fs.existsSync(resolvedPath)) {
      return res.status(404).render('error', { title: 'File Missing', statusCode: 404, message: 'Resume file is unavailable.' });
    }
    res.set('X-Content-Type-Options', 'nosniff');
    res.download(resolvedPath, candidate.resumeFileName || 'resume.pdf');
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

    const allowedNext = CANDIDATE_STAGE_TRANSITIONS[candidate.status] || new Set(CANDIDATE_STATUSES);
    if (!allowedNext.has(status)) {
      return res.redirect(`${basePath}/hr/candidates?error=${encodeURIComponent(`Invalid stage transition from ${candidate.status} to ${status}.`)}`);
    }

    const prevStatus = candidate.status;
    await candidate.update({
      status,
      aptitudeStatus: String(req.body.aptitudeStatus || '').trim().slice(0, 60) || candidate.aptitudeStatus,
      interviewFeedback: String(req.body.interviewFeedback || '').trim().slice(0, 2000) || candidate.interviewFeedback,
      interviewAt: req.body.interviewAt ? new Date(req.body.interviewAt) : candidate.interviewAt,
      interviewerUserId: req.body.interviewerUserId ? Number(req.body.interviewerUserId) : candidate.interviewerUserId,
      meetingLink: String(req.body.meetingLink || '').trim().slice(0, 500) || candidate.meetingLink,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CANDIDATE_STATUS_UPDATED',
      targetType: 'candidate',
      targetId: candidate.id,
      details: { previousStatus: prevStatus, status },
    });

    res.redirect(`${basePath}/hr/candidates?notice=Candidate+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.recordCandidateInterview = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const candidate = await Candidate.findByPk(req.params.id);
    if (!candidate) {
      return res.redirect(`${basePath}/hr/candidates?error=Candidate+not+found.`);
    }

    const roundType = ['Screening', 'Aptitude Test', 'Technical Interview', 'HR Interview', 'Final Review'].includes(req.body.roundType)
      ? req.body.roundType
      : 'Technical Interview';
    const status = ['Scheduled', 'Completed', 'Cancelled', 'No Show'].includes(req.body.roundStatus)
      ? req.body.roundStatus
      : 'Scheduled';
    const decision = ['Pending', 'Passed', 'Hold', 'Rejected'].includes(req.body.decision)
      ? req.body.decision
      : 'Pending';
    const interviewAt = req.body.interviewAt ? new Date(req.body.interviewAt) : null;
    const interviewerUserId = req.body.interviewerUserId ? Number(req.body.interviewerUserId) : null;
    const feedback = String(req.body.feedback || '').trim().slice(0, 2000) || null;
    const meetingLink = String(req.body.meetingLink || '').trim().slice(0, 500) || null;
    const rawScore = req.body.score !== undefined && req.body.score !== '' ? Number(req.body.score) : null;
    const score = rawScore !== null && !Number.isNaN(rawScore) ? Math.max(0, Math.min(100, rawScore)) : null;

    const round = await CandidateInterview.create({
      candidateId: candidate.id,
      roundType,
      interviewAt,
      interviewerUserId,
      status,
      feedback,
      score,
      meetingLink,
      decision,
      createdBy: req.wsUser.id,
    });

    await candidate.update({
      interviewAt: interviewAt || candidate.interviewAt,
      interviewerUserId: interviewerUserId || candidate.interviewerUserId,
      meetingLink: meetingLink || candidate.meetingLink,
      interviewFeedback: feedback || candidate.interviewFeedback,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CANDIDATE_INTERVIEW_RECORDED',
      targetType: 'candidate',
      targetId: candidate.id,
      details: { roundId: round.id, roundType, status, decision },
    });

    res.redirect(`${basePath}/hr/candidates?notice=${encodeURIComponent(`Recorded ${roundType} round for ${candidate.fullName}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.convertCandidate = async (req, res, next) => {
  try {
    const candidate = await Candidate.findByPk(req.params.id, { attributes: ['id', 'appliedRole'] });
    if (candidate && (candidate.appliedRole === 'employee' || req.body.targetType === 'employee')) {
      return exports.convertCandidateToEmployee(req, res, next);
    }
    return exports.convertCandidateToIntern(req, res, next);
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
    const { user, intern } = await onboardInternTransaction({
      fullName: candidate.fullName,
      email: candidate.email,
      phone: candidate.phone,
      college: candidate.college,
      degree: candidate.degree,
      branch: candidate.branch,
      academicYear: candidate.academicYear,
      city: candidate.city,
      domainId: candidate.domainId,
      departmentId: req.body.departmentId ? Number(req.body.departmentId) : candidate.departmentId,
      positionTitle: req.body.positionTitle || candidate.positionTitle || 'Intern',
      batchId: req.body.batchId ? Number(req.body.batchId) : null,
      mode: req.body.mode || 'Offline',
      joiningDate,
      endDate: String(req.body.endDate || '').trim() || null,
      candidateId: candidate.id,
      actorUserId: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_SUBMITTED_FROM_CANDIDATE',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, userId: user.id, candidateId: candidate.id, approvalStatus: 'pending_approval' },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Intern ${intern.internCode} created and submitted for Super Admin approval.`)}`);
  } catch (error) {
    if (error.status === 409 || error.status === 400) {
      return res.redirect(`${basePath}/hr/candidates?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.convertCandidateToEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const candidate = await Candidate.findByPk(req.params.id);
    if (!candidate) {
      return res.redirect(`${basePath}/hr/candidates?error=Candidate+not+found.`);
    }
    if (candidate.convertedUserId || candidate.convertedEmployeeId) {
      return res.redirect(`${basePath}/hr/candidates?error=Candidate+has+already+been+converted.`);
    }
    if (!['Selected', 'Joining Confirmed'].includes(candidate.status)) {
      return res.redirect(`${basePath}/hr/candidates?error=Only+Selected+or+Joining+Confirmed+candidates+can+be+converted.`);
    }

    const employeeRole = await Role.findOne({ where: { slug: 'employee' } });
    if (!employeeRole) {
      return res.redirect(`${basePath}/hr/candidates?error=Base+employee+role+is+missing.`);
    }

    const departmentId = req.body.departmentId ? Number(req.body.departmentId) : candidate.departmentId;
    const dept = departmentId ? await Department.findByPk(departmentId) : null;
    const canonicalDesig = await resolveCanonicalDesignation({
      designationId: req.body.designationId,
      positionTitle: req.body.positionTitle || candidate.positionTitle,
      fallbackTitle: 'Software Engineer',
    });
    const joiningDate = String(req.body.joiningDate || '').trim() || new Date().toISOString().slice(0, 10);
    const employmentType = ['Full-Time', 'Part-Time', 'Contract', 'Probation'].includes(req.body.employmentType)
      ? req.body.employmentType
      : 'Full-Time';

    const placeholderPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(placeholderPassword);

    const { user, employee } = await sequelize.transaction(async (transaction) => {
      const existing = await User.findOne({ where: { email: candidate.email }, attributes: ['id'], transaction });
      if (existing) {
        const err = new Error('An account with this candidate email address already exists.');
        err.status = 409;
        throw err;
      }

      const employeeCode = await generateEmployeeCode(sequelize, transaction);
      const username = await generateUniqueUsername(candidate.fullName, transaction);

      const createdUser = await User.create({
        username,
        email: candidate.email,
        fullName: candidate.fullName,
        phone: candidate.phone,
        passwordHash,
        status: 'pending',
        mustChangePassword: true,
        tempPasswordExpiresAt: null,
      }, { transaction });

      await UserRole.create({
        userId: createdUser.id,
        roleId: employeeRole.id,
        assignedBy: req.wsUser.id,
      }, { transaction });

      const createdEmployee = await Employee.create({
        userId: createdUser.id,
        employeeCode,
        candidateId: candidate.id,
        departmentId: dept ? dept.id : null,
        departmentName: dept ? dept.name : null,
        designationId: canonicalDesig.designationId,
        positionTitle: canonicalDesig.positionTitle,
        designation: canonicalDesig.positionTitle || 'Employee',
        employmentType,
        phone: candidate.phone,
        joiningDate,
        employmentStatus: 'active',
        approvalStatus: 'pending_approval',
      }, { transaction });

      await candidate.update({
        convertedUserId: createdUser.id,
        convertedEmployeeId: createdEmployee.id,
        status: 'Joining Confirmed',
      }, { transaction });

      return { user: createdUser, employee: createdEmployee };
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_SUBMITTED_FROM_CANDIDATE',
      targetType: 'employee',
      targetId: employee.id,
      details: { employeeCode: employee.employeeCode, userId: user.id, candidateId: candidate.id, approvalStatus: 'pending_approval' },
    });

    await notifySuperAdmins(
      `Pending Employee Approval (${employee.employeeCode})`,
      `${user.fullName} (${employee.designation}) converted from candidate and submitted for Super Admin approval.`
    );

    res.redirect(`${basePath}/hr/employees?notice=${encodeURIComponent(`Employee ${employee.employeeCode} created from candidate and submitted for Super Admin approval.`)}`);
  } catch (error) {
    if (error.status === 409 || error.status === 400) {
      return res.redirect(`${basePath}/hr/candidates?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

// ==================== BATCHES & DOMAINS ====================
exports.listBatches = async (req, res, next) => {
  try {
    const domainQuery = String(req.query.domainQ || '').trim();
    const domainWhere = domainQuery ? { name: { [Op.like]: `%${domainQuery}%` } } : {};

    const [batches, domains, activeDomains] = await Promise.all([
      Batch.findAll({
        include: [
          { model: Domain, as: 'domain' },
          { model: User, as: 'hrOwner', attributes: ['id', 'fullName'] },
        ],
        order: [['startDate', 'DESC']],
      }),
      Domain.findAll({ where: domainWhere, order: [['category', 'ASC'], ['name', 'ASC']] }),
      Domain.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
    ]);

    res.render('hr/batches', {
      title: 'Batches & Domains',
      batches,
      domains,
      activeDomains,
      domainQuery,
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
    const existing = await Domain.findOne({
      where: sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), name.toLowerCase()),
    });
    if (existing) {
      return res.redirect(`${basePath}/hr/batches?error=Domain+already+exists.`);
    }

    await Domain.create({ name, category, isActive: true, createdBy: req.wsUser.id });
    await recordAuditEvent({ req, actorUserId: req.wsUser.id, action: 'DOMAIN_CREATED', targetType: 'domain', details: { name, category } });
    res.redirect(`${basePath}/hr/batches?notice=Domain+added.`);
  } catch (error) {
    next(error);
  }
};

exports.toggleDomain = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const domain = await Domain.findByPk(req.params.id);
    if (!domain) return res.redirect(`${basePath}/hr/batches?error=Domain+not+found.`);
    await domain.update({ isActive: !domain.isActive });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: domain.isActive ? 'DOMAIN_ACTIVATED' : 'DOMAIN_DEACTIVATED',
      targetType: 'domain',
      targetId: domain.id,
    });
    res.redirect(`${basePath}/hr/batches?notice=${encodeURIComponent(`Domain ${domain.name} is now ${domain.isActive ? 'active' : 'inactive'}.`)}`);
  } catch (error) {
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

// ==================== INTERNS ====================
exports.listInterns = async (req, res, next) => {
  try {
    const isMentorOnly = false;
    const search = String(req.query.q || '').trim();
    const activeTab = ['active', 'pending', 'completed', 'converted', 'all'].includes(String(req.query.tab || '').trim())
      ? String(req.query.tab).trim()
      : 'active';
    const where = {};
    if (activeTab === 'active') {
      where.completionStatus = 'active';
      where.approvalStatus = 'approved';
    } else if (activeTab === 'pending') {
      where.approvalStatus = { [Op.in]: ['pending_approval', 'rejected'] };
    } else if (activeTab === 'completed') {
      where.completionStatus = { [Op.in]: ['completed', 'dropped'] };
    } else if (activeTab === 'converted') {
      where.completionStatus = 'converted';
    }

    const [interns, domains, departments, designations, batches, mentors, emailLogs] = await Promise.all([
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
          { model: Department, as: 'department' },
          { model: Designation, as: 'designationRef', required: false },
          { model: User, as: 'mentor', attributes: ['id', 'fullName', 'email'] },
          {
            model: InternLifecycleEvent,
            as: 'lifecycleEvents',
            include: [
              { model: User, as: 'previousMentor', attributes: ['id', 'fullName'], required: false },
              { model: User, as: 'newMentor', attributes: ['id', 'fullName'], required: false },
            ],
            required: false,
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      Domain.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Designation.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Batch.findAll({ order: [['startDate', 'DESC']] }),
      User.findAll({
        where: { status: 'active' },
        include: [
          {
            model: Employee,
            as: 'employeeProfile',
            where: { employmentStatus: { [Op.in]: ['active', 'on_leave'] } },
            attributes: ['id', 'departmentId', 'designation'],
            required: true,
          },
        ],
        attributes: ['id', 'fullName'],
        order: [['fullName', 'ASC']],
      }),
      isMentorOnly ? [] : EmailDeliveryLog.findAll({
        where: { templateKey: 'intern_welcome' },
        order: [['createdAt', 'DESC']],
        limit: 15,
      }),
    ]);

    const internUserIds = interns.map((i) => i.userId).filter(Boolean);
    const [internTasks, linkedEmployees, activeCount, pendingCount, completedCount, convertedCount] = await Promise.all([
      internUserIds.length
        ? Task.findAll({
          where: { assigneeUserId: { [Op.in]: internUserIds } },
          attributes: ['id', 'assigneeUserId', 'status', 'dueDate'],
        })
        : [],
      internUserIds.length
        ? Employee.findAll({
          where: { userId: { [Op.in]: internUserIds } },
          attributes: ['id', 'userId', 'employeeCode', 'joiningDate', 'convertedFromInternId', 'employmentStatus'],
        })
        : [],
      Intern.count({ where: { completionStatus: 'active', approvalStatus: 'approved' } }),
      Intern.count({ where: { approvalStatus: { [Op.in]: ['pending_approval', 'rejected'] } } }),
      Intern.count({ where: { completionStatus: { [Op.in]: ['completed', 'dropped'] } } }),
      Intern.count({ where: { completionStatus: 'converted' } }),
    ]);
    const convertedEmployeeByUser = {};
    for (const emp of linkedEmployees) {
      convertedEmployeeByUser[Number(emp.userId)] = emp;
    }
    const tasksByInternUser = new Map();
    for (const t of internTasks) {
      const uid = Number(t.assigneeUserId);
      if (!tasksByInternUser.has(uid)) tasksByInternUser.set(uid, []);
      tasksByInternUser.get(uid).push(t);
    }
    const progressMap = {};
    for (const uid of internUserIds) {
      progressMap[uid] = computeTaskTrackingSummary(tasksByInternUser.get(Number(uid)) || []);
    }

    const formDraft = req.session?.hrInternDraft || null;
    if (req.session && req.session.hrInternDraft) {
      delete req.session.hrInternDraft;
    }

    res.render('hr/interns', {
      title: isMentorOnly ? 'Assigned Interns' : 'Intern Management',
      interns,
      progressMap,
      domains,
      departments,
      designations,
      batches,
      mentors,
      emailLogs,
      isMentorOnly,
      search,
      activeTab,
      tabCounts: { active: activeCount, pending: pendingCount, completed: completedCount, converted: convertedCount },
      convertedEmployeeByUser,
      formDraft,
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
  const endDate = String(req.body.endDate || '').trim() || null;
  const mentorType = req.body.mentorType === 'external' ? 'external' : 'internal';
  const externalMentorName = String(req.body.externalMentorName || '').trim().slice(0, 120);
  const externalMentorEmail = String(req.body.externalMentorEmail || '').trim().toLowerCase().slice(0, 254);
  const mode = ['Online', 'Offline', 'Hybrid'].includes(req.body.mode) ? req.body.mode : 'Offline';

  const draft = {
    fullName,
    email,
    phone,
    joiningDate,
    endDate: endDate || '',
    domainId: req.body.domainId ? String(req.body.domainId) : '',
    newDomainName: String(req.body.newDomainName || '').trim().slice(0, 100),
    departmentId: req.body.departmentId ? String(req.body.departmentId) : '',
    designationId: req.body.designationId ? String(req.body.designationId) : '',
    batchId: req.body.batchId ? String(req.body.batchId) : '',
    mode,
    college: String(req.body.college || '').trim().slice(0, 160),
    durationLabel: String(req.body.durationLabel || '').trim().slice(0, 60),
    mentorType,
    mentorUserId: req.body.mentorUserId ? String(req.body.mentorUserId) : '',
    externalMentorName,
    externalMentorDesignation: String(req.body.externalMentorDesignation || '').trim().slice(0, 120),
    externalMentorDepartment: String(req.body.externalMentorDepartment || '').trim().slice(0, 120),
    externalMentorEmail,
    externalMentorPhone: String(req.body.externalMentorPhone || '').trim().slice(0, 32),
  };

  const failRedirect = (message) => {
    if (req.session) req.session.hrInternDraft = draft;
    return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(message)}`);
  };

  if (!fullName || fullName.length < 2) {
    return failRedirect('Full Name is required (minimum 2 characters).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return failRedirect('Please enter a valid Email address.');
  }
  if (phone.length < 7) {
    return failRedirect('Please enter a valid Phone number (minimum 7 characters).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) {
    return failRedirect('Please select a valid Joining Date (YYYY-MM-DD).');
  }
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return failRedirect('End Date must be a valid YYYY-MM-DD date.');
  }
  if (endDate && endDate < joiningDate) {
    return failRedirect('End Date must be on or after the Joining Date.');
  }
  if (mentorType === 'external') {
    if (!externalMentorName) {
      return failRedirect('External Mentor Full Name is required when Option B is selected.');
    }
    if (externalMentorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(externalMentorEmail)) {
      return failRedirect('Please enter a valid Official Email for the external mentor.');
    }
  }

  try {
    const { user, intern } = await onboardInternTransaction({
      fullName,
      email,
      phone,
      college: draft.college,
      degree: String(req.body.degree || '').trim().slice(0, 100),
      branch: String(req.body.branch || '').trim().slice(0, 100),
      academicYear: String(req.body.academicYear || '').trim().slice(0, 40),
      city: String(req.body.city || '').trim().slice(0, 100),
      domainId: req.body.domainId ? Number(req.body.domainId) : null,
      newDomainName: draft.newDomainName,
      newDomainCategory: req.body.newDomainCategory,
      departmentId: req.body.departmentId ? Number(req.body.departmentId) : null,
      designationId: req.body.designationId ? Number(req.body.designationId) : null,
      positionTitle: String(req.body.positionTitle || '').trim().slice(0, 120) || null,
      batchId: req.body.batchId ? Number(req.body.batchId) : null,
      mentorUserId: mentorType === 'internal' && req.body.mentorUserId ? Number(req.body.mentorUserId) : null,
      mentorType,
      externalMentorName: mentorType === 'external' ? externalMentorName : null,
      externalMentorDesignation: mentorType === 'external' ? draft.externalMentorDesignation : null,
      externalMentorDepartment: mentorType === 'external' ? draft.externalMentorDepartment : null,
      externalMentorEmail: mentorType === 'external' ? externalMentorEmail : null,
      externalMentorPhone: mentorType === 'external' ? draft.externalMentorPhone : null,
      mode,
      durationLabel: draft.durationLabel,
      joiningDate,
      endDate,
      actorUserId: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_SUBMITTED_FOR_APPROVAL',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, userId: user.id, approvalStatus: 'pending_approval' },
    });

    if (req.session && req.session.hrInternDraft) delete req.session.hrInternDraft;
    res.redirect(`${basePath}/hr/interns?tab=pending&notice=${encodeURIComponent(`Intern ${intern.internCode} created and submitted for Super Admin approval.`)}`);
  } catch (error) {
    if (error.status === 409 || error.status === 400) {
      return failRedirect(error.message);
    }
    next(error);
  }
};

exports.updateInternMaster = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id);
    if (!intern) return res.redirect(`${basePath}/hr/interns?error=Intern+not+found.`);

    const departmentId = req.body.departmentId ? Number(req.body.departmentId) : intern.departmentId;
    const canonicalDesig = await resolveCanonicalDesignation({
      designationId: req.body.designationId,
      positionTitle: req.body.positionTitle,
      fallbackTitle: intern.positionTitle || 'Intern',
    });
    const prev = { departmentId: intern.departmentId, designationId: intern.designationId, positionTitle: intern.positionTitle };

    await intern.update({
      departmentId,
      designationId: canonicalDesig.designationId,
      positionTitle: canonicalDesig.positionTitle,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_MASTER_UPDATED',
      targetType: 'intern',
      targetId: intern.id,
      details: { previous: prev, updated: { departmentId, designationId: canonicalDesig.designationId, positionTitle: canonicalDesig.positionTitle } },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Updated master profile for ${intern.internCode}.`)}`);
  } catch (error) {
    next(error);
  }
};

const getInternMutationBlockReason = (intern) => {
  if (!intern) return 'Intern not found.';
  if (intern.completionStatus === 'converted') return 'This intern has already been converted to an Employee. Post-conversion intern actions are disabled.';
  if (intern.completionStatus === 'dropped') return 'This internship was terminated and can no longer be modified.';
  return null;
};

exports.assignInternMentor = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id, {
      include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'email'] }],
    });
    const blockReason = getInternMutationBlockReason(intern);
    if (blockReason) return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(blockReason)}`);
    if (!intern || !intern.user) return res.redirect(`${basePath}/hr/interns?error=Intern+not+found.`);

    const mentorType = req.body.mentorType === 'external' ? 'external' : 'internal';
    const previousMentorId = intern.mentorUserId ? Number(intern.mentorUserId) : null;
    const hadPriorMentor = Boolean(previousMentorId || (intern.mentorType === 'external' && intern.externalMentorName));
    const eventType = hadPriorMentor ? 'mentor_reassigned' : 'mentor_assigned';
    const now = new Date();

    if (mentorType === 'external') {
      const extName = String(req.body.externalMentorName || '').trim().slice(0, 120);
      const extDesig = String(req.body.externalMentorDesignation || '').trim().slice(0, 120) || null;
      const extDept = String(req.body.externalMentorDepartment || '').trim().slice(0, 120) || null;
      const extEmail = String(req.body.externalMentorEmail || '').trim().toLowerCase().slice(0, 254) || null;
      const extPhone = String(req.body.externalMentorPhone || '').trim().slice(0, 32) || null;
      if (!extName) {
        return res.redirect(`${basePath}/hr/interns?error=Mentor+Full+Name+is+required+for+manually+added+mentor.`);
      }
      const reason = String(req.body.reason || '').trim().slice(0, 500) || (hadPriorMentor ? `Reassigned to external mentor ${extName}` : `External mentor ${extName} assigned`);

      await sequelize.transaction(async (transaction) => {
        await InternMentor.update({ isActive: false, endedAt: now }, { where: { internId: intern.id, isActive: true }, transaction });
        await InternMentor.create({
          internId: intern.id,
          mentorType: 'external',
          mentorUserId: null,
          fullName: extName,
          designation: extDesig,
          departmentName: extDept,
          email: extEmail,
          phone: extPhone,
          isActive: true,
          reason,
          assignedBy: req.wsUser.id,
          assignedAt: now,
        }, { transaction });
        await intern.update({
          mentorUserId: null,
          mentorType: 'external',
          externalMentorName: extName,
          externalMentorDesignation: extDesig,
          externalMentorDepartment: extDept,
          externalMentorEmail: extEmail,
          externalMentorPhone: extPhone,
        }, { transaction });
        await InternLifecycleEvent.create({
          internId: intern.id,
          eventType,
          previousMentorId,
          newMentorId: null,
          reason,
          actorUserId: req.wsUser.id,
          createdAt: now,
        }, { transaction });
      });

      const notifications = [{
        userId: intern.userId,
        title: hadPriorMentor ? 'Primary Mentor Reassigned' : 'Primary Mentor Assigned',
        message: `${extName}${extDesig ? ` (${extDesig})` : ''} has been assigned as your Primary Mentor.`,
        linkPath: '/dashboard',
        isRead: false,
        createdAt: now,
      }];
      if (previousMentorId) {
        notifications.push({
          userId: previousMentorId,
          title: `Mentor Assignment Ended (${intern.internCode})`,
          message: `${intern.user.fullName} has been reassigned to ${extName}.`,
          linkPath: '/dashboard',
          isRead: false,
          createdAt: now,
        });
      }
      await Notification.bulkCreate(notifications).catch(() => {});
      await notifyHrUsers(
        `${hadPriorMentor ? 'Mentor Reassigned' : 'Mentor Assigned'} (${intern.internCode})`,
        `External mentor ${extName} assigned to ${intern.user.fullName}.`
      );

      if (intern.approvalStatus === 'approved') {
        await sendInternMentorAssignedEmail({
          user: intern.user,
          intern,
          mentorName: extName,
          mentorDesignation: extDesig,
          mentorDepartment: extDept,
          mentorEmail: extEmail,
          mentorPhone: extPhone,
          createdBy: req.wsUser.id,
        }).catch(() => {});
      }

      await recordAuditEvent({
        req,
        actorUserId: req.wsUser.id,
        action: hadPriorMentor ? 'INTERN_MENTOR_REASSIGNED' : 'INTERN_MENTOR_ASSIGNED',
        targetType: 'intern',
        targetId: intern.id,
        details: { internCode: intern.internCode, mentorType: 'external', externalMentorName: extName, previousMentorId, reason },
      });

      return res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`External Primary Mentor ${extName} assigned to ${intern.internCode}.`)}`);
    }

    const newMentorId = req.body.mentorUserId ? Number(req.body.mentorUserId) : null;
    if (!newMentorId) return res.redirect(`${basePath}/hr/interns?error=Select+an+active+Mentor.`);

    const mentor = await validateActiveMentorUser(newMentorId);
    if (previousMentorId === Number(mentor.id) && intern.mentorType !== 'external') {
      return res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`${mentor.fullName} is already the Primary Mentor for ${intern.internCode}.`)}`);
    }

    const reason = String(req.body.reason || '').trim().slice(0, 500) || (hadPriorMentor ? 'Mentor reassignment by HR' : 'Mentor assignment by HR');
    const mentorDesig = mentor.employeeProfile ? (mentor.employeeProfile.positionTitle || mentor.employeeProfile.designation) : 'Mentor';
    const mentorDept = mentor.employeeProfile ? mentor.employeeProfile.departmentName : null;

    await sequelize.transaction(async (transaction) => {
      await InternMentor.update({ isActive: false, endedAt: now }, { where: { internId: intern.id, isActive: true }, transaction });
      await InternMentor.create({
        internId: intern.id,
        mentorType: 'internal',
        mentorUserId: mentor.id,
        fullName: mentor.fullName,
        designation: mentorDesig,
        departmentName: mentorDept,
        email: mentor.email,
        phone: mentor.phone,
        isActive: true,
        reason,
        assignedBy: req.wsUser.id,
        assignedAt: now,
      }, { transaction });
      await intern.update({
        mentorUserId: mentor.id,
        mentorType: 'internal',
        externalMentorName: null,
        externalMentorDesignation: null,
        externalMentorDepartment: null,
        externalMentorEmail: null,
        externalMentorPhone: null,
      }, { transaction });
      await InternLifecycleEvent.create({
        internId: intern.id,
        eventType,
        previousMentorId,
        newMentorId: mentor.id,
        reason,
        actorUserId: req.wsUser.id,
        createdAt: now,
      }, { transaction });
    });

    const notifications = [
      {
        userId: intern.userId,
        title: hadPriorMentor ? 'Primary Mentor Reassigned' : 'Primary Mentor Assigned',
        message: `${mentor.fullName} has been assigned as your Primary Mentor.`,
        linkPath: '/dashboard',
        isRead: false,
        createdAt: now,
      },
      {
        userId: mentor.id,
        title: `Intern Assigned: ${intern.user.fullName} (${intern.internCode})`,
        message: `HR assigned you as Primary Mentor for ${intern.user.fullName}.`,
        linkPath: '/dashboard',
        isRead: false,
        createdAt: now,
      },
    ];
    if (previousMentorId && previousMentorId !== Number(mentor.id)) {
      notifications.push({
        userId: previousMentorId,
        title: `Mentor Assignment Ended (${intern.internCode})`,
        message: `${intern.user.fullName} has been reassigned to ${mentor.fullName}.`,
        linkPath: '/dashboard',
        isRead: false,
        createdAt: now,
      });
    }
    await Notification.bulkCreate(notifications).catch(() => {});
    await notifyHrUsers(
      `${hadPriorMentor ? 'Mentor Reassigned' : 'Mentor Assigned'} (${intern.internCode})`,
      `Internal mentor ${mentor.fullName} assigned to ${intern.user.fullName}.`
    );

    if (intern.approvalStatus === 'approved') {
      await sendInternMentorAssignedEmail({
        user: intern.user,
        intern,
        mentorName: mentor.fullName,
        mentorDesignation: mentorDesig,
        mentorDepartment: mentorDept,
        mentorEmail: mentor.email,
        mentorPhone: mentor.phone,
        createdBy: req.wsUser.id,
      }).catch(() => {});
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: hadPriorMentor ? 'INTERN_MENTOR_REASSIGNED' : 'INTERN_MENTOR_ASSIGNED',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, mentorType: 'internal', previousMentorId, newMentorId: mentor.id, reason },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Primary Mentor updated to ${mentor.fullName} for ${intern.internCode}.`)}`);
  } catch (error) {
    if (error.status === 400) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.extendInternship = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id, { include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] });
    const blockReason = getInternMutationBlockReason(intern);
    if (blockReason) return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(blockReason)}`);

    const newEndDate = String(req.body.newEndDate || '').trim();
    const reason = String(req.body.reason || '').trim().slice(0, 500) || 'Internship duration extended by HR';
    if (!newEndDate || (intern.endDate && newEndDate <= intern.endDate) || newEndDate <= intern.joiningDate) {
      return res.redirect(`${basePath}/hr/interns?error=New+end+date+must+be+after+the+current+end+date+and+joining+date.`);
    }

    const previousEndDate = intern.endDate || null;
    const durationLabel = computeDurationLabel(intern.joiningDate, newEndDate, intern.durationLabel);

    await sequelize.transaction(async (transaction) => {
      await intern.update({
        endDate: newEndDate,
        durationLabel,
        reminder15dSentAt: null,
        reminder7dSentAt: null,
        reminderEndSentAt: null,
      }, { transaction });
      await InternLifecycleEvent.create({
        internId: intern.id,
        eventType: 'extension',
        previousEndDate,
        newEndDate,
        reason,
        actorUserId: req.wsUser.id,
        createdAt: new Date(),
      }, { transaction });
    });

    await Notification.create({
      userId: intern.userId,
      title: `Internship Extended Until ${newEndDate}`,
      message: `HR extended your internship end date${previousEndDate ? ` from ${previousEndDate}` : ''} to ${newEndDate}.`,
      linkPath: '/dashboard',
      isRead: false,
      createdAt: new Date(),
    }).catch(() => {});

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERNSHIP_EXTENDED',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, previousEndDate, newEndDate, durationLabel, reason },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Internship ${intern.internCode} extended to ${newEndDate}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.terminateInternship = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id, { include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] });
    const blockReason = getInternMutationBlockReason(intern);
    if (blockReason) return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(blockReason)}`);

    const terminationDate = String(req.body.terminationDate || '').trim() || new Date().toISOString().slice(0, 10);
    const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (!reason) {
      return res.redirect(`${basePath}/hr/interns?error=Termination+reason+is+required.`);
    }

    const previousEndDate = intern.endDate || null;
    await sequelize.transaction(async (transaction) => {
      await intern.update({
        completionStatus: 'dropped',
        terminationDate,
        terminationReason: reason,
        endDate: terminationDate,
        durationLabel: computeDurationLabel(intern.joiningDate, terminationDate, intern.durationLabel),
        reminder15dSentAt: new Date(),
        reminder7dSentAt: new Date(),
        reminderEndSentAt: new Date(),
      }, { transaction });
      await InternLifecycleEvent.create({
        internId: intern.id,
        eventType: 'termination',
        previousEndDate,
        newEndDate: terminationDate,
        reason,
        actorUserId: req.wsUser.id,
        createdAt: new Date(),
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERNSHIP_EARLY_TERMINATED',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode, terminationDate, reason },
    });

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Recorded early termination for ${intern.internCode} effective ${terminationDate}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.editRejectedIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const tabSuffix = '&tab=pending';
  try {
    const intern = await Intern.findByPk(req.params.id, { include: [{ model: User, as: 'user' }] });
    if (!intern || !intern.user) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('Intern not found.')}${tabSuffix}`);
    }
    const blockReason = getInternMutationBlockReason(intern);
    if (blockReason) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(blockReason)}${tabSuffix}`);
    }
    if (intern.approvalStatus !== 'rejected') {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('Only rejected intern applications can be edited through this workflow.')}${tabSuffix}`);
    }

    const fullName = String(req.body.fullName || '').trim().slice(0, 120);
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 254);
    const phone = String(req.body.phone || '').trim().slice(0, 32);
    const joiningDate = String(req.body.joiningDate || '').trim();
    const endDate = String(req.body.endDate || '').trim() || null;
    const college = String(req.body.college || '').trim().slice(0, 160) || null;
    const mode = ['Online', 'Offline', 'Hybrid'].includes(req.body.mode) ? req.body.mode : 'Offline';
    const rawDuration = String(req.body.durationLabel || '').trim().slice(0, 60);
    const departmentId = req.body.departmentId ? Number(req.body.departmentId) : null;
    const batchId = req.body.batchId ? Number(req.body.batchId) : null;
    const mentorType = req.body.mentorType === 'external' ? 'external' : 'internal';
    const submitAfterSave = req.body.submitAction === 'resubmit';

    if (!fullName || fullName.length < 2) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('Full name is required (min 2 characters).')}${tabSuffix}`);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('A valid email address is required.')}${tabSuffix}`);
    }
    if (phone.length < 7) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('A valid phone number (min 7 characters) is required.')}${tabSuffix}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('A valid joining date (YYYY-MM-DD) is required.')}${tabSuffix}`);
    }
    if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('End date must be a valid YYYY-MM-DD date.')}${tabSuffix}`);
    }
    if (endDate && endDate < joiningDate) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('End date must be on or after the joining date.')}${tabSuffix}`);
    }

    const emailConflict = await User.findOne({
      where: {
        email,
        id: { [Op.ne]: intern.userId },
      },
      attributes: ['id'],
    });
    if (emailConflict) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(`Email "${email}" is already registered to another user account.`)}${tabSuffix}`);
    }

    let mentorUserId = null;
    let externalMentorName = null;
    let externalMentorDesignation = null;
    let externalMentorDepartment = null;
    let externalMentorEmail = null;
    let externalMentorPhone = null;

    if (mentorType === 'external') {
      externalMentorName = String(req.body.externalMentorName || '').trim().slice(0, 120) || null;
      externalMentorDesignation = String(req.body.externalMentorDesignation || '').trim().slice(0, 120) || null;
      externalMentorDepartment = String(req.body.externalMentorDepartment || '').trim().slice(0, 120) || null;
      externalMentorEmail = String(req.body.externalMentorEmail || '').trim().toLowerCase().slice(0, 254) || null;
      externalMentorPhone = String(req.body.externalMentorPhone || '').trim().slice(0, 32) || null;
      if (!externalMentorName) {
        return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('External mentor full name is required.')}${tabSuffix}`);
      }
      if (externalMentorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(externalMentorEmail)) {
        return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent('External mentor email must be valid.')}${tabSuffix}`);
      }
    } else if (req.body.mentorUserId) {
      const mentor = await validateActiveMentorUser(req.body.mentorUserId);
      mentorUserId = mentor.id;
    }

    const previousSnapshot = {
      fullName: intern.user.fullName,
      email: intern.user.email,
      phone: intern.phone,
      joiningDate: intern.joiningDate,
      endDate: intern.endDate,
      domainId: intern.domainId,
      departmentId: intern.departmentId,
      designationId: intern.designationId,
      positionTitle: intern.positionTitle,
      batchId: intern.batchId,
      mode: intern.mode,
      college: intern.college,
      durationLabel: intern.durationLabel,
      mentorType: intern.mentorType,
      mentorUserId: intern.mentorUserId,
      externalMentorName: intern.externalMentorName,
      approvalStatus: intern.approvalStatus,
    };

    const canonicalDesig = await resolveCanonicalDesignation({
      designationId: req.body.designationId,
      positionTitle: req.body.positionTitle,
      fallbackTitle: intern.positionTitle || 'Intern',
    });
    const durationLabel = rawDuration || computeDurationLabel(joiningDate, endDate, intern.durationLabel);

    let resolvedDomainId = intern.domainId;
    await sequelize.transaction(async (transaction) => {
      resolvedDomainId = await resolveDomainId({
        domainId: req.body.domainId ? Number(req.body.domainId) : null,
        newDomainName: req.body.newDomainName,
        newDomainCategory: req.body.newDomainCategory,
        actorUserId: req.wsUser.id,
        transaction,
      });

      await intern.user.update({
        fullName,
        email,
        status: submitAfterSave ? 'pending' : intern.user.status,
      }, { transaction });

      await intern.update({
        phone,
        joiningDate,
        endDate,
        domainId: resolvedDomainId,
        departmentId,
        designationId: canonicalDesig.designationId,
        positionTitle: canonicalDesig.positionTitle,
        batchId,
        mode,
        college,
        durationLabel,
        mentorType,
        mentorUserId,
        externalMentorName,
        externalMentorDesignation,
        externalMentorDepartment,
        externalMentorEmail,
        externalMentorPhone,
        ...(submitAfterSave ? { approvalStatus: 'pending_approval', resubmittedAt: new Date() } : {}),
      }, { transaction });
    });

    const updatedSnapshot = {
      fullName,
      email,
      phone,
      joiningDate,
      endDate,
      domainId: resolvedDomainId,
      departmentId,
      designationId: canonicalDesig.designationId,
      positionTitle: canonicalDesig.positionTitle,
      batchId,
      mode,
      college,
      durationLabel,
      mentorType,
      mentorUserId,
      externalMentorName,
      approvalStatus: submitAfterSave ? 'pending_approval' : 'rejected',
    };

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_APPLICATION_EDITED',
      targetType: 'intern',
      targetId: intern.id,
      oldValue: previousSnapshot,
      newValue: updatedSnapshot,
      details: { internCode: intern.internCode, submitAfterSave },
    });

    if (submitAfterSave) {
      const resubTs = Date.now();
      await recordAuditEvent({
        req,
        actorUserId: req.wsUser.id,
        action: 'INTERN_RESUBMITTED',
        targetType: 'intern',
        targetId: intern.id,
        details: { internCode: intern.internCode, editedBeforeResubmit: true },
      });
      await notifySuperAdmins(
        `Intern Resubmitted (${intern.internCode})`,
        `${fullName} (${intern.internCode}) was edited and resubmitted by ${req.wsUser.fullName} for Super Admin approval.`,
        '/admin/approvals',
        { emailKey: `intern_resubmit_${intern.id}_${resubTs}`, relatedType: 'intern', relatedId: intern.id, triggeredBy: req.wsUser.id }
      );
      return res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Intern ${intern.internCode} updated and resubmitted for Super Admin approval.`)}${tabSuffix}`);
    }

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Saved changes to rejected application ${intern.internCode}. Click Resubmit when ready for Super Admin approval.`)}${tabSuffix}`);
  } catch (error) {
    if (error.status === 400 || error.status === 409) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(error.message)}${tabSuffix}`);
    }
    next(error);
  }
};

exports.resubmitIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const intern = await Intern.findByPk(req.params.id, { include: [{ model: User, as: 'user' }] });
    if (!intern || !intern.user) return res.redirect(`${basePath}/hr/interns?error=Intern+not+found.`);
    if (intern.approvalStatus !== 'rejected') {
      return res.redirect(`${basePath}/hr/interns?error=Only+rejected+intern+records+can+be+resubmitted.`);
    }

    const resubmittedAt = new Date();
    await sequelize.transaction(async (transaction) => {
      await intern.update({
        approvalStatus: 'pending_approval',
        resubmittedAt,
      }, { transaction });
      await intern.user.update({ status: 'pending' }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_RESUBMITTED',
      targetType: 'intern',
      targetId: intern.id,
      details: { internCode: intern.internCode },
    });
    await notifySuperAdmins(
      `Intern Resubmitted (${intern.internCode})`,
      `${intern.user.fullName} (${intern.internCode}) was resubmitted by ${req.wsUser.fullName} for Super Admin approval.`,
      '/admin/approvals',
      { emailKey: `intern_resubmit_${intern.id}_${resubmittedAt.getTime()}`, relatedType: 'intern', relatedId: intern.id, triggeredBy: req.wsUser.id }
    );

    res.redirect(`${basePath}/hr/interns?notice=${encodeURIComponent(`Intern ${intern.internCode} resubmitted for Super Admin approval.`)}&tab=pending`);
  } catch (error) {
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
    const blockReason = getInternMutationBlockReason(intern);
    if (blockReason) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(blockReason)}`);
    }
    if (intern.approvalStatus !== 'approved' || intern.user.status !== 'active') {
      return res.redirect(`${basePath}/hr/interns?error=Cannot+send+welcome+credentials+until+Super+Admin+approves+and+activates+the+account.`);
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
    const blockReason = getInternMutationBlockReason(intern);
    if (blockReason) {
      return res.redirect(`${basePath}/hr/interns?error=${encodeURIComponent(blockReason)}`);
    }
    if (intern.completionStatus === 'converted') {
      return res.redirect(`${basePath}/hr/interns?error=Intern+is+already+converted.`);
    }
    if (intern.completionStatus === 'dropped') {
      return res.redirect(`${basePath}/hr/interns?error=Terminated+interns+cannot+be+converted+to+Employee.`);
    }
    if (intern.approvalStatus !== 'approved') {
      return res.redirect(`${basePath}/hr/interns?error=Intern+must+be+approved+before+conversion+to+Employee.`);
    }
    const existingEmp = await Employee.findOne({ where: { userId: intern.userId } });
    if (existingEmp) {
      return res.redirect(`${basePath}/hr/interns?error=An+Employee+profile+already+exists+for+this+user.`);
    }

    const designation = String(req.body.designation || 'Software Engineer').trim().slice(0, 100);
    const departmentName = String(req.body.departmentName || 'Engineering').trim().slice(0, 100);
    const joiningDate = String(req.body.joiningDate || '').trim() || new Date().toISOString().slice(0, 10);
    const [empRole, intRole] = await Promise.all([
      Role.findOne({ where: { slug: 'employee' } }),
      Role.findOne({ where: { slug: 'intern' } }),
    ]);

    const employee = await sequelize.transaction(async (transaction) => {
      const employeeCode = await generateEmployeeCode(sequelize, transaction);
      const created = await Employee.create({
        userId: intern.userId,
        employeeCode,
        convertedFromInternId: intern.id,
        departmentId: intern.departmentId || null,
        departmentName,
        designation,
        employmentType: 'Full-Time',
        phone: intern.phone,
        joiningDate,
        employmentStatus: 'active',
        approvalStatus: intern.approvalStatus === 'approved' ? 'approved' : 'pending_approval',
        approvedBy: intern.approvedBy,
        approvedAt: intern.approvedAt,
      }, { transaction });

      if (empRole) {
        await UserRole.findOrCreate({
          where: { userId: intern.userId, roleId: empRole.id },
          defaults: { userId: intern.userId, roleId: empRole.id, assignedBy: req.wsUser.id },
          transaction,
        });
      }
      if (intRole) {
        await UserRole.destroy({
          where: { userId: intern.userId, roleId: intRole.id },
          transaction,
        });
      }

      await intern.update({
        completionStatus: 'converted',
        endDate: intern.endDate || joiningDate,
      }, { transaction });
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

// ==================== EMPLOYEES ====================
exports.listEmployees = async (req, res, next) => {
  try {
    const [employees, roles, departments, designations, managers, shifts] = await Promise.all([
      Employee.findAll({
        include: [
          {
            model: User,
            as: 'user',
            attributes: ['id', 'username', 'email', 'fullName', 'status'],
            include: [{ model: Role, as: 'roles', attributes: ['slug', 'name'], through: { attributes: [] } }],
          },
          { model: Department, as: 'department', attributes: ['id', 'name', 'code'] },
          { model: Designation, as: 'designationRef', attributes: ['id', 'name'], required: false },
          { model: User, as: 'reportingManager', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      Role.findAll({
        where: { slug: { [Op.in]: ['hr', 'project_manager', 'team_lead'] } },
        order: [['hierarchyLevel', 'DESC']],
      }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Designation.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      User.findAll({
        where: { status: 'active' },
        include: [{ model: Role, as: 'roles', where: { slug: { [Op.in]: ['super_admin', 'hr', 'project_manager', 'team_lead', 'employee'] } }, required: true, through: { attributes: [] } }],
        attributes: ['id', 'fullName'],
        order: [['fullName', 'ASC']],
      }),
      Shift.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
    ]);

    res.render('hr/employees', {
      title: 'Employee Management',
      employees,
      roles,
      departments,
      designations,
      managers,
      shifts,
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
  const designationId = req.body.designationId ? Number(req.body.designationId) : null;
  const rawDesignation = String(req.body.designation || req.body.positionTitle || '').trim().slice(0, 100);
  const canonicalDesig = await resolveCanonicalDesignation({ designationId, positionTitle: rawDesignation, fallbackTitle: null });
  const designation = canonicalDesig.positionTitle || rawDesignation;
  const joiningDate = String(req.body.joiningDate || '').trim();

  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !designation || !joiningDate) {
    return res.redirect(`${basePath}/hr/employees?error=Full+name,+valid+email,+position/designation,+and+joining+date+are+required.`);
  }

  const rawExtra = req.body.extraRoles;
  const requestedExtras = Array.isArray(rawExtra) ? rawExtra : (rawExtra ? [rawExtra] : []);
  if (requestedExtras.includes('super_admin')) {
    return res.status(403).render('error', {
      title: 'Restricted Role',
      statusCode: 403,
      message: 'HR cannot grant the super_admin role.',
    });
  }

  const allowedExtras = new Set(['hr', 'project_manager', 'team_lead']);
  const validExtras = requestedExtras.map((r) => String(r).trim()).filter((r) => allowedExtras.has(r));

  try {
    const allRoleSlugs = Array.from(new Set(['employee', ...validExtras]));
    const dbRoles = await Role.findAll({ where: { slug: { [Op.in]: allRoleSlugs } } });
    if (!dbRoles.some((r) => r.slug === 'employee')) {
      return res.redirect(`${basePath}/hr/employees?error=Base+employee+role+is+missing.`);
    }

    const departmentId = req.body.departmentId ? Number(req.body.departmentId) : null;
    const reportingManagerId = req.body.reportingManagerId ? Number(req.body.reportingManagerId) : null;
    const shiftId = req.body.shiftId ? Number(req.body.shiftId) : null;
    const dept = departmentId ? await Department.findByPk(departmentId) : null;

    const placeholderPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(placeholderPassword);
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

      // Employee starts pending until Super Admin approves
      const createdUser = await User.create({
        username,
        email,
        fullName,
        phone,
        passwordHash,
        status: 'pending',
        mustChangePassword: true,
        tempPasswordExpiresAt: null,
      }, { transaction });

      for (const r of dbRoles) {
        await UserRole.create({
          userId: createdUser.id,
          roleId: r.id,
          assignedBy: req.wsUser.id,
        }, { transaction });
      }

      const createdEmployee = await Employee.create({
        userId: createdUser.id,
        employeeCode,
        departmentId: dept ? dept.id : null,
        departmentName: dept ? dept.name : null,
        designationId: canonicalDesig.designationId,
        positionTitle: canonicalDesig.positionTitle || designation,
        designation,
        reportingManagerId,
        employmentType: ['Full-Time', 'Part-Time', 'Contract', 'Probation'].includes(req.body.employmentType)
          ? req.body.employmentType
          : 'Full-Time',
        phone,
        joiningDate,
        employmentStatus: 'active',
        approvalStatus: 'pending_approval',
      }, { transaction });

      if (shiftId) {
        const shift = await Shift.findOne({ where: { id: shiftId, isActive: true }, transaction });
        if (shift) {
          await UserShiftAssignment.create({
            userId: createdUser.id,
            shiftId: shift.id,
            previousShiftId: null,
            effectiveDate: joiningDate,
            endDate: null,
            changedBy: req.wsUser.id,
            reason: 'Initial onboarding shift assignment',
            createdAt: new Date(),
          }, { transaction });
        }
      }

      return { user: createdUser, employee: createdEmployee };
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_SUBMITTED_FOR_APPROVAL',
      targetType: 'employee',
      targetId: employee.id,
      details: { employeeCode: employee.employeeCode, roles: allRoleSlugs, approvalStatus: 'pending_approval' },
    });

    await notifySuperAdmins(
      `Pending Employee Approval (${employee.employeeCode})`,
      `${user.fullName} (${designation}) has been submitted by HR for Super Admin approval.`
    );

    res.redirect(`${basePath}/hr/employees?notice=${encodeURIComponent(`Employee ${employee.employeeCode} created and submitted for Super Admin approval.`)}`);
  } catch (error) {
    if (error.status === 409) {
      return res.redirect(`${basePath}/hr/employees?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.updateEmployeeMaster = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const employee = await Employee.findByPk(req.params.id);
    if (!employee) return res.redirect(`${basePath}/hr/employees?error=Employee+not+found.`);

    const departmentId = req.body.departmentId ? Number(req.body.departmentId) : employee.departmentId;
    const dept = departmentId ? await Department.findByPk(departmentId) : null;
    const canonicalDesig = await resolveCanonicalDesignation({
      designationId: req.body.designationId,
      positionTitle: req.body.positionTitle || req.body.designation,
      fallbackTitle: employee.positionTitle || employee.designation,
    });
    const reportingManagerId = req.body.reportingManagerId !== undefined
      ? (req.body.reportingManagerId ? Number(req.body.reportingManagerId) : null)
      : employee.reportingManagerId;
    const employmentStatus = ['active', 'on_leave', 'resigned', 'terminated'].includes(req.body.employmentStatus)
      ? req.body.employmentStatus
      : employee.employmentStatus;

    const prev = {
      departmentId: employee.departmentId,
      designationId: employee.designationId,
      designation: employee.designation,
      employmentStatus: employee.employmentStatus,
    };

    await employee.update({
      departmentId: dept ? dept.id : null,
      departmentName: dept ? dept.name : null,
      designationId: canonicalDesig.designationId,
      positionTitle: canonicalDesig.positionTitle,
      designation: canonicalDesig.positionTitle || employee.designation,
      reportingManagerId,
      employmentStatus,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_MASTER_UPDATED',
      targetType: 'employee',
      targetId: employee.id,
      details: { previous: prev, updated: { departmentId: employee.departmentId, designationId: employee.designationId, designation: employee.designation, employmentStatus } },
    });

    res.redirect(`${basePath}/hr/employees?notice=${encodeURIComponent(`Updated master profile for ${employee.employeeCode}.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.resubmitEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const employee = await Employee.findByPk(req.params.id, { include: [{ model: User, as: 'user' }] });
    if (!employee || !employee.user) return res.redirect(`${basePath}/hr/employees?error=Employee+not+found.`);
    if (employee.approvalStatus !== 'rejected') {
      return res.redirect(`${basePath}/hr/employees?error=Only+rejected+employee+records+can+be+resubmitted.`);
    }

    await sequelize.transaction(async (transaction) => {
      await employee.update({
        approvalStatus: 'pending_approval',
        resubmittedAt: new Date(),
      }, { transaction });
      await employee.user.update({ status: 'pending' }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_RESUBMITTED',
      targetType: 'employee',
      targetId: employee.id,
      details: { employeeCode: employee.employeeCode },
    });
    await notifySuperAdmins(`Employee Resubmitted (${employee.employeeCode})`, `${employee.user.fullName} was resubmitted by HR.`);

    res.redirect(`${basePath}/hr/employees?notice=${encodeURIComponent(`Employee ${employee.employeeCode} resubmitted for Super Admin approval.`)}`);
  } catch (error) {
    next(error);
  }
};
