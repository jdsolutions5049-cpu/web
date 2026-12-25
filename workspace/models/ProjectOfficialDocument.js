const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectOfficialDocument = sequelize.define('ProjectOfficialDocument', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  documentCategory: {
    type: DataTypes.ENUM(
      'Project Brief',
      'SRS',
      'BRD',
      'Technical Architecture',
      'API Documentation',
      'Database Schema',
      'UI/UX Designs',
      'Reference Materials',
      'Other Project Documents'
    ),
    allowNull: false,
    defaultValue: 'Other Project Documents',
    field: 'document_category',
  },
  fileType: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'OTHER', field: 'file_type' },
  description: { type: DataTypes.STRING(500), allowNull: true },
  fileName: { type: DataTypes.STRING(255), allowNull: false, field: 'file_name' },
  storageKey: { type: DataTypes.STRING(120), allowNull: false, field: 'storage_key' },
  mimeType: { type: DataTypes.STRING(120), allowNull: false, field: 'mime_type' },
  fileSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'file_size' },
  versionNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'version_number' },
  visibility: { type: DataTypes.ENUM('AdminAndPM', 'ProjectTeam'), allowNull: false, defaultValue: 'ProjectTeam' },
  audienceType: {
    type: DataTypes.ENUM('ProjectTeam', 'SelectedTeam', 'EntireProject', 'OwnerShare', 'SelectedMembers', 'PrivateDraft'),
    allowNull: false,
    defaultValue: 'ProjectTeam',
    field: 'audience_type',
  },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_id' },
  parentDocumentId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'parent_document_id' },
  uploadedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'uploaded_by' },
}, { tableName: 'project_official_documents', underscored: true, timestamps: true });

module.exports = ProjectOfficialDocument;
