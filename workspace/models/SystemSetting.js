const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const SystemSetting = sequelize.define('SystemSetting', {
  settingKey: { type: DataTypes.STRING(80), primaryKey: true, field: 'setting_key' },
  settingValue: { type: DataTypes.STRING(255), allowNull: false, field: 'setting_value' },
  description: { type: DataTypes.STRING(255), allowNull: true },
  updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'updated_by' },
  updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'updated_at' },
}, {
  tableName: 'system_settings',
  underscored: true,
  timestamps: false,
});

module.exports = SystemSetting;
