const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TaskTicketComment = sequelize.define('TaskTicketComment', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  ticketId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'ticket_id' },
  authorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'author_user_id' },
  body: { type: DataTypes.TEXT, allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, { tableName: 'task_ticket_comments', underscored: true, timestamps: false });

module.exports = TaskTicketComment;
