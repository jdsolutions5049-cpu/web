const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const EmailQueue = sequelize.define('EmailQueue', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  idempotencyKey: { type: DataTypes.STRING(140), allowNull: true, unique: true, field: 'idempotency_key' },
  recipientEmail: { type: DataTypes.STRING(254), allowNull: false, field: 'recipient_email' },
  recipientUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'recipient_user_id' },
  templateKey: { type: DataTypes.STRING(80), allowNull: false, field: 'template_key' },
  category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'system' },
  subject: { type: DataTypes.STRING(200), allowNull: false },
  htmlBody: { type: DataTypes.TEXT, allowNull: false, field: 'html_body' },
  textBody: { type: DataTypes.TEXT, allowNull: false, field: 'text_body' },
  encryptedPayload: { type: DataTypes.TEXT, allowNull: true, field: 'encrypted_payload' },
  payloadPurgedAt: { type: DataTypes.DATE, allowNull: true, field: 'payload_purged_at' },
  relatedType: { type: DataTypes.STRING(60), allowNull: true, field: 'related_type' },
  relatedId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'related_id' },
  triggeredBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'triggered_by' },
  status: {
    type: DataTypes.ENUM('Queued', 'Processing', 'Accepted', 'Retry Pending', 'Failed', 'Permanently Failed'),
    allowNull: false,
    defaultValue: 'Queued',
  },
  attemptCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'attempt_count' },
  maxAttempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 3, field: 'max_attempts' },
  nextRetryAt: { type: DataTypes.DATE, allowNull: true, field: 'next_retry_at' },
  lastAttemptAt: { type: DataTypes.DATE, allowNull: true, field: 'last_attempt_at' },
  smtpResponse: { type: DataTypes.STRING(255), allowNull: true, field: 'smtp_response' },
}, { tableName: 'email_queue', underscored: true, timestamps: true });

module.exports = EmailQueue;
