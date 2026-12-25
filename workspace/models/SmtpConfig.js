const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const SmtpConfig = sequelize.define('SmtpConfig', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  providerName: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Custom SMTP', field: 'provider_name' },
  host: { type: DataTypes.STRING(180), allowNull: true },
  port: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 587 },
  encryption: { type: DataTypes.ENUM('TLS', 'SSL', 'None'), allowNull: false, defaultValue: 'TLS' },
  senderEmail: { type: DataTypes.STRING(254), allowNull: true, field: 'sender_email' },
  senderName: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'JD WorkSpace', field: 'sender_name' },
  username: { type: DataTypes.STRING(180), allowNull: true },
  isEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_enabled' },
  lastTestStatus: { type: DataTypes.STRING(40), allowNull: true, field: 'last_test_status' },
  lastTestMessage: { type: DataTypes.STRING(255), allowNull: true, field: 'last_test_message' },
  lastTestedAt: { type: DataTypes.DATE, allowNull: true, field: 'last_tested_at' },
  updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'updated_by' },
}, { tableName: 'smtp_configs', underscored: true, timestamps: true });

module.exports = SmtpConfig;
