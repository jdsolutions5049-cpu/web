const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Team = sequelize.define('Team', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  teamCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'team_code' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  departmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'department_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  description: { type: DataTypes.STRING(500), allowNull: true },
  projectManagerId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_manager_id' },
  teamLeadId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_lead_id' },
  appointedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'appointed_by' },
  appointedAt: { type: DataTypes.DATE, allowNull: true, field: 'appointed_at' },
  mentorId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'mentor_id' },
  capacity: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 10 },
  status: { type: DataTypes.ENUM('active', 'archived'), allowNull: false, defaultValue: 'active' },
}, {
  tableName: 'teams',
  underscored: true,
  timestamps: true,
});

module.exports = Team;
