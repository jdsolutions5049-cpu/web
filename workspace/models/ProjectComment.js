const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectComment = sequelize.define('ProjectComment', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  authorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'author_user_id' },
  body: { type: DataTypes.TEXT, allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'project_comments',
  underscored: true,
  timestamps: false,
});

module.exports = ProjectComment;
