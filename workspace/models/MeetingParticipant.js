const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MeetingParticipant = sequelize.define('MeetingParticipant', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  meetingId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'meeting_id' },
  userId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'user_id' },
  rsvpStatus: {
    type: DataTypes.ENUM('Pending', 'Accepted', 'Declined', 'Tentative'),
    allowNull: false,
    defaultValue: 'Pending',
    field: 'rsvp_status',
  },
  rsvpAt: { type: DataTypes.DATE, allowNull: true, field: 'rsvp_at' },
  attendanceStatus: {
    type: DataTypes.ENUM('Unmarked', 'Present', 'Absent', 'Excused'),
    allowNull: false,
    defaultValue: 'Unmarked',
    field: 'attendance_status',
  },
  attendanceMarkedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'attendance_marked_by' },
  attendanceMarkedAt: { type: DataTypes.DATE, allowNull: true, field: 'attendance_marked_at' },
}, {
  tableName: 'meeting_participants',
  underscored: true,
  timestamps: true,
});

module.exports = MeetingParticipant;
