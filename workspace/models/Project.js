const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Project = sequelize.define('Project', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  projectCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'project_code' },
  name: { type: DataTypes.STRING(160), allowNull: false },
  description: { type: DataTypes.TEXT, allowNull: true },
  objective: { type: DataTypes.STRING(255), allowNull: true },
  scopeExclusions: { type: DataTypes.TEXT, allowNull: true, field: 'scope_exclusions' },
  functionalRequirements: { type: DataTypes.TEXT, allowNull: true, field: 'functional_requirements' },
  nonFunctionalRequirements: { type: DataTypes.TEXT, allowNull: true, field: 'non_functional_requirements' },
  expectedDeliverables: { type: DataTypes.TEXT, allowNull: true, field: 'expected_deliverables' },
  acceptanceCriteria: { type: DataTypes.TEXT, allowNull: true, field: 'acceptance_criteria' },
  category: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Web Development' },
  projectScope: { type: DataTypes.ENUM('Internal', 'Client'), allowNull: false, defaultValue: 'Internal', field: 'project_scope' },
  clientId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'client_id' },
  departmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'department_id' },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_id' },
  projectManagerId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_manager_id' },
  teamLeadId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_lead_id' },
  techStack: { type: DataTypes.STRING(255), allowNull: true, field: 'tech_stack' },
  githubUrl: { type: DataTypes.STRING(255), allowNull: true, field: 'github_url' },
  externalLinksJson: { type: DataTypes.JSON, allowNull: true, field: 'external_links_json' },
  budgetAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: true, field: 'budget_amount' },
  startDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'start_date' },
  targetDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'target_date' },
  status: {
    type: DataTypes.ENUM('Planning', 'In Progress', 'Under Review', 'On Hold', 'Completed', 'Closed'),
    allowNull: false,
    defaultValue: 'Planning',
  },
  priority: { type: DataTypes.ENUM('Low', 'Medium', 'High', 'Critical'), allowNull: false, defaultValue: 'Medium' },
  recoveryPlan: { type: DataTypes.TEXT, allowNull: true, field: 'recovery_plan' },
  delayReason: { type: DataTypes.STRING(255), allowNull: true, field: 'delay_reason' },
  explanationRequestedAt: { type: DataTypes.DATE, allowNull: true, field: 'explanation_requested_at' },
  explanationNote: { type: DataTypes.TEXT, allowNull: true, field: 'explanation_note' },
  progressPercent: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0, field: 'progress_percent' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'projects',
  underscored: true,
  timestamps: true,
});

module.exports = Project;
