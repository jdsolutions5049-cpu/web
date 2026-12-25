const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TaskReassignment = sequelize.define('TaskReassignment', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'task_id' },
  fromUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'from_user_id' },
  toUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'to_user_id' },
  reassignedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'reassigned_by' },
  leaveRequestId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'leave_request_id' },
  reason: { type: DataTypes.STRING(255), allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'task_reassignments',
  underscored: true,
  timestamps: false,
});

module.exports = TaskReassignment;
