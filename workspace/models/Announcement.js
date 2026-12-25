const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Announcement = sequelize.define('Announcement', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  body: { type: DataTypes.TEXT, allowNull: false },
  audience: { type: DataTypes.ENUM('All', 'Interns', 'Employees'), allowNull: false, defaultValue: 'All' },
  priority: { type: DataTypes.ENUM('Normal', 'Important', 'Urgent'), allowNull: false, defaultValue: 'Normal' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, {
  tableName: 'announcements',
  underscored: true,
  timestamps: true,
});

module.exports = Announcement;
