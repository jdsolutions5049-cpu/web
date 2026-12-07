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
  generateUniqueUsername,
  generateTemporaryPassword,
};
