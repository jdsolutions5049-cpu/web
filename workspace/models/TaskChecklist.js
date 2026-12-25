const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TaskChecklist = sequelize.define('TaskChecklist', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  taskId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'task_id' },
  label: { type: DataTypes.STRING(200), allowNull: false },
  isCompleted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_completed' },
}, {
  tableName: 'task_checklists',
  underscored: true,
  timestamps: true,
});

module.exports = TaskChecklist;
