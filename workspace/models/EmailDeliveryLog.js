const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const EmailDeliveryLog = sequelize.define('EmailDeliveryLog', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  recipientEmail: { type: DataTypes.STRING(254), allowNull: false, field: 'recipient_email' },
  recipientUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'recipient_user_id' },
  templateKey: { type: DataTypes.STRING(60), allowNull: false, field: 'template_key' },
  subject: { type: DataTypes.STRING(200), allowNull: false },
  status: { type: DataTypes.ENUM('sent', 'accepted', 'queued', 'retry_pending', 'failed', 'permanently_failed', 'skipped'), allowNull: false },
  errorMessage: { type: DataTypes.STRING(255), allowNull: true, field: 'error_message' },
  sentAt: { type: DataTypes.DATE, allowNull: true, field: 'sent_at' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'email_delivery_logs',
  underscored: true,
  timestamps: false,
});

module.exports = EmailDeliveryLog;
