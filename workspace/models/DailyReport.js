const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const DailyReport = sequelize.define('DailyReport', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  reportDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'report_date' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  workMode: {
    type: DataTypes.ENUM('Office', 'Work From Home', 'Hybrid', 'Approved Flexible Work'),
    allowNull: false,
    defaultValue: 'Office',
    field: 'work_mode',
  },
  morningPlan: { type: DataTypes.TEXT, allowNull: true, field: 'morning_plan' },
  availabilityStatus: {
    type: DataTypes.ENUM('Available', 'In Focus', 'On Break', 'On Leave', 'Offline'),
    allowNull: false,
    defaultValue: 'Available',
    field: 'availability_status',
  },
  completedYesterday: { type: DataTypes.TEXT, allowNull: false, field: 'completed_yesterday' },
  workingToday: { type: DataTypes.TEXT, allowNull: false, field: 'working_today' },
  blockers: { type: DataTypes.TEXT, allowNull: true },
  hoursSpent: { type: DataTypes.DECIMAL(5, 2), allowNull: true, field: 'hours_spent' },
  pendingActivities: { type: DataTypes.TEXT, allowNull: true, field: 'pending_activities' },
  reviewerComment: { type: DataTypes.TEXT, allowNull: true, field: 'reviewer_comment' },
  reviewedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reviewed_by' },
  reviewedAt: { type: DataTypes.DATE, allowNull: true, field: 'reviewed_at' },
}, {
  tableName: 'daily_reports',
  underscored: true,
  timestamps: true,
});

module.exports = DailyReport;
