const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Meeting = sequelize.define('Meeting', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  title: { type: DataTypes.STRING(180), allowNull: false },
  meetingType: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Team Meeting', field: 'meeting_type' },
  purpose: { type: DataTypes.TEXT, allowNull: true },
  scopeType: {
    type: DataTypes.ENUM('company', 'department', 'project', 'team', 'mentor_intern', 'hr_admin', 'individual'),
    allowNull: false,
    defaultValue: 'individual',
    field: 'scope_type',
  },
  departmentId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true, field: 'department_id' },
  projectId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'project_id' },
  teamId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'team_id' },
  organizerUserId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, field: 'organizer_user_id' },
  scheduledStart: { type: DataTypes.DATE, allowNull: false, field: 'scheduled_start' },
  scheduledEnd: { type: DataTypes.DATE, allowNull: false, field: 'scheduled_end' },
  timezone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Kolkata' },
  locationType: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'Google Meet', field: 'location_type' },
  locationOrLink: { type: DataTypes.STRING(500), allowNull: true, field: 'location_or_link' },
  agenda: { type: DataTypes.TEXT, allowNull: true },
  status: {
    type: DataTypes.ENUM('Draft', 'Scheduled', 'In Progress', 'Awaiting Minutes', 'Rescheduled', 'Completed', 'Cancelled'),
    allowNull: false,
    defaultValue: 'Scheduled',
  },
  rescheduleCount: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0, field: 'reschedule_count' },
  cancellationReason: { type: DataTypes.STRING(255), allowNull: true, field: 'cancellation_reason' },
  reminder24hSentAt: { type: DataTypes.DATE, allowNull: true, field: 'reminder_24h_sent_at' },
}, {
  tableName: 'meetings',
  underscored: true,
  timestamps: true,
});

module.exports = Meeting;
