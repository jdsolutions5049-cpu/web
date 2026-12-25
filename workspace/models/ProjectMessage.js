const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectMessage = sequelize.define('ProjectMessage', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  conversationId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'conversation_id' },
  senderUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'sender_user_id' },
  body: { type: DataTypes.TEXT, allowNull: false },
  attachmentDocId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'attachment_doc_id' },
  mentionsJson: { type: DataTypes.JSON, allowNull: true, field: 'mentions_json' },
  deliveryStatus: { type: DataTypes.ENUM('sent', 'failed'), allowNull: false, defaultValue: 'sent', field: 'delivery_status' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
  editedAt: { type: DataTypes.DATE, allowNull: true, field: 'edited_at' },
}, { tableName: 'project_messages', underscored: true, timestamps: false });

module.exports = ProjectMessage;
