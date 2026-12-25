const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Task = sequelize.define('Task', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  taskCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'task_code' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  instructions: { type: DataTypes.TEXT, allowNull: true },
  acceptanceCriteria: { type: DataTypes.TEXT, allowNull: true, field: 'acceptance_criteria' },
  dependencies: { type: DataTypes.STRING(500), allowNull: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_id' },
  teamLeadUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_lead_user_id' },
  sprintId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'sprint_id' },
  assigneeUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assignee_user_id' },
  reviewerUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reviewer_user_id' },
  blockedReason: { type: DataTypes.STRING(500), allowNull: true, field: 'blocked_reason' },
  priority: { type: DataTypes.ENUM('Low', 'Medium', 'High', 'Critical'), allowNull: false, defaultValue: 'Medium' },
  status: {
    type: DataTypes.ENUM(
      'Backlog',
      'To Do',
      'In Progress',
      'Under Review',
      'Revision Required',
      'Approved',
      'Completed',
      'Blocked',
      'Cancelled'
    ),
    allowNull: false,
    defaultValue: 'To Do',
  },
  startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  estimatedHours: { type: DataTypes.DECIMAL(6, 2), allowNull: true, field: 'estimated_hours' },
  submissionUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'submission_url' },
  githubRepoUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'github_repo_url' },
  prUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'pr_url' },
  reviewFeedback: { type: DataTypes.TEXT, allowNull: true, field: 'review_feedback' },
  approvedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  reminder24hSentAt: { type: DataTypes.DATE, allowNull: true, field: 'reminder_24h_sent_at' },
  overdueAlertSentAt: { type: DataTypes.DATE, allowNull: true, field: 'overdue_alert_sent_at' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'tasks',
  underscored: true,
  timestamps: true,
});

module.exports = Task;
