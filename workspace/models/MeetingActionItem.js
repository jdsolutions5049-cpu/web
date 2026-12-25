const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MeetingActionItem = sequelize.define('MeetingActionItem', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  meetingId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'meeting_id' },
  minutesId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'minutes_id' },
  title: { type: DataTypes.STRING(200), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  assigneeUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assignee_user_id' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  status: {
    type: DataTypes.ENUM('Open', 'In Progress', 'Completed', 'Cancelled'),
    allowNull: false,
    defaultValue: 'Open',
  },
  linkedTaskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'linked_task_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, {
  tableName: 'meeting_action_items',
  underscored: true,
  timestamps: true,
});

module.exports = MeetingActionItem;
