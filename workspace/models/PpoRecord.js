const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const PpoRecord = sequelize.define('PpoRecord', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  internId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'intern_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  recommendedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'recommended_by' },
  eligibilityNotes: { type: DataTypes.TEXT, allowNull: true, field: 'eligibility_notes' },
  technicalInterviewStatus: {
    type: DataTypes.ENUM('Pending', 'Cleared', 'Not Cleared'),
    allowNull: false,
    defaultValue: 'Pending',
    field: 'technical_interview_status',
  },
  hrInterviewStatus: {
    type: DataTypes.ENUM('Pending', 'Cleared', 'Not Cleared'),
    allowNull: false,
    defaultValue: 'Pending',
    field: 'hr_interview_status',
  },
  decision: {
    type: DataTypes.ENUM('Recommended', 'Under Review', 'Offered', 'Accepted', 'Declined', 'Not Offered'),
    allowNull: false,
    defaultValue: 'Recommended',
  },
  offeredDesignation: { type: DataTypes.STRING(120), allowNull: true, field: 'offered_designation' },
  joiningDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'joining_date' },
  decisionNotes: { type: DataTypes.TEXT, allowNull: true, field: 'decision_notes' },
  decidedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
}, {
  tableName: 'ppo_records',
  underscored: true,
  timestamps: true,
});

module.exports = PpoRecord;
