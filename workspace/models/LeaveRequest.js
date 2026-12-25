const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const LeaveRequest = sequelize.define('LeaveRequest', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  leaveType: { type: DataTypes.ENUM('Casual', 'Sick', 'Academic', 'Emergency', 'Unpaid'), allowNull: false, defaultValue: 'Casual', field: 'leave_type' },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  totalDays: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1, field: 'total_days' },
  reason: { type: DataTypes.TEXT, allowNull: false },
  status: { type: DataTypes.ENUM('Pending', 'Approved', 'Rejected', 'Cancelled', 'Recorded'), allowNull: false, defaultValue: 'Pending' },
  assignedApproverId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assigned_approver_id' },
  applicantRoleSlug: { type: DataTypes.STRING(40), allowNull: true, field: 'applicant_role_slug' },
  reviewedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
  reviewNote: { type: DataTypes.STRING(255), allowNull: true, field: 'review_note' },
  cancelledAt: { type: DataTypes.DATE, allowNull: true, field: 'cancelled_at' },
  reversedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reversed_by' },
  reversalNote: { type: DataTypes.STRING(255), allowNull: true, field: 'reversal_note' },
}, {
  tableName: 'leave_requests',
  underscored: true,
  timestamps: true,
});

module.exports = LeaveRequest;
