const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectDocumentGrant = sequelize.define('ProjectDocumentGrant', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  documentId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'document_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  grantedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'granted_by' },
  grantSource: { type: DataTypes.ENUM('audience', 'explicit', 'owner'), allowNull: false, defaultValue: 'explicit', field: 'grant_source' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, { tableName: 'project_document_grants', underscored: true, timestamps: false });

module.exports = ProjectDocumentGrant;
