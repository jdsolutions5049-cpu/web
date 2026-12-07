const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const UserRole = sequelize.define('UserRole', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  roleId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'role_id' },
  assignedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assigned_by' },
}, {
  tableName: 'user_roles',
  underscored: true,
  timestamps: true,
});

module.exports = UserRole;
