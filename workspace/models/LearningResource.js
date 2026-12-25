const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const LearningResource = sequelize.define('LearningResource', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  category: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Coding Guidelines' },
  domainId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'domain_id' },
  resourceType: {
    type: DataTypes.ENUM('Course', 'PDF Notes', 'Video Link', 'Documentation', 'Assignment', 'Quiz', 'Guideline'),
    allowNull: false,
    defaultValue: 'Documentation',
    field: 'resource_type',
  },
  url: { type: DataTypes.STRING(500), allowNull: true },
  summary: { type: DataTypes.TEXT, allowNull: true },
  isMandatory: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_mandatory' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'learning_resources',
  underscored: true,
  timestamps: true,
});

module.exports = LearningResource;
