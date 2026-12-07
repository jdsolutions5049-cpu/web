const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Domain = sequelize.define('Domain', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
  category: { type: DataTypes.ENUM('IT', 'Mechanical', 'Other'), allowNull: false, defaultValue: 'IT' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'domains',
  underscored: true,
  timestamps: true,
});

module.exports = Domain;
