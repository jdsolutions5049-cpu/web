const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const KnowledgeArticle = sequelize.define('KnowledgeArticle', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  category: { type: DataTypes.ENUM('Policies', 'SOPs', 'WFH Guidelines', 'Technical Standards', 'Employee Handbook', 'Intern Guidelines'), allowNull: false },
  content: { type: DataTypes.TEXT, allowNull: false },
  isPublished: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_published' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, { tableName: 'knowledge_articles', underscored: true, timestamps: true });

module.exports = KnowledgeArticle;
