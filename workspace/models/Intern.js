const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Intern = sequelize.define('Intern', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true, field: 'user_id' },
  internCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'intern_code' },
  candidateId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'candidate_id' },
  batchId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'batch_id' },
  domainId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'domain_id' },
  departmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'department_id' },
  mentorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'mentor_user_id' },
  phone: { type: DataTypes.STRING(32), allowNull: false },
  college: { type: DataTypes.STRING(160), allowNull: true },
  degree: { type: DataTypes.STRING(100), allowNull: true },
  branch: { type: DataTypes.STRING(100), allowNull: true },
  academicYear: { type: DataTypes.STRING(40), allowNull: true, field: 'academic_year' },
  city: { type: DataTypes.STRING(100), allowNull: true },
  mode: { type: DataTypes.ENUM('Online', 'Offline', 'Hybrid'), allowNull: false, defaultValue: 'Offline' },
  durationLabel: { type: DataTypes.STRING(60), allowNull: true, field: 'duration_label' },
  joiningDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'joining_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'end_date' },
  completionStatus: {
    type: DataTypes.ENUM('onboarding', 'active', 'completed', 'dropped', 'converted'),
    allowNull: false,
    defaultValue: 'onboarding',
    field: 'completion_status',
  },
}, {
  tableName: 'interns',
  underscored: true,
  timestamps: true,
});

module.exports = Intern;
