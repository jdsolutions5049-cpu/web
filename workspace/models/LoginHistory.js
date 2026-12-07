const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const LoginHistory = sequelize.define('LoginHistory', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'user_id' },
  identifier: { type: DataTypes.STRING(254), allowNull: false },
  success: { type: DataTypes.BOOLEAN, allowNull: false },
  failureReason: { type: DataTypes.STRING(100), allowNull: true, field: 'failure_reason' },
  ipAddress: { type: DataTypes.STRING(64), allowNull: true, field: 'ip_address' },
  userAgent: { type: DataTypes.STRING(255), allowNull: true, field: 'user_agent' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'login_history',
  underscored: true,
  timestamps: false,
});

module.exports = LoginHistory;
