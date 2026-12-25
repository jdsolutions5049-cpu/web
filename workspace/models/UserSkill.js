const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const UserSkill = sequelize.define('UserSkill', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  skillName: { type: DataTypes.STRING(100), allowNull: false, field: 'skill_name' },
  category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Technical' },
  proficiency: { type: DataTypes.ENUM('Beginner', 'Intermediate', 'Advanced', 'Expert'), allowNull: false, defaultValue: 'Intermediate' },
  experienceMonths: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'experience_months' },
  verificationStatus: { type: DataTypes.ENUM('Pending', 'Verified'), allowNull: false, defaultValue: 'Pending', field: 'verification_status' },
  verifiedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'verified_by' },
  verifiedAt: { type: DataTypes.DATE, allowNull: true, field: 'verified_at' },
  evidenceUrl: { type: DataTypes.STRING(500), allowNull: true, field: 'evidence_url' },
}, { tableName: 'user_skills', underscored: true, timestamps: true });

module.exports = UserSkill;
