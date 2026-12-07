const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Department = sequelize.define('Department', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  code: { type: DataTypes.STRING(24), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
  description: { type: DataTypes.STRING(255), allowNull: true },
  headUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'head_user_id' },
  parentDepartmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'parent_department_id' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
}, {
  tableName: 'departments',
  underscored: true,
  timestamps: true,
});

module.exports = Department;
