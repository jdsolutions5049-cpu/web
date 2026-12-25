const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AttendanceBreak = sequelize.define('AttendanceBreak', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  attendanceId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'attendance_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  breakStartAt: { type: DataTypes.DATE, allowNull: false, field: 'break_start_at' },
  breakEndAt: { type: DataTypes.DATE, allowNull: true, field: 'break_end_at' },
  durationMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'duration_minutes' },
  breakNote: { type: DataTypes.STRING(255), allowNull: true, field: 'break_note' },
  correctedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'corrected_by' },
  correctionNote: { type: DataTypes.STRING(255), allowNull: true, field: 'correction_note' },
}, {
  tableName: 'attendance_breaks',
  underscored: true,
  timestamps: true,
});

module.exports = AttendanceBreak;
