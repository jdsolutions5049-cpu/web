const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const EmployeeExit = sequelize.define('EmployeeExit', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  employeeId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'employee_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  lastWorkingDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'last_working_date' },
  exitReason: { type: DataTypes.STRING(255), allowNull: false, field: 'exit_reason' },
  handoverCompleted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'handover_completed' },
  tasksCleared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'tasks_cleared' },
  assetsCleared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'assets_cleared' },
  hrCleared: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'hr_cleared' },
  status: { type: DataTypes.ENUM('Initiated', 'Clearance Pending', 'Finalized'), allowNull: false, defaultValue: 'Initiated' },
  initiatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'initiated_by' },
  finalizedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'finalized_by' },
  finalizedAt: { type: DataTypes.DATE, allowNull: true, field: 'finalized_at' },
}, { tableName: 'employee_exits', underscored: true, timestamps: true });

module.exports = EmployeeExit;
