const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const LearningProgress = sequelize.define('LearningProgress', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  resourceId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'resource_id' },
  status: { type: DataTypes.ENUM('Not Started', 'In Progress', 'Completed'), allowNull: false, defaultValue: 'In Progress' },
  completedAt: { type: DataTypes.DATE, allowNull: true, field: 'completed_at' },
}, {
  tableName: 'learning_progress',
  underscored: true,
  timestamps: true,
});

module.exports = LearningProgress;
