const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Notification = sequelize.define('Notification', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  message: { type: DataTypes.STRING(500), allowNull: false },
  linkPath: { type: DataTypes.STRING(255), allowNull: true, field: 'link_path' },
  senderUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'sender_user_id' },
  notificationType: {
    type: DataTypes.ENUM('system', 'direct', 'group', 'announcement', 'meeting'),
    allowNull: false,
    defaultValue: 'system',
    field: 'notification_type',
  },
  priority: {
    type: DataTypes.ENUM('Normal', 'High', 'Important', 'Urgent'),
    allowNull: false,
    defaultValue: 'Normal',
  },
  linksJson: { type: DataTypes.JSON, allowNull: true, field: 'links_json' },
  targetScope: { type: DataTypes.STRING(60), allowNull: true, field: 'target_scope' },
  editedAt: { type: DataTypes.DATE, allowNull: true, field: 'edited_at' },
  editCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'edit_count' },
  editHistoryJson: { type: DataTypes.JSON, allowNull: true, field: 'edit_history_json' },
  deliveryStatus: {
    type: DataTypes.ENUM('InApp', 'EmailSent', 'EmailFailed'),
    allowNull: false,
    defaultValue: 'InApp',
    field: 'delivery_status',
  },
  dedupeKey: { type: DataTypes.STRING(120), allowNull: true, field: 'dedupe_key' },
  isRead: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_read' },
  readAt: { type: DataTypes.DATE, allowNull: true, field: 'read_at' },
  deletedAt: { type: DataTypes.DATE, allowNull: true, field: 'deleted_at' },
  deletedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'deleted_by' },
  deleteReason: { type: DataTypes.STRING(255), allowNull: true, field: 'delete_reason' },
  dismissedAt: { type: DataTypes.DATE, allowNull: true, field: 'dismissed_at' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'notifications',
  underscored: true,
  timestamps: false,
});

module.exports = Notification;
