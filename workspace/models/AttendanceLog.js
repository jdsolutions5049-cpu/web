const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AttendanceLog = sequelize.define('AttendanceLog', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  attendanceDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'attendance_date' },
  checkInAt: { type: DataTypes.DATE, allowNull: true, field: 'check_in_at' },
  checkOutAt: { type: DataTypes.DATE, allowNull: true, field: 'check_out_at' },
  workingHours: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'working_hours' },
  mode: { type: DataTypes.ENUM('Online', 'Offline', 'Office', 'Work From Home', 'Hybrid', 'Approved Flexible Work'), allowNull: false, defaultValue: 'Office' },
  totalBreakMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'total_break_minutes' },
  netWorkingHours: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'net_working_hours' },
  isMissedCheckout: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_missed_checkout' },
  status: { type: DataTypes.ENUM('Present', 'Late', 'Half Day', 'Absent', 'On Leave'), allowNull: false, defaultValue: 'Present' },
  isLate: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_late' },
  correctedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'corrected_by' },
  correctionNote: { type: DataTypes.STRING(255), allowNull: true, field: 'correction_note' },
  sourceLeaveRequestId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'source_leave_request_id' },
  isVoided: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_voided' },
  reversedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reversed_by' },
  reversedAt: { type: DataTypes.DATE, allowNull: true, field: 'reversed_at' },
  reversalReason: { type: DataTypes.STRING(255), allowNull: true, field: 'reversal_reason' },
}, {
  tableName: 'attendance_logs',
  underscored: true,
  timestamps: true,
});

module.exports = AttendanceLog;
