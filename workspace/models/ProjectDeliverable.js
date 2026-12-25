const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectDeliverable = sequelize.define('ProjectDeliverable', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'task_id' },
  submittedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'submitted_by' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  deliverableType: {
    type: DataTypes.ENUM('PDF', 'PPT', 'ZIP', 'Source Archive', 'Screenshot', 'Project Report', 'GitHub Link', 'Figma Link', 'Demo Video', 'Deployment Link'),
    allowNull: false,
    field: 'deliverable_type',
  },
  externalUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'external_url' },
  fileName: { type: DataTypes.STRING(255), allowNull: true, field: 'file_name' },
  storageKey: { type: DataTypes.STRING(120), allowNull: true, field: 'storage_key' },
  mimeType: { type: DataTypes.STRING(120), allowNull: true, field: 'mime_type' },
  fileSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'file_size' },
  status: {
    type: DataTypes.ENUM('Submitted', 'Under Review', 'Approved', 'Revision Required'),
    allowNull: false,
    defaultValue: 'Submitted',
  },
  reviewedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  reviewNote: { type: DataTypes.STRING(500), allowNull: true, field: 'review_note' },
}, {
  tableName: 'project_deliverables',
  underscored: true,
  timestamps: true,
});

module.exports = ProjectDeliverable;
