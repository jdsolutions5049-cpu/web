const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const WorkSession = sequelize.define('WorkSession', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  attendanceId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'attendance_id' },
  status: { type: DataTypes.ENUM('Working', 'On Break', 'On Leave', 'Checked Out'), allowNull: false, defaultValue: 'Working' },
  workMode: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'Office', field: 'work_mode' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'task_id' },
  startedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'started_at' },
  endedAt: { type: DataTypes.DATE, allowNull: true, field: 'ended_at' },
  consentAccepted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'consent_accepted' },
  monitoringIndicatorActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'monitoring_indicator_active' },
}, { tableName: 'work_sessions', underscored: true, timestamps: true });

module.exports = WorkSession;
