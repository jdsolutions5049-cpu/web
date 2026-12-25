const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Employee = sequelize.define('Employee', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true, field: 'user_id' },
  employeeCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'employee_code' },
  candidateId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'candidate_id' },
  convertedFromInternId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'converted_from_intern_id' },
  departmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'department_id' },
  departmentName: { type: DataTypes.STRING(100), allowNull: true, field: 'department_name' },
  designationId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'designation_id' },
  positionTitle: { type: DataTypes.STRING(120), allowNull: true, field: 'position_title' },
  designation: { type: DataTypes.STRING(100), allowNull: false },
  reportingManagerId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'reporting_manager_id' },
  employmentType: {
    type: DataTypes.ENUM('Full-Time', 'Part-Time', 'Contract', 'Probation'),
    allowNull: false,
    defaultValue: 'Full-Time',
    field: 'employment_type',
  },
  phone: { type: DataTypes.STRING(32), allowNull: true },
  joiningDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'joining_date' },
  exitDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'exit_date' },
  employmentStatus: {
    type: DataTypes.ENUM('active', 'on_leave', 'resigned', 'terminated'),
    allowNull: false,
    defaultValue: 'active',
    field: 'employment_status',
  },
  approvalStatus: {
    type: DataTypes.ENUM('pending_approval', 'approved', 'rejected'),
    allowNull: false,
    defaultValue: 'pending_approval',
    field: 'approval_status',
  },
  approvedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'approved_by' },
  approvedAt: { type: DataTypes.DATE, allowNull: true, field: 'approved_at' },
  rejectionReason: { type: DataTypes.STRING(500), allowNull: true, field: 'rejection_reason' },
  resubmittedAt: { type: DataTypes.DATE, allowNull: true, field: 'resubmitted_at' },
}, {
  tableName: 'employees',
  underscored: true,
  timestamps: true,
});

module.exports = Employee;
