const crypto = require('crypto');
const { sequelize } = require('../config/database');
const {
  User,
  Intern,
  Domain,
  Designation,
  Evaluation,
  Recognition,
  Certificate,
  PpoRecord,
  Notification,
} = require('../models');
const { generateCertificateNumber, resolveDomainCode, getAcademicYearLabel } = require('../services/idGenerator');
const { formatCertificateDate, buildCertificateDescription, generateCertificatePdfBuffer, getSafePdfFilename } = require('../services/certificatePdfService');
const { recordAuditEvent } = require('../services/auditService');

const BADGE_TYPES = [
  'Monthly Top Performer',
  'Best Team',
  'Project Recognition',
  'Consistency Recognition',
  'Innovation Recognition',
  'Appreciation',
];

const PPO_DECISIONS = ['Recommended', 'Under Review', 'Offered', 'Accepted', 'Declined', 'Not Offered'];
const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

// ==================== RECOGNITION ====================
exports.recognitionPage = async (req, res, next) => {
  try {
    const canAward = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const [recognitions, users] = await Promise.all([
      Recognition.findAll({
        include: [
          { model: User, as: 'recipient', attributes: ['id', 'fullName', 'username'] },
          { model: User, as: 'awarder', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
      canAward
        ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] })
        : [],
    ]);

    res.render('career/recognition', {
      title: 'Performance Recognition',
      recognitions,
      users,
      badgeTypes: BADGE_TYPES,
      canAward,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.awardRecognition = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const recipientUserId = Number(req.body.recipientUserId);
  const badgeType = BADGE_TYPES.includes(req.body.badgeType) ? req.body.badgeType : 'Appreciation';
  const periodLabel = String(req.body.periodLabel || '').trim().slice(0, 60);
  const message = String(req.body.message || '').trim().slice(0, 1500);

  if (!recipientUserId || !periodLabel || !message) {
    return res.redirect(`${basePath}/career/recognition?error=Recipient,+period,+and+appreciation+message+are+required.`);
  }

  try {
    const rec = await Recognition.create({
      recipientUserId,
      awardedBy: req.wsUser.id,
      badgeType,
      periodLabel,
      message,
      createdAt: new Date(),
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'RECOGNITION_AWARDED',
      targetType: 'recognition',
      targetId: rec.id,
      details: { recipientUserId, badgeType },
    });

    res.redirect(`${basePath}/career/recognition?notice=Recognition+awarded.`);
  } catch (error) {
    next(error);
  }
};

// ==================== CERTIFICATES & PUBLIC VERIFICATION ====================
exports.certificatesPage = async (req, res, next) => {
  try {
    const canIssue = hasAnyRole(req, 'super_admin', 'hr');
    const where = canIssue ? {} : { userId: req.wsUser.id };

    const [certificates, interns] = await Promise.all([
      Certificate.findAll({
        where,
        include: [{ model: Intern, as: 'intern', attributes: ['id', 'internCode'] }],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      canIssue
        ? Intern.findAll({
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName'] },
            { model: Domain, as: 'domain', attributes: ['id', 'name'] },
            { model: Designation, as: 'designationRef', attributes: ['id', 'name'], required: false },
          ],
          order: [['createdAt', 'DESC']],
        })
        : [],
    ]);

    res.render('career/certificates', {
      title: 'Internship Certificates',
      certificates,
      interns,
      canIssue,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.previewCertificate = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const internId = Number(req.query.internId);
  if (!internId) return res.redirect(`${basePath}/career/certificates?error=Select+an+intern+to+preview.`);

  try {
    const intern = await Intern.findByPk(internId, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'fullName'] },
        { model: Domain, as: 'domain', attributes: ['id', 'name'] },
        { model: Designation, as: 'designationRef', attributes: ['id', 'name'], required: false },
      ],
    });
    if (!intern || !intern.user) {
      return res.redirect(`${basePath}/career/certificates?error=Intern+not+found.`);
    }

    const today = new Date().toISOString().slice(0, 10);
    const domainName = intern.domain ? intern.domain.name : 'Software & Technology';
    const positionTitle = intern.positionTitle || (intern.designationRef ? intern.designationRef.name : null) || 'Intern';
    const domainCode = resolveDomainCode(domainName);
    const academicYear = getAcademicYearLabel(today);
    const previewCert = {
      id: null,
      internId: intern.id,
      certificateNumber: `JD/INT/${domainCode}/${academicYear}/PREVIEW`,
      verificationCode: 'PREVIEW-ONLY',
      internName: intern.user.fullName,
      domainName,
      positionTitle,
      startDate: intern.joiningDate,
      endDate: intern.endDate || today,
      issueDate: today,
      signatoryName: String(req.query.signatoryName || 'Jay Deshmukh').trim().slice(0, 120),
      signatoryTitle: String(req.query.signatoryTitle || 'Director').trim().slice(0, 120),
      status: 'Preview',
    };

    res.render('career/certificate-print', {
      title: `Certificate Preview — ${intern.user.fullName}`,
      cert: previewCert,
      isPreview: true,
      canIssue: true,
      formatCertificateDate,
      buildCertificateDescription,
    });
  } catch (error) {
    next(error);
  }
};

exports.issueCertificate = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const internId = Number(req.body.internId);
  const signatoryName = String(req.body.signatoryName || 'Jay Deshmukh').trim().slice(0, 120);
  const signatoryTitle = String(req.body.signatoryTitle || 'Director').trim().slice(0, 120);

  if (!internId) return res.redirect(`${basePath}/career/certificates?error=Select+an+intern.`);

  try {
    const intern = await Intern.findByPk(internId, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'fullName'] },
        { model: Domain, as: 'domain', attributes: ['id', 'name'] },
        { model: Designation, as: 'designationRef', attributes: ['id', 'name'], required: false },
      ],
    });
    if (!intern || !intern.user) {
      return res.redirect(`${basePath}/career/certificates?error=Intern+not+found.`);
    }

    const existing = await Certificate.findOne({ where: { internId: intern.id, status: 'Issued' } });
    if (existing) {
      return res.redirect(`${basePath}/career/certificates?error=An+active+certificate+already+exists+for+${encodeURIComponent(intern.internCode)}.`);
    }

    const today = new Date().toISOString().slice(0, 10);
    const domainName = intern.domain ? intern.domain.name : 'Software & Technology';
    const positionTitle = intern.positionTitle || (intern.designationRef ? intern.designationRef.name : null) || 'Intern';
    const verificationCode = `JDSV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const cert = await sequelize.transaction(async (transaction) => {
      const certificateNumber = await generateCertificateNumber(sequelize, transaction, {
        domainName,
        issueDate: today,
      });
      const created = await Certificate.create({
        certificateNumber,
        verificationCode,
        internId: intern.id,
        userId: intern.userId,
        internName: intern.user.fullName,
        domainName,
        positionTitle,
        startDate: intern.joiningDate,
        endDate: intern.endDate || today,
        issueDate: today,
        signatoryName,
        signatoryTitle,
        status: 'Issued',
        issuedBy: req.wsUser.id,
      }, { transaction });

      if (intern.completionStatus !== 'converted') {
        await intern.update({ completionStatus: 'completed' }, { transaction });
      }
      return created;
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CERTIFICATE_ISSUED',
      targetType: 'certificate',
      targetId: cert.id,
      details: { certificateNumber: cert.certificateNumber, internId: intern.id, domainName, positionTitle },
    });

    await Notification.create({
      userId: intern.userId,
      title: `Internship Certificate Issued (${cert.certificateNumber})`,
      message: 'Your Internship Completion Certificate has been issued by HR and is now available.',
      linkPath: `/career/certificates/${cert.id}/view`,
      isRead: false,
      createdAt: new Date(),
    }).catch(() => {});

    res.redirect(`${basePath}/career/certificates?notice=${encodeURIComponent(`Certificate ${cert.certificateNumber} issued.`)}`);
  } catch (error) {
    next(error);
  }
};

exports.viewCertificate = async (req, res, next) => {
  try {
    const cert = await Certificate.findByPk(req.params.id);
    if (!cert) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Certificate not found.' });

    const canAccess = hasAnyRole(req, 'super_admin', 'hr') || Number(cert.userId) === Number(req.wsUser.id);
    if (!canAccess) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Unauthorized certificate access.' });
    }

    res.render('career/certificate-print', {
      title: `Certificate ${cert.certificateNumber}`,
      cert,
      isPreview: false,
      canIssue: hasAnyRole(req, 'super_admin', 'hr'),
      formatCertificateDate,
      buildCertificateDescription,
    });
  } catch (error) {
    next(error);
  }
};

exports.downloadCertificatePdf = async (req, res, next) => {
  try {
    const cert = await Certificate.findByPk(req.params.id);
    if (!cert) return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Certificate not found.' });

    const canAccess = hasAnyRole(req, 'super_admin', 'hr') || Number(cert.userId) === Number(req.wsUser.id);
    if (!canAccess) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Unauthorized certificate access.' });
    }

    const pdfBuffer = generateCertificatePdfBuffer(cert);
    const filename = getSafePdfFilename(cert.certificateNumber);

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'CERTIFICATE_DOWNLOADED',
      targetType: 'certificate',
      targetId: cert.id,
      details: { certificateNumber: cert.certificateNumber, filename },
    }).catch(() => {});

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

exports.publicVerifyCertificate = async (req, res, next) => {
  try {
    const code = String(req.params.code || req.query.code || '').trim().toUpperCase();
    let cert = null;
    if (code) {
      cert = await Certificate.findOne({
        where: { verificationCode: code },
        attributes: ['certificateNumber', 'verificationCode', 'internName', 'domainName', 'startDate', 'endDate', 'issueDate', 'status'],
      });
    }

    res.render('career/verify', {
      title: 'Verify Internship Certificate',
      code,
      cert,
    });
  } catch (error) {
    next(error);
  }
};

// ==================== PPO & CAREER MANAGEMENT ====================
exports.ppoPage = async (req, res, next) => {
  try {
    if (hasAnyRole(req, 'hr') && !hasAnyRole(req, 'super_admin', 'project_manager')) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'PPO is not available in HR Workspace.',
      });
    }
    const canRecommend = hasAnyRole(req, 'super_admin', 'project_manager');
    const canDecide = hasAnyRole(req, 'super_admin');
    const where = canRecommend ? {} : { userId: req.wsUser.id };

    const [records, interns] = await Promise.all([
      PpoRecord.findAll({
        where,
        include: [
          { model: Intern, as: 'intern', attributes: ['id', 'internCode'] },
          { model: User, as: 'user', attributes: ['id', 'fullName'] },
          { model: User, as: 'recommender', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      canRecommend
        ? Intern.findAll({
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }],
          order: [['createdAt', 'DESC']],
        })
        : [],
    ]);

    res.render('career/ppo', {
      title: 'PPO & Career Management',
      records,
      interns,
      decisions: PPO_DECISIONS,
      canRecommend,
      canDecide,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.recommendPpo = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const internId = Number(req.body.internId);
  if (!internId) return res.redirect(`${basePath}/career/ppo?error=Select+an+intern.`);

  try {
    const intern = await Intern.findByPk(internId);
    if (!intern) return res.redirect(`${basePath}/career/ppo?error=Intern+not+found.`);

    const record = await PpoRecord.create({
      internId: intern.id,
      userId: intern.userId,
      recommendedBy: req.wsUser.id,
      eligibilityNotes: String(req.body.eligibilityNotes || '').trim().slice(0, 2000) || null,
      decision: 'Recommended',
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PPO_RECOMMENDED',
      targetType: 'ppo_record',
      targetId: record.id,
      details: { internId: intern.id },
    });

    res.redirect(`${basePath}/career/ppo?notice=PPO+recommendation+recorded.`);
  } catch (error) {
    next(error);
  }
};

exports.decidePpo = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const decision = PPO_DECISIONS.includes(req.body.decision) ? req.body.decision : null;
  if (!decision) return res.redirect(`${basePath}/career/ppo?error=Invalid+PPO+decision.`);

  try {
    const record = await PpoRecord.findByPk(req.params.id);
    if (!record) return res.redirect(`${basePath}/career/ppo?error=PPO+record+not+found.`);

    await record.update({
      technicalInterviewStatus: ['Pending', 'Cleared', 'Not Cleared'].includes(req.body.technicalInterviewStatus)
        ? req.body.technicalInterviewStatus
        : record.technicalInterviewStatus,
      hrInterviewStatus: ['Pending', 'Cleared', 'Not Cleared'].includes(req.body.hrInterviewStatus)
        ? req.body.hrInterviewStatus
        : record.hrInterviewStatus,
      decision,
      offeredDesignation: String(req.body.offeredDesignation || '').trim().slice(0, 120) || record.offeredDesignation,
      joiningDate: req.body.joiningDate || record.joiningDate,
      decisionNotes: String(req.body.decisionNotes || '').trim().slice(0, 2000) || record.decisionNotes,
      decidedBy: req.wsUser.id,
      decidedAt: new Date(),
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PPO_DECISION_UPDATED',
      targetType: 'ppo_record',
      targetId: record.id,
      details: { decision },
    });

    res.redirect(`${basePath}/career/ppo?notice=PPO+record+updated.`);
  } catch (error) {
    next(error);
  }
};
