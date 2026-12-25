const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Shift = sequelize.define('Shift', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  startTime: { type: DataTypes.STRING(8), allowNull: false, field: 'start_time' },
  endTime: { type: DataTypes.STRING(8), allowNull: false, field: 'end_time' },
  graceMinutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'grace_minutes' },
  workingDays: { type: DataTypes.JSON, allowNull: false, field: 'working_days' },
  breakPolicyNote: { type: DataTypes.STRING(255), allowNull: true, field: 'break_policy_note' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'shifts',
  underscored: true,
  timestamps: true,
});

module.exports = Shift;
