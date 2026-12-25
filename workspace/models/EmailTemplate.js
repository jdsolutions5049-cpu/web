const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const EmailTemplate = sequelize.define('EmailTemplate', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  templateKey: { type: DataTypes.STRING(80), allowNull: false, unique: true, field: 'template_key' },
  category: { type: DataTypes.STRING(60), allowNull: false },
  name: { type: DataTypes.STRING(150), allowNull: false },
  subject: { type: DataTypes.STRING(200), allowNull: false },
  htmlBody: { type: DataTypes.TEXT, allowNull: false, field: 'html_body' },
  textBody: { type: DataTypes.TEXT, allowNull: false, field: 'text_body' },
  variablesJson: { type: DataTypes.JSON, allowNull: true, field: 'variables_json' },
  isEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_enabled' },
  updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'updated_by' },
}, { tableName: 'email_templates', underscored: true, timestamps: true });

module.exports = EmailTemplate;
