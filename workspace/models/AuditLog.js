const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AuditLog = sequelize.define('AuditLog', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  actorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'actor_user_id' },
  actorName: { type: DataTypes.STRING(120), allowNull: true, field: 'actor_name' },
  actorRole: { type: DataTypes.STRING(60), allowNull: true, field: 'actor_role' },
  action: { type: DataTypes.STRING(80), allowNull: false },
  module: { type: DataTypes.STRING(60), allowNull: true },
  targetType: { type: DataTypes.STRING(60), allowNull: true, field: 'target_type' },
  targetId: { type: DataTypes.STRING(64), allowNull: true, field: 'target_id' },
  details: { type: DataTypes.JSON, allowNull: true },
  previousValue: { type: DataTypes.JSON, allowNull: true, field: 'previous_value' },
  newValue: { type: DataTypes.JSON, allowNull: true, field: 'new_value' },
  reason: { type: DataTypes.STRING(255), allowNull: true },
  correlationId: { type: DataTypes.STRING(64), allowNull: true, field: 'correlation_id' },
  ipAddress: { type: DataTypes.STRING(64), allowNull: true, field: 'ip_address' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'audit_logs',
  underscored: true,
  timestamps: false,
});

module.exports = AuditLog;
