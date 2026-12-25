const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('system_settings')) {
    await queryInterface.createTable('system_settings', {
      setting_key: { type: DataTypes.STRING(80), primaryKey: true },
      setting_value: { type: DataTypes.STRING(255), allowNull: false },
      description: { type: DataTypes.STRING(255), allowNull: true },
      updated_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  await sequelize.query(
    `INSERT IGNORE INTO system_settings (setting_key, setting_value, description, updated_at)
     VALUES ('min_attendance_percent', '75', 'Minimum required attendance percentage threshold', :now)`,
    { replacements: { now: new Date() } }
  );

  if (!tableSet.has('holidays')) {
    await queryInterface.createTable('holidays', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      holiday_date: { type: DataTypes.DATEONLY, allowNull: false, unique: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      description: { type: DataTypes.STRING(255), allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('attendance_logs')) {
    await queryInterface.createTable('attendance_logs', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      attendance_date: { type: DataTypes.DATEONLY, allowNull: false },
      check_in_at: { type: DataTypes.DATE, allowNull: true },
      check_out_at: { type: DataTypes.DATE, allowNull: true },
      working_hours: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      mode: { type: DataTypes.ENUM('Online', 'Offline'), allowNull: false, defaultValue: 'Offline' },
      status: { type: DataTypes.ENUM('Present', 'Late', 'Half Day', 'Absent', 'On Leave'), allowNull: false, defaultValue: 'Present' },
      is_late: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      corrected_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      correction_note: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('attendance_logs', ['user_id', 'attendance_date'], { unique: true, name: 'uniq_attendance_user_date' });
    await queryInterface.addIndex('attendance_logs', ['attendance_date'], { name: 'idx_attendance_date' });
  }

  if (!tableSet.has('leave_requests')) {
    await queryInterface.createTable('leave_requests', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      leave_type: { type: DataTypes.ENUM('Casual', 'Sick', 'Academic', 'Emergency', 'Unpaid'), allowNull: false, defaultValue: 'Casual' },
      start_date: { type: DataTypes.DATEONLY, allowNull: false },
      end_date: { type: DataTypes.DATEONLY, allowNull: false },
      total_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      reason: { type: DataTypes.TEXT, allowNull: false },
      status: { type: DataTypes.ENUM('Pending', 'Approved', 'Rejected', 'Cancelled'), allowNull: false, defaultValue: 'Pending' },
      reviewed_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      review_note: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('leave_requests', ['user_id', 'status'], { name: 'idx_leave_user_status' });
  }

  if (!tableSet.has('daily_reports')) {
    await queryInterface.createTable('daily_reports', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      report_date: { type: DataTypes.DATEONLY, allowNull: false },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      completed_yesterday: { type: DataTypes.TEXT, allowNull: false },
      working_today: { type: DataTypes.TEXT, allowNull: false },
      blockers: { type: DataTypes.TEXT, allowNull: true },
      hours_spent: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      pending_activities: { type: DataTypes.TEXT, allowNull: true },
      reviewer_comment: { type: DataTypes.TEXT, allowNull: true },
      reviewed_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('daily_reports', ['user_id', 'report_date'], { unique: true, name: 'uniq_daily_report_user_date' });
  }
};

module.exports = {
  name: '006_phase6_attendance_leave_reports',
  up,
};
