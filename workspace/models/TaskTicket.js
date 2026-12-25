const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TaskTicket = sequelize.define('TaskTicket', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  ticketCode: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'ticket_code' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'task_id' },
  raisedByUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'raised_by_user_id' },
  assignedPmUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assigned_pm_user_id' },
  category: {
    type: DataTypes.ENUM(
      'Task Requirement Clarification',
      'Technical Error',
      'Blocked / Dependency',
      'Access or Permission Issue',
      'Reference Material Issue',
      'Other Task-Related Problem'
    ),
    allowNull: false,
  },
  subject: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  status: {
    type: DataTypes.ENUM('Open', 'In Progress', 'Waiting for Intern', 'Resolved', 'Closed'),
    allowNull: false,
    defaultValue: 'Open',
  },
  resolvedAt: { type: DataTypes.DATE, allowNull: true, field: 'resolved_at' },
  closedAt: { type: DataTypes.DATE, allowNull: true, field: 'closed_at' },
}, { tableName: 'task_tickets', underscored: true, timestamps: true });

module.exports = TaskTicket;
