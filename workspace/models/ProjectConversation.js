const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectConversation = sequelize.define('ProjectConversation', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_id' },
  conversationType: { type: DataTypes.ENUM('project_chat', 'team_chat', 'direct_message'), allowNull: false, field: 'conversation_type' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, { tableName: 'project_conversations', underscored: true, timestamps: true });

module.exports = ProjectConversation;
