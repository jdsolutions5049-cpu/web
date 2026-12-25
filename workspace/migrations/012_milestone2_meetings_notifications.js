const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('meetings')) {
    await queryInterface.createTable('meetings', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      title: { type: DataTypes.STRING(180), allowNull: false },
      scope_type: {
        type: DataTypes.ENUM('company', 'department', 'project', 'team', 'mentor_intern', 'hr_admin', 'individual'),
        allowNull: false,
        defaultValue: 'individual',
      },
      department_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      team_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      organizer_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      scheduled_start: { type: DataTypes.DATE, allowNull: false },
      scheduled_end: { type: DataTypes.DATE, allowNull: false },
      location_or_link: { type: DataTypes.STRING(500), allowNull: true },
      agenda: { type: DataTypes.TEXT, allowNull: true },
      status: {
        type: DataTypes.ENUM('Scheduled', 'Rescheduled', 'Completed', 'Cancelled'),
        allowNull: false,
        defaultValue: 'Scheduled',
      },
      reschedule_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      cancellation_reason: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('meetings', ['organizer_user_id'], { name: 'idx_meetings_organizer' });
    await queryInterface.addIndex('meetings', ['scheduled_start'], { name: 'idx_meetings_start' });
    await queryInterface.addIndex('meetings', ['scope_type', 'status'], { name: 'idx_meetings_scope_status' });
  }

  if (!tableSet.has('meeting_participants')) {
    await queryInterface.createTable('meeting_participants', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      meeting_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      rsvp_status: {
        type: DataTypes.ENUM('Pending', 'Accepted', 'Declined', 'Tentative'),
        allowNull: false,
        defaultValue: 'Pending',
      },
      rsvp_at: { type: DataTypes.DATE, allowNull: true },
      attendance_status: {
        type: DataTypes.ENUM('Unmarked', 'Present', 'Absent', 'Excused'),
        allowNull: false,
        defaultValue: 'Unmarked',
      },
      attendance_marked_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      attendance_marked_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('meeting_participants', ['meeting_id', 'user_id'], { unique: true, name: 'uniq_meeting_participant' });
    await queryInterface.addIndex('meeting_participants', ['user_id'], { name: 'idx_mp_user' });
  }

  if (!tableSet.has('meeting_minutes')) {
    await queryInterface.createTable('meeting_minutes', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      meeting_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      version_number: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      agenda_summary: { type: DataTypes.TEXT, allowNull: true },
      discussion_notes: { type: DataTypes.TEXT, allowNull: false },
      follow_up_notes: { type: DataTypes.TEXT, allowNull: true },
      is_finalized: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      finalized_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      finalized_at: { type: DataTypes.DATE, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('meeting_minutes', ['meeting_id', 'version_number'], { unique: true, name: 'uniq_meeting_minutes_version' });
  }

  if (!tableSet.has('meeting_decisions')) {
    await queryInterface.createTable('meeting_decisions', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      meeting_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      minutes_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      decision_code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      title: { type: DataTypes.STRING(200), allowNull: false },
      decision_text: { type: DataTypes.TEXT, allowNull: false },
      owner_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: {
        type: DataTypes.ENUM('Active', 'Superseded', 'Revoked'),
        allowNull: false,
        defaultValue: 'Active',
      },
      superseded_by_decision_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('meeting_decisions', ['meeting_id'], { name: 'idx_md_meeting' });
    await queryInterface.addIndex('meeting_decisions', ['status'], { name: 'idx_md_status' });
  }

  if (!tableSet.has('meeting_action_items')) {
    await queryInterface.createTable('meeting_action_items', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      meeting_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      minutes_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      title: { type: DataTypes.STRING(200), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      assignee_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      due_date: { type: DataTypes.DATEONLY, allowNull: true },
      status: {
        type: DataTypes.ENUM('Open', 'In Progress', 'Completed', 'Cancelled'),
        allowNull: false,
        defaultValue: 'Open',
      },
      linked_task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('meeting_action_items', ['meeting_id'], { name: 'idx_mai_meeting' });
    await queryInterface.addIndex('meeting_action_items', ['linked_task_id'], { name: 'idx_mai_task' });
  }

  // Expand notifications for direct, group, priority, delivery status & deduplication
  const notifCols = await queryInterface.describeTable('notifications');
  if (!notifCols.sender_user_id) {
    await queryInterface.addColumn('notifications', 'sender_user_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!notifCols.notification_type) {
    await queryInterface.addColumn('notifications', 'notification_type', {
      type: DataTypes.ENUM('system', 'direct', 'group', 'announcement', 'meeting'),
      allowNull: false,
      defaultValue: 'system',
    });
  }
  if (!notifCols.priority) {
    await queryInterface.addColumn('notifications', 'priority', {
      type: DataTypes.ENUM('Normal', 'Important', 'Urgent'),
      allowNull: false,
      defaultValue: 'Normal',
    });
  }
  if (!notifCols.delivery_status) {
    await queryInterface.addColumn('notifications', 'delivery_status', {
      type: DataTypes.ENUM('InApp', 'EmailSent', 'EmailFailed'),
      allowNull: false,
      defaultValue: 'InApp',
    });
  }
  if (!notifCols.dedupe_key) {
    await queryInterface.addColumn('notifications', 'dedupe_key', { type: DataTypes.STRING(120), allowNull: true });
  }

  const [notifIdxRows] = await sequelize.query('SHOW INDEX FROM notifications');
  const notifIdxNames = new Set(notifIdxRows.map((r) => r.Key_name));
  if (!notifIdxNames.has('uniq_notification_user_dedupe')) {
    await queryInterface.addIndex('notifications', ['user_id', 'dedupe_key'], {
      unique: true,
      name: 'uniq_notification_user_dedupe',
    });
  }
};

module.exports = {
  name: '012_milestone2_meetings_notifications',
  up,
};
