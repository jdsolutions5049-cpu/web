const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const CompanyAsset = sequelize.define('CompanyAsset', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  assetTag: { type: DataTypes.STRING(60), allowNull: false, unique: true, field: 'asset_tag' },
  equipmentName: { type: DataTypes.STRING(150), allowNull: false, field: 'equipment_name' },
  category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Laptop' },
  assignedUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assigned_user_id' },
  status: { type: DataTypes.ENUM('Available', 'Assigned', 'Returned', 'Maintenance'), allowNull: false, defaultValue: 'Available' },
  issuedAt: { type: DataTypes.DATE, allowNull: true, field: 'issued_at' },
  returnedAt: { type: DataTypes.DATE, allowNull: true, field: 'returned_at' },
  notes: { type: DataTypes.STRING(255), allowNull: true },
}, { tableName: 'company_assets', underscored: true, timestamps: true });

module.exports = CompanyAsset;
