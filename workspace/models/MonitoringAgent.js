const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MonitoringAgent = sequelize.define('MonitoringAgent', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true, field: 'user_id' },
  deviceId: { type: DataTypes.STRING(120), allowNull: true, field: 'device_id' },
  agentVersion: { type: DataTypes.STRING(40), allowNull: true, field: 'agent_version' },
  connectionStatus: { type: DataTypes.ENUM('Connected', 'Disconnected'), allowNull: false, defaultValue: 'Disconnected', field: 'connection_status' },
  lastHeartbeatAt: { type: DataTypes.DATE, allowNull: true, field: 'last_heartbeat_at' },
  consentAcceptedAt: { type: DataTypes.DATE, allowNull: true, field: 'consent_accepted_at' },
  excludedAppsJson: { type: DataTypes.JSON, allowNull: true, field: 'excluded_apps_json' },
  screenshotIntervalMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 15, field: 'screenshot_interval_minutes' },
  retentionDays: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 30, field: 'retention_days' },
}, { tableName: 'monitoring_agents', underscored: true, timestamps: true });

module.exports = MonitoringAgent;
