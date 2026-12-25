const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const CandidateInterview = sequelize.define('CandidateInterview', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  candidateId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'candidate_id' },
  roundType: {
    type: DataTypes.ENUM('Screening', 'Aptitude Test', 'Technical Interview', 'HR Interview', 'Final Review'),
    allowNull: false,
    defaultValue: 'Technical Interview',
    field: 'round_type',
  },
  interviewAt: { type: DataTypes.DATE, allowNull: true, field: 'interview_at' },
  interviewerUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'interviewer_user_id' },
  status: {
    type: DataTypes.ENUM('Scheduled', 'Completed', 'Cancelled', 'No Show'),
    allowNull: false,
    defaultValue: 'Scheduled',
  },
  feedback: { type: DataTypes.TEXT, allowNull: true },
  score: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
  meetingLink: { type: DataTypes.STRING(500), allowNull: true, field: 'meeting_link' },
  decision: {
    type: DataTypes.ENUM('Pending', 'Passed', 'Hold', 'Rejected'),
    allowNull: false,
    defaultValue: 'Pending',
  },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'candidate_interviews',
  underscored: true,
  timestamps: true,
});

module.exports = CandidateInterview;
