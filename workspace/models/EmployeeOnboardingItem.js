const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const EmployeeOnboardingItem = sequelize.define('EmployeeOnboardingItem', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  employeeId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'employee_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  category: { type: DataTypes.ENUM('Department & Manager', 'Access & Accounts', 'Documents', 'Orientation'), allowNull: false },
  title: { type: DataTypes.STRING(180), allowNull: false },
  isCompleted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_completed' },
  completedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'completed_by' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
  acknowledgedByEmployee: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'acknowledged_by_employee' },
  acknowledgedAt: { type: DataTypes.DATE, allowNull: true, field: 'acknowledged_at' },
}, { tableName: 'employee_onboarding_items', underscored: true, timestamps: true });

module.exports = EmployeeOnboardingItem;
