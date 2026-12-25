const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const EvaluationRubric = sequelize.define('EvaluationRubric', {
  id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  taskCompletionWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 25, field: 'task_completion_weight' },
  technicalSkillsWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 25, field: 'technical_skills_weight' },
  codeQualityWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 15, field: 'code_quality_weight' },
  problemSolvingWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 10, field: 'problem_solving_weight' },
  communicationWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 10, field: 'communication_weight' },
  teamworkWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 10, field: 'teamwork_weight' },
  attendanceWeight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 5, field: 'attendance_weight' },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  updatedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'updated_by' },
}, {
  tableName: 'evaluation_rubrics',
  underscored: true,
  timestamps: true,
});

module.exports = EvaluationRubric;
