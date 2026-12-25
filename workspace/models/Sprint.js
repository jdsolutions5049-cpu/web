const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Sprint = sequelize.define('Sprint', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  sprintCode: { type: DataTypes.STRING(32), allowNull: false, unique: true, field: 'sprint_code' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  name: { type: DataTypes.STRING(120), allowNull: false },
  goal: { type: DataTypes.STRING(500), allowNull: true },
  startDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'start_date' },
  endDate: { type: DataTypes.DATEONLY, allowNull: false, field: 'end_date' },
  status: { type: DataTypes.ENUM('Planned', 'Active', 'Completed'), allowNull: false, defaultValue: 'Planned' },
  retrospectiveNotes: { type: DataTypes.TEXT, allowNull: true, field: 'retrospective_notes' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'created_by' },
}, {
  tableName: 'sprints',
  underscored: true,
  timestamps: true,
});

module.exports = Sprint;
