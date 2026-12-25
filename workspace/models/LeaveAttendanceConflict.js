const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const LeaveAttendanceConflict = sequelize.define('LeaveAttendanceConflict', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  leaveRequestId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'leave_request_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  conflictDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'conflict_date' },
  conflictType: {
    type: DataTypes.ENUM('existing_attendance', 'missing_shift'),
    allowNull: false,
    defaultValue: 'existing_attendance',
    field: 'conflict_type',
  },
  existingAttendanceId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'existing_attendance_id' },
  existingStatus: { type: DataTypes.STRING(40), allowNull: false, field: 'existing_status' },
  resolutionStatus: {
    type: DataTypes.ENUM('Pending', 'Resolved', 'Ignored'),
    allowNull: false,
    defaultValue: 'Pending',
    field: 'resolution_status',
  },
  resolvedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'resolved_by' },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
  resolutionNote: { type: DataTypes.STRING(255), allowNull: true, field: 'resolution_note' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'leave_attendance_conflicts',
  underscored: true,
  timestamps: false,
});

module.exports = LeaveAttendanceConflict;
