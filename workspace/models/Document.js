const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Document = sequelize.define('Document', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  category: {
    type: DataTypes.ENUM(
      'Resume',
      'Offer Letter',
      'Joining Documents',
      'Internship Agreement',
      'Project Report',
      'PPT',
      'Research Paper',
      'Task Attachments',
      'Evaluation Report',
      'Completion Documents',
      'Exit Documents'
    ),
    allowNull: false,
    defaultValue: 'Joining Documents',
  },
  ownerUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'owner_user_id' },
  uploadedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'uploaded_by' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  fileName: { type: DataTypes.STRING(255), allowNull: false, field: 'file_name' },
  storageKey: { type: DataTypes.STRING(120), allowNull: false, unique: true, field: 'storage_key' },
  mimeType: { type: DataTypes.STRING(120), allowNull: false, field: 'mime_type' },
  fileSize: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'file_size' },
  versionNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'version_number' },
  verificationStatus: {
    type: DataTypes.ENUM('Pending', 'Verified', 'Rejected'),
    allowNull: false,
    defaultValue: 'Pending',
    field: 'verification_status',
  },
  verifiedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'verified_by' },
  verifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'verified_at' },
}, {
  tableName: 'documents',
  underscored: true,
  timestamps: true,
});

module.exports = Document;
