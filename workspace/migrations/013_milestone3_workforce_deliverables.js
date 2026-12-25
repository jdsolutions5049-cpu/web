const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  // 1. Expand attendance_logs for Office/WFH/Hybrid/Flexible modes, breaks & missed-checkout detection
  await sequelize.query(
    `ALTER TABLE attendance_logs MODIFY COLUMN mode ENUM('Online', 'Offline', 'Office', 'Work From Home', 'Hybrid', 'Approved Flexible Work') NOT NULL DEFAULT 'Office'`
  );
  const attCols = await queryInterface.describeTable('attendance_logs');
  if (!attCols.total_break_minutes) {
    await queryInterface.addColumn('attendance_logs', 'total_break_minutes', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 });
  }
  if (!attCols.net_working_hours) {
    await queryInterface.addColumn('attendance_logs', 'net_working_hours', { type: DataTypes.DECIMAL(5, 2), allowNull: true });
  }
  if (!attCols.is_missed_checkout) {
    await queryInterface.addColumn('attendance_logs', 'is_missed_checkout', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false });
  }

  // 2. Multiple breaks per attendance record
  if (!tableSet.has('attendance_breaks')) {
    await queryInterface.createTable('attendance_breaks', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      attendance_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      break_start_at: { type: DataTypes.DATE, allowNull: false },
      break_end_at: { type: DataTypes.DATE, allowNull: true },
      duration_minutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      break_note: { type: DataTypes.STRING(255), allowNull: true },
      corrected_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      correction_note: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('attendance_breaks', ['attendance_id'], { name: 'idx_ab_attendance' });
    await queryInterface.addIndex('attendance_breaks', ['user_id', 'break_end_at'], { name: 'idx_ab_user_open' });
  }

  // 3. Expand daily_reports for remote work plans, blockers & availability
  const drCols = await queryInterface.describeTable('daily_reports');
  if (!drCols.work_mode) {
    await queryInterface.addColumn('daily_reports', 'work_mode', {
      type: DataTypes.ENUM('Office', 'Work From Home', 'Hybrid', 'Approved Flexible Work'),
      allowNull: false,
      defaultValue: 'Office',
    });
  }
  if (!drCols.morning_plan) {
    await queryInterface.addColumn('daily_reports', 'morning_plan', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!drCols.availability_status) {
    await queryInterface.addColumn('daily_reports', 'availability_status', {
      type: DataTypes.ENUM('Available', 'In Focus', 'On Break', 'On Leave', 'Offline'),
      allowNull: false,
      defaultValue: 'Available',
    });
  }

  // 4. Task Time Logs with approval & correction lock
  if (!tableSet.has('task_time_logs')) {
    await queryInterface.createTable('task_time_logs', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      log_date: { type: DataTypes.DATEONLY, allowNull: false },
      duration_minutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      work_note: { type: DataTypes.STRING(500), allowNull: false },
      status: {
        type: DataTypes.ENUM('Logged', 'Approved', 'Revision Required', 'Corrected'),
        allowNull: false,
        defaultValue: 'Logged',
      },
      approved_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      approved_at: { type: DataTypes.DATE, allowNull: true },
      correction_note: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('task_time_logs', ['user_id', 'log_date'], { name: 'idx_ttl_user_date' });
    await queryInterface.addIndex('task_time_logs', ['task_id'], { name: 'idx_ttl_task' });
    await queryInterface.addIndex('task_time_logs', ['project_id'], { name: 'idx_ttl_project' });
  }

  // 5. Project Deliverables (separate from Candidate resumes)
  if (!tableSet.has('project_deliverables')) {
    await queryInterface.createTable('project_deliverables', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      submitted_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      title: { type: DataTypes.STRING(180), allowNull: false },
      deliverable_type: {
        type: DataTypes.ENUM('PDF', 'PPT', 'ZIP', 'Source Archive', 'Screenshot', 'Project Report', 'GitHub Link', 'Figma Link', 'Demo Video', 'Deployment Link'),
        allowNull: false,
      },
      external_url: { type: DataTypes.STRING(500), allowNull: true },
      file_name: { type: DataTypes.STRING(255), allowNull: true },
      storage_key: { type: DataTypes.STRING(120), allowNull: true },
      mime_type: { type: DataTypes.STRING(120), allowNull: true },
      file_size: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: {
        type: DataTypes.ENUM('Submitted', 'Under Review', 'Approved', 'Revision Required'),
        allowNull: false,
        defaultValue: 'Submitted',
      },
      reviewed_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      review_note: { type: DataTypes.STRING(500), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_deliverables', ['project_id'], { name: 'idx_pd_project' });
    await queryInterface.addIndex('project_deliverables', ['submitted_by'], { name: 'idx_pd_user' });
  }
};

module.exports = {
  name: '013_milestone3_workforce_deliverables',
  up,
};
