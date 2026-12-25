const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ApprovalHistory = sequelize.define('ApprovalHistory', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  requestType: { type: DataTypes.STRING(60), allowNull: false, field: 'request_type' },
  requestId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'request_id' },
  actorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'actor_user_id' },
  action: { type: DataTypes.STRING(60), allowNull: false },
  previousStatus: { type: DataTypes.STRING(40), allowNull: true, field: 'previous_status' },
  newStatus: { type: DataTypes.STRING(40), allowNull: false, field: 'new_status' },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  changesJson: { type: DataTypes.JSON, allowNull: true, field: 'changes_json' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, { tableName: 'approval_history', underscored: true, timestamps: false });

module.exports = ApprovalHistory;
