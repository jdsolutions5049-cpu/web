const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Role = sequelize.define('Role', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  slug: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  name: { type: DataTypes.STRING(60), allowNull: false },
  description: { type: DataTypes.STRING(255), allowNull: true },
  hierarchyLevel: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'hierarchy_level' },
}, {
  tableName: 'roles',
  underscored: true,
  timestamps: true,
});

module.exports = Role;
