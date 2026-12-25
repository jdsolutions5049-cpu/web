const crypto = require('crypto');
const { User } = require('../models');

const getNextSequence = async (sequelize, seqKey, transaction) => {
  const now = new Date();
  await sequelize.query(
    `INSERT IGNORE INTO sequences (seq_key, current_value, updated_at)
     VALUES (:seqKey, 0, :now)`,
    { replacements: { seqKey, now }, transaction }
  );

  const [rows] = await sequelize.query(
    'SELECT current_value FROM sequences WHERE seq_key = :seqKey FOR UPDATE',
    { replacements: { seqKey }, transaction }
  );

  const nextValue = Number(rows[0].current_value) + 1;
  await sequelize.query(
    'UPDATE sequences SET current_value = :nextValue, updated_at = :now WHERE seq_key = :seqKey',
    { replacements: { seqKey, nextValue, now }, transaction }
  );

  return nextValue;
};

const generateInternCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `intern_${year}`, transaction);
  return `JDS-INT-${year}-${String(seq).padStart(4, '0')}`;
};

const generateEmployeeCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `employee_${year}`, transaction);
  return `JDS-EMP-${year}-${String(seq).padStart(4, '0')}`;
};

const generateBatchCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `batch_${year}`, transaction);
  return `JDS-B-${year}-${String(seq).padStart(3, '0')}`;
};

const generateClientCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `client_${year}`, transaction);
  return `JDS-CL-${year}-${String(seq).padStart(3, '0')}`;
};

const generateTeamCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `team_${year}`, transaction);
  return `JDS-TM-${year}-${String(seq).padStart(3, '0')}`;
};

const generateProjectCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `project_${year}`, transaction);
  return `JDS-PRJ-${year}-${String(seq).padStart(3, '0')}`;
};

const generateSprintCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `sprint_${year}`, transaction);
  return `JDS-SPR-${year}-${String(seq).padStart(3, '0')}`;
};

const generateTaskCode = async (sequelize, transaction, year = new Date().getFullYear()) => {
  const seq = await getNextSequence(sequelize, `task_${year}`, transaction);
  return `JDS-TSK-${year}-${String(seq).padStart(4, '0')}`;
};

const DOMAIN_CODE_MAP = {
  'web development': 'WD',
  'full stack development': 'FS',
  'data analysis': 'DA',
  'data analytics': 'DA',
  'data science': 'DS',
  'mobile app development': 'MD',
  'app development': 'MD',
  'android development': 'AD',
  'ui/ux design': 'UX',
  'ui ux design': 'UX',
  'cloud computing': 'CC',
  'cloud security': 'CS',
  'cybersecurity': 'CS',
  'artificial intelligence': 'AI',
  'machine learning': 'ML',
  'software & technology': 'ST',
  'software development': 'SD',
  'digital marketing': 'DM',
  'human resources': 'HR',
  'mechanical': 'ME',
  'mechanical engineering': 'ME',
};

const resolveDomainCode = (domainName) => {
  const clean = String(domainName || 'Software & Technology').trim();
  const mapped = DOMAIN_CODE_MAP[clean.toLowerCase()];
  if (mapped) return mapped;
  const words = clean.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase().padEnd(2, 'X');
  }
  return 'ST';
};

const getAcademicYearLabel = (dateInput = new Date()) => {
  const d = dateInput instanceof Date ? dateInput : new Date(`${String(dateInput).slice(0, 10)}T00:00:00Z`);
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = valid.getUTCFullYear();
  const month = valid.getUTCMonth() + 1;
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
};

const generateCertificateNumber = async (sequelize, transaction, opts = {}) => {
  const domainName = typeof opts === 'object' && opts !== null ? opts.domainName : 'Software & Technology';
  const issueDate = typeof opts === 'object' && opts !== null && opts.issueDate ? opts.issueDate : new Date();
  const domainCode = resolveDomainCode(domainName);
  const academicYear = getAcademicYearLabel(issueDate);
  const seq = await getNextSequence(sequelize, `cert_ay_${academicYear}`, transaction);
  return `JD/INT/${domainCode}/${academicYear}/${String(seq).padStart(4, '0')}`;
};

const generateUniqueUsername = async (fullName, transaction) => {
  const base = String(fullName || 'member')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 40) || 'member';

  let candidate = base;
  let counter = 1;
  while (await User.findOne({ where: { username: candidate }, attributes: ['id'], transaction })) {
    counter += 1;
    candidate = `${base.slice(0, 36)}.${counter}`;
  }
  return candidate;
};

const generateTemporaryPassword = () => {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const pick = (charset) => charset[crypto.randomInt(0, charset.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  for (let i = 0; i < 10; i += 1) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
};

module.exports = {
  getNextSequence,
  generateInternCode,
  generateEmployeeCode,
  generateBatchCode,
  generateClientCode,
  generateTeamCode,
  generateProjectCode,
  generateSprintCode,
  generateTaskCode,
  generateCertificateNumber,
  resolveDomainCode,
  getAcademicYearLabel,
  generateUniqueUsername,
  generateTemporaryPassword,
};
