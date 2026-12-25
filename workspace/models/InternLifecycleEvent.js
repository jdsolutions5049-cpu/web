const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const InternLifecycleEvent = sequelize.define('InternLifecycleEvent', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  internId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'intern_id' },
  eventType: {
    type: DataTypes.ENUM('extension', 'termination', 'mentor_assigned', 'mentor_reassigned'),
    allowNull: false,
    field: 'event_type',
  },
  previousEndDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'previous_end_date' },
  newEndDate: { type: DataTypes.DATEONLY, allowNull: true, field: 'new_end_date' },
  previousMentorId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'previous_mentor_id' },
  newMentorId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'new_mentor_id' },
  reason: { type: DataTypes.STRING(500), allowNull: true },
  actorUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'actor_user_id' },
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: 'created_at' },
}, {
  tableName: 'intern_lifecycle_events',
  underscored: true,
  timestamps: false,
});

module.exports = InternLifecycleEvent;
