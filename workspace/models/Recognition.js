const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Recognition = sequelize.define('Recognition', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  recipientUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'recipient_user_id' },
  awardedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'awarded_by' },
  badgeType: {
    type: DataTypes.ENUM(
      'Monthly Top Performer',
      'Best Team',
      'Project Recognition',
      'Consistency Recognition',
      'Innovation Recognition',
      'Appreciation'
    ),
    allowNull: false,
    defaultValue: 'Appreciation',
    field: 'badge_type',
  },
  periodLabel: { type: DataTypes.STRING(60), allowNull: false, field: 'period_label' },
  message: { type: DataTypes.TEXT, allowNull: false },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'recognitions',
  underscored: true,
  timestamps: false,
});

module.exports = Recognition;
