const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectDocumentAccessLog = sequelize.define('ProjectDocumentAccessLog', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  documentId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'document_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  action: { type: DataTypes.ENUM('upload', 'version', 'share', 'download', 'revoke'), allowNull: false },
  details: { type: DataTypes.STRING(500), allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, { tableName: 'project_document_access_logs', underscored: true, timestamps: false });

module.exports = ProjectDocumentAccessLog;
