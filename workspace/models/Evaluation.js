const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Evaluation = sequelize.define('Evaluation', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  evaluateeUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'evaluatee_user_id' },
  evaluatorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'evaluator_user_id' },
  rubricId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'rubric_id' },
  reviewPeriod: { type: DataTypes.STRING(60), allowNull: false, field: 'review_period' },
  taskCompletionScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'task_completion_score' },
  technicalSkillsScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'technical_skills_score' },
  codeQualityScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'code_quality_score' },
  problemSolvingScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'problem_solving_score' },
  communicationScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'communication_score' },
  teamworkScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'teamwork_score' },
  attendanceScore: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, field: 'attendance_score' },
  weightedTotal: { type: DataTypes.DECIMAL(5, 2), allowNull: false, field: 'weighted_total' },
  strengths: { type: DataTypes.TEXT, allowNull: true },
  improvementPlan: { type: DataTypes.TEXT, allowNull: true, field: 'improvement_plan' },
  feedback: { type: DataTypes.TEXT, allowNull: true },
}, {
  tableName: 'evaluations',
  underscored: true,
  timestamps: true,
});

module.exports = Evaluation;
