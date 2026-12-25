const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const TeamMember = sequelize.define('TeamMember', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'team_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  memberRole: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'member', field: 'member_role' },
}, {
  tableName: 'team_members',
  underscored: true,
  timestamps: true,
});

module.exports = TeamMember;
