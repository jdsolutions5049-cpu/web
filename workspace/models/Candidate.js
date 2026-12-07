const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Candidate = sequelize.define('Candidate', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  fullName: { type: DataTypes.STRING(120), allowNull: false, field: 'full_name' },
  email: { type: DataTypes.STRING(254), allowNull: false },
  phone: { type: DataTypes.STRING(32), allowNull: false },
  college: { type: DataTypes.STRING(160), allowNull: true },
  degree: { type: DataTypes.STRING(100), allowNull: true },
  branch: { type: DataTypes.STRING(100), allowNull: true },
  academicYear: { type: DataTypes.STRING(40), allowNull: true, field: 'academic_year' },
  city: { type: DataTypes.STRING(100), allowNull: true },
  appliedRole: { type: DataTypes.ENUM('intern', 'employee'), allowNull: false, defaultValue: 'intern', field: 'applied_role' },
  domainId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'domain_id' },
  resumePath: { type: DataTypes.STRING(255), allowNull: true, field: 'resume_path' },
  status: {
    type: DataTypes.ENUM(
      'Applied',
      'Under Review',
      'Aptitude Test',
      'Technical Interview',
      'HR Interview',
      'Selected',
      'Rejected',
      'Waitlisted',
      'Joining Confirmed'
    ),
    allowNull: false,
    defaultValue: 'Applied',
  },
  aptitudeStatus: { type: DataTypes.STRING(60), allowNull: true, field: 'aptitude_status' },
  interviewFeedback: { type: DataTypes.TEXT, allowNull: true, field: 'interview_feedback' },
  convertedUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'converted_user_id' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'candidates',
  underscored: true,
  timestamps: true,
});

module.exports = Candidate;
