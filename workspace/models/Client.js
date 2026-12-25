const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Client = sequelize.define('Client', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  clientCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'client_code' },
  companyName: { type: DataTypes.STRING(160), allowNull: false, field: 'company_name' },
  contactName: { type: DataTypes.STRING(120), allowNull: false, field: 'contact_name' },
  contactEmail: { type: DataTypes.STRING(254), allowNull: true, field: 'contact_email' },
  contactPhone: { type: DataTypes.STRING(32), allowNull: true, field: 'contact_phone' },
  industry: { type: DataTypes.STRING(100), allowNull: true },
  notes: { type: DataTypes.TEXT, allowNull: true },
  status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'clients',
  underscored: true,
  timestamps: true,
});

module.exports = Client;
