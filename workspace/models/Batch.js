const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Batch = sequelize.define('Batch', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  batchCode: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'batch_code' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  domainId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'domain_id' },
  mode: { type: DataTypes.ENUM('Online', 'Offline', 'Hybrid'), allowNull: false, defaultValue: 'Offline' },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  durationLabel: { type: DataTypes.STRING(60), allowNull: true, field: 'duration_label' },
  hrUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'hr_user_id' },
  status: { type: DataTypes.ENUM('upcoming', 'active', 'completed', 'archived'), allowNull: false, defaultValue: 'upcoming' },
}, {
  tableName: 'batches',
  underscored: true,
  timestamps: true,
});

module.exports = Batch;
