const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectConversationParticipant = sequelize.define('ProjectConversationParticipant', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  conversationId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'conversation_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  lastReadAt: { type: DataTypes.DATE, allowNull: true, field: 'last_read_at' },
  joinedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'joined_at' },
  removedAt: { type: DataTypes.DATE, allowNull: true, field: 'removed_at' },
}, { tableName: 'project_conversation_participants', underscored: true, timestamps: false });

module.exports = ProjectConversationParticipant;
