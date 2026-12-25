const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Certificate = sequelize.define('Certificate', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  certificateNumber: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'certificate_number' },
  verificationCode: { type: DataTypes.STRING(64), allowNull: false, unique: true, field: 'verification_code' },
  internId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'intern_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  internName: { type: DataTypes.STRING(120), allowNull: false, field: 'intern_name' },
  domainName: { type: DataTypes.STRING(120), allowNull: false, field: 'domain_name' },
  positionTitle: { type: DataTypes.STRING(120), allowNull: true, field: 'position_title' },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  issueDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'issue_date' },
  signatoryName: { type: DataTypes.STRING(120), allowNull: false, field: 'signatory_name' },
  signatoryTitle: { type: DataTypes.STRING(120), allowNull: false, field: 'signatory_title' },
  status: { type: DataTypes.ENUM('Issued', 'Revoked'), allowNull: false, defaultValue: 'Issued' },
  issuedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'issued_by' },
}, {
  tableName: 'certificates',
  underscored: true,
  timestamps: true,
});

module.exports = Certificate;
