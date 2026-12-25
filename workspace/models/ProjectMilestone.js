const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectMilestone = sequelize.define('ProjectMilestone', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  title: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.STRING(500), allowNull: true },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  status: { type: DataTypes.ENUM('Pending', 'In Progress', 'Completed', 'Delayed'), allowNull: false, defaultValue: 'Pending' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
}, {
  tableName: 'project_milestones',
  underscored: true,
  timestamps: true,
});

module.exports = ProjectMilestone;
