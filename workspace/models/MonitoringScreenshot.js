const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MonitoringScreenshot = sequelize.define('MonitoringScreenshot', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  workSessionId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'work_session_id' },
  storageKey: { type: DataTypes.STRING(120), allowNull: false, field: 'storage_key' },
  capturedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'captured_at' },
  expiresAt: { type: DataTypes.DATE, allowNull: false, field: 'expires_at' },
  isPurged: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_purged' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, { tableName: 'monitoring_screenshots', underscored: true, timestamps: false });

module.exports = MonitoringScreenshot;
