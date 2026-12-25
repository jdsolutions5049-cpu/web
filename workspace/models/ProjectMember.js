const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectMember = sequelize.define('ProjectMember', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  roleInProject: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Contributor', field: 'role_in_project' },
}, {
  tableName: 'project_members',
  underscored: true,
  timestamps: true,
});

module.exports = ProjectMember;
