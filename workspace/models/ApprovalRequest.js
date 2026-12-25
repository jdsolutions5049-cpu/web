const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ApprovalRequest = sequelize.define('ApprovalRequest', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  requestType: {
    type: DataTypes.ENUM('project_scope_change', 'client_commitment_change', 'additional_spending', 'special_access'),
    allowNull: false,
    field: 'request_type',
  },
  title: { type: DataTypes.STRING(180), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: false },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  requestedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'requested_by' },
  amountEstimate: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'amount_estimate' },
  payloadJson: { type: DataTypes.JSON, allowNull: true, field: 'payload_json' },
  status: {
    type: DataTypes.ENUM('Pending', 'Correction Requested', 'Approved', 'Rejected'),
    allowNull: false,
    defaultValue: 'Pending',
  },
  decidedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'decided_by' },
  decidedAt: { type: DataTypes.DATE, allowNull: true, field: 'decided_at' },
  decisionReason: { type: DataTypes.STRING(500), allowNull: true, field: 'decision_reason' },
}, { tableName: 'approval_requests', underscored: true, timestamps: true });

module.exports = ApprovalRequest;
