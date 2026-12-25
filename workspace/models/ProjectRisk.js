const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ProjectRisk = sequelize.define('ProjectRisk', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'project_id' },
  itemType: { type: DataTypes.ENUM('Risk', 'Assumption', 'Issue', 'Dependency'), allowNull: false, defaultValue: 'Risk', field: 'item_type' },
  title: { type: DataTypes.STRING(180), allowNull: false },
  severity: { type: DataTypes.ENUM('Low', 'Medium', 'High', 'Critical'), allowNull: false, defaultValue: 'Medium' },
  probability: { type: DataTypes.STRING(32), allowNull: true },
  impact: { type: DataTypes.STRING(120), allowNull: true },
  affectedMilestoneId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'affected_milestone_id' },
  nextAction: { type: DataTypes.STRING(255), allowNull: true, field: 'next_action' },
  mitigationPlan: { type: DataTypes.TEXT, allowNull: true, field: 'mitigation_plan' },
  ownerUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'owner_user_id' },
  status: { type: DataTypes.ENUM('Open', 'Mitigating', 'Resolved', 'Closed'), allowNull: false, defaultValue: 'Open' },
  dueDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'due_date' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, { tableName: 'project_risks', underscored: true, timestamps: true });

module.exports = ProjectRisk;
