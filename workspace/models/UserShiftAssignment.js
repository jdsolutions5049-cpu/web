const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const UserShiftAssignment = sequelize.define('UserShiftAssignment', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  shiftId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'shift_id' },
  previousShiftId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'previous_shift_id' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'effective_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
  changedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'changed_by' },
  reason: { type: DataTypes.STRING(255), allowNull: true },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'user_shift_assignments',
  underscored: true,
  timestamps: false,
});

module.exports = UserShiftAssignment;
