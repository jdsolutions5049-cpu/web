const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MeetingDecision = sequelize.define('MeetingDecision', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  meetingId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'meeting_id' },
  minutesId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'minutes_id' },
  decisionCode: { type: DataTypes.STRING(40), allowNull: false, unique: true, field: 'decision_code' },
  title: { type: DataTypes.STRING(200), allowNull: false },
  statement: { type: DataTypes.TEXT, allowNull: true },
  contextProblem: { type: DataTypes.TEXT, allowNull: true, field: 'context_problem' },
  optionsConsidered: { type: DataTypes.TEXT, allowNull: true, field: 'options_considered' },
  decisionText: { type: DataTypes.TEXT, allowNull: false, field: 'decision_text' },
  rationale: { type: DataTypes.TEXT, allowNull: true },
  scopeType: {
    type: DataTypes.ENUM('company', 'department', 'project'),
    allowNull: false,
    defaultValue: 'company',
    field: 'scope_type',
  },
  departmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'department_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  approvalRequestId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'approval_request_id' },
  ownerUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'owner_user_id' },
  decisionAt: { type: DataTypes.DATE, allowNull: true, field: 'decision_at' },
  effectiveDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'effective_date' },
  affectedPeople: { type: DataTypes.STRING(500), allowNull: true, field: 'affected_people' },
  referenceLinks: { type: DataTypes.TEXT, allowNull: true, field: 'reference_links' },
  followUpActions: { type: DataTypes.TEXT, allowNull: true, field: 'follow_up_actions' },
  status: {
    type: DataTypes.ENUM('Active', 'Superseded', 'Withdrawn', 'Revoked'),
    allowNull: false,
    defaultValue: 'Active',
  },
  supersededByDecisionId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'superseded_by_decision_id' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, {
  tableName: 'meeting_decisions',
  underscored: true,
  timestamps: true,
});

module.exports = MeetingDecision;
