const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TaskTimeLog = sequelize.define('TaskTimeLog', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'task_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  logDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'log_date' },
  durationMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'duration_minutes' },
  workNote: { type: DataTypes.STRING(500), allowNull: false, field: 'work_note' },
  status: {
    type: DataTypes.ENUM('Logged', 'Approved', 'Revision Required', 'Corrected'),
    allowNull: false,
    defaultValue: 'Logged',
  },
  approvedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  correctionNote: { type: DataTypes.STRING(255), allowNull: true, field: 'correction_note' },
}, {
  tableName: 'task_time_logs',
  underscored: true,
  timestamps: true,
});

module.exports = TaskTimeLog;
