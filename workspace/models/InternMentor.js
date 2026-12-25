const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const InternMentor = sequelize.define('InternMentor', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  internId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'intern_id' },
  mentorType: {
    type: DataTypes.ENUM('internal', 'external'),
    allowNull: false,
    defaultValue: 'internal',
    field: 'mentor_type',
  },
  mentorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'mentor_user_id' },
  fullName: { type: DataTypes.STRING(120), allowNull: false, field: 'full_name' },
  designation: { type: DataTypes.STRING(120), allowNull: true },
  departmentName: { type: DataTypes.STRING(120), allowNull: true, field: 'department_name' },
  email: { type: DataTypes.STRING(254), allowNull: true },
  phone: { type: DataTypes.STRING(32), allowNull: true },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true, field: 'is_active' },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  assignedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'assigned_by' },
  assignedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'assigned_at' },
  endedAt: { type: DataTypes.DATE, allowNull: true, field: 'ended_at' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'intern_mentors',
  underscored: true,
  timestamps: false,
});

module.exports = InternMentor;
