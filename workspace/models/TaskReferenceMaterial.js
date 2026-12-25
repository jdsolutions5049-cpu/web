const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TaskReferenceMaterial = sequelize.define('TaskReferenceMaterial', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'task_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  materialType: {
    type: DataTypes.ENUM('file', 'github_link', 'api_doc', 'figma_link', 'reference_url'),
    allowNull: false,
    field: 'material_type',
  },
  externalUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'external_url' },
  fileName: { type: DataTypes.STRING(255), allowNull: true, field: 'file_name' },
  storageKey: { type: DataTypes.STRING(120), allowNull: true, field: 'storage_key' },
  mimeType: { type: DataTypes.STRING(120), allowNull: true, field: 'mime_type' },
  fileSize: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'file_size' },
  uploadedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'uploaded_by' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'task_reference_materials',
  underscored: true,
  timestamps: false,
});

module.exports = TaskReferenceMaterial;
