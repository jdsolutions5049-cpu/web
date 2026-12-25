const crypto = require('crypto');
const { sequelize } = require('../config/database');
const { Candidate, User } = require('../models');
const { recordAuditEvent } = require('../services/auditService');
const {
  generateCandidateTemplateXlsx,
  generateCandidateTemplateCsv,
  parseUploadedSheet,
  validateCandidateRows,
  generateErrorCsv,
} = require('../services/candidateImportService');

// Short-lived in-memory preview/error store (zero wasted temp files on disk)
const PREVIEW_TTL_MS = 30 * 60 * 1000;
const importSessions = new Map();

const pruneExpired = () => {
  const now = Date.now();
  for (const [key, entry] of importSessions.entries()) {
    if (now - entry.createdAt > PREVIEW_TTL_MS) importSessions.delete(key);
  }
};

exports.importPage = async (req, res, next) => {
  try {
    res.render('hr/candidate-import', {
      title: 'Bulk Candidate Import',
      preview: null,
      token: null,
      errorToken: null,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.downloadTemplate = (req, res) => {
  const format = String(req.query.format || 'xlsx').toLowerCase();
  if (format === 'csv') {
    const buf = generateCandidateTemplateCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="jd-workspace-candidate-template.csv"');
    return res.send(buf);
  }
  const buf = generateCandidateTemplateXlsx();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="jd-workspace-candidate-template.xlsx"');
  return res.send(buf);
};

exports.previewUpload = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    pruneExpired();
    const sheet = req.uploadedSheet;
    if (!sheet || !sheet.buffer || !sheet.buffer.length) {
      return res.redirect(`${basePath}/hr/candidates/import?error=${encodeURIComponent('Please upload a .xlsx or .csv file.')}`);
    }

    let rawRows;
    try {
      rawRows = parseUploadedSheet(sheet);
    } catch (err) {
      return res.redirect(`${basePath}/hr/candidates/import?error=${encodeURIComponent(err.message || 'Could not parse uploaded file.')}`);
    }

    const [existingCandidates, existingUsers] = await Promise.all([
      Candidate.findAll({ attributes: ['email', 'phone'] }),
      User.findAll({ attributes: ['email'] }),
    ]);

    const result = validateCandidateRows(rawRows, existingCandidates, existingUsers);
    if (result.error) {
      return res.redirect(`${basePath}/hr/candidates/import?error=${encodeURIComponent(result.error)}`);
    }

    const token = crypto.randomUUID();
    importSessions.set(token, {
      userId: req.wsUser.id,
      fileName: sheet.fileName,
      validRows: result.validRows,
      rejectedRows: result.rejectedRows,
      createdAt: Date.now(),
    });

    res.render('hr/candidate-import', {
      title: 'Bulk Candidate Import — Preview',
      preview: {
        fileName: sheet.fileName,
        totalRows: result.validRows.length + result.rejectedRows.length,
        validRows: result.validRows,
        rejectedRows: result.rejectedRows,
      },
      token,
      errorToken: result.rejectedRows.length ? token : null,
      notice: null,
      error: null,
    });
  } catch (error) {
    next(error);
  }
};

exports.confirmImport = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    pruneExpired();
    const token = String(req.body.token || '').trim();
    const session = importSessions.get(token);
    if (!session || Number(session.userId) !== Number(req.wsUser.id)) {
      return res.redirect(`${basePath}/hr/candidates/import?error=${encodeURIComponent('Import preview expired or invalid. Please upload the file again.')}`);
    }

    if (!session.validRows.length) {
      return res.redirect(`${basePath}/hr/candidates/import?error=${encodeURIComponent('No valid rows available to import.')}`);
    }

    const imported = await sequelize.transaction(async (transaction) => {
      const created = [];
      for (const row of session.validRows) {
        const rec = await Candidate.create({
          fullName: row.fullName,
          email: row.email,
          phone: row.phone,
          appliedRole: row.appliedRole,
          college: row.college,
          degree: row.degree,
          branch: row.branch,
          academicYear: row.academicYear,
          city: row.city,
          positionTitle: row.positionTitle,
          skills: row.skills,
          education: row.education,
          experienceSummary: row.experienceSummary,
          applicationSource: row.applicationSource || 'Bulk Import',
          hrRemarks: row.hrRemarks,
          status: 'Applied',
          createdBy: req.wsUser.id,
        }, { transaction });
        created.push(rec);
      }
      return created;
    });

    await recordAuditEvent({
      req,
      action: 'CANDIDATES_BULK_IMPORTED',
      module: 'hr_recruitment',
      targetType: 'candidate',
      targetId: imported[0]?.id || 0,
      newValue: {
        fileName: session.fileName,
        importedCount: imported.length,
        rejectedCount: session.rejectedRows.length,
      },
    }).catch(() => {});

    // Keep only rejected rows for error CSV download, clear valid rows to prevent double import
    session.validRows = [];
    const errorToken = session.rejectedRows.length ? token : null;
    if (!errorToken) importSessions.delete(token);

    res.render('hr/candidate-import', {
      title: 'Bulk Candidate Import — Completed',
      preview: null,
      token: null,
      errorToken,
      notice: `Successfully imported ${imported.length} candidate(s) with status "Applied" (no credentials sent; approval workflow preserved).${session.rejectedRows.length ? ` ${session.rejectedRows.length} invalid/duplicate row(s) were skipped.` : ''}`,
      error: null,
    });
  } catch (error) {
    next(error);
  }
};

exports.downloadErrors = (req, res) => {
  pruneExpired();
  const token = String(req.params.token || '').trim();
  const session = importSessions.get(token);
  if (!session || Number(session.userId) !== Number(req.wsUser.id) || !session.rejectedRows.length) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Rejected rows report not found or expired.' });
  }
  const csv = generateErrorCsv(session.rejectedRows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="candidate-import-errors.csv"');
  return res.send(csv);
};
