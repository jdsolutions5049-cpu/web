const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const DailyScrumUpdate = sequelize.define('DailyScrumUpdate', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_id' },
  sprintId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'sprint_id' },
  scrumDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'scrum_date' },
  yesterday: { type: DataTypes.TEXT, allowNull: false },
  today: { type: DataTypes.TEXT, allowNull: false },
  blockers: { type: DataTypes.TEXT, allowNull: true },
  linkedTaskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'linked_task_id' },
}, {
  tableName: 'daily_scrum_updates',
  underscored: true,
  timestamps: true,
});

module.exports = DailyScrumUpdate;
