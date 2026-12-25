const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MeetingMinute = sequelize.define('MeetingMinute', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  meetingId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'meeting_id' },
  versionNumber: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, field: 'version_number' },
  agendaSummary: { type: DataTypes.TEXT, allowNull: true, field: 'agenda_summary' },
  discussionNotes: { type: DataTypes.TEXT, allowNull: false, field: 'discussion_notes' },
  followUpNotes: { type: DataTypes.TEXT, allowNull: true, field: 'follow_up_notes' },
  isFinalized: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'is_finalized' },
  finalizedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'finalized_by' },
  finalizedAt: { type: DataTypes.DATE, allowNull: true, field: 'finalized_at' },
  createdBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'created_by' },
}, {
  tableName: 'meeting_minutes',
  underscored: true,
  timestamps: true,
});

module.exports = MeetingMinute;
