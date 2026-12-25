const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));
  const now = new Date();

  // 1. Seed 'employee' base role and backfill existing employees
  await sequelize.query(
    `INSERT IGNORE INTO roles (slug, name, description, hierarchy_level, created_at, updated_at)
     VALUES ('employee', 'Employee', 'Standard company employee base role.', 15, :now, :now)`,
    { replacements: { now } }
  );

  const [empRoleRows] = await sequelize.query("SELECT id FROM roles WHERE slug = 'employee' LIMIT 1");
  if (empRoleRows.length) {
    const empRoleId = empRoleRows[0].id;
    await sequelize.query(
      `INSERT IGNORE INTO user_roles (user_id, role_id, assigned_by, created_at, updated_at)
       SELECT e.user_id, :empRoleId, NULL, :now, :now
       FROM employees e
       INNER JOIN users u ON u.id = e.user_id`,
      { replacements: { empRoleId, now } }
    );
  }

  // 2. Expand users status & blocking fields
  await sequelize.query(
    `ALTER TABLE users MODIFY COLUMN status ENUM('active', 'inactive', 'pending', 'blocked') NOT NULL DEFAULT 'active'`
  );
  const userCols = await queryInterface.describeTable('users');
  if (!userCols.previous_status) {
    await queryInterface.addColumn('users', 'previous_status', {
      type: DataTypes.ENUM('active', 'inactive', 'pending'),
      allowNull: true,
    });
  }
  if (!userCols.blocked_reason) {
    await queryInterface.addColumn('users', 'blocked_reason', { type: DataTypes.STRING(255), allowNull: true });
  }
  if (!userCols.blocked_at) {
    await queryInterface.addColumn('users', 'blocked_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!userCols.blocked_by) {
    await queryInterface.addColumn('users', 'blocked_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }

  // 3. Interns & Employees approval fields + safe legacy backfill (preserving users.status)
  const internCols = await queryInterface.describeTable('interns');
  const internHadApproval = Boolean(internCols.approval_status);
  if (!internCols.approval_status) {
    await queryInterface.addColumn('interns', 'approval_status', {
      type: DataTypes.ENUM('pending_approval', 'approved', 'rejected'),
      allowNull: false,
      defaultValue: 'pending_approval',
    });
  }
  if (!internCols.approved_by) {
    await queryInterface.addColumn('interns', 'approved_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!internCols.approved_at) {
    await queryInterface.addColumn('interns', 'approved_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!internCols.rejection_reason) {
    await queryInterface.addColumn('interns', 'rejection_reason', { type: DataTypes.STRING(500), allowNull: true });
  }
  if (!internCols.resubmitted_at) {
    await queryInterface.addColumn('interns', 'resubmitted_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!internHadApproval) {
    await sequelize.query(
      `UPDATE interns SET approval_status = 'approved', approved_at = COALESCE(approved_at, created_at) WHERE id > 0`
    );
  }

  const empCols = await queryInterface.describeTable('employees');
  const empHadApproval = Boolean(empCols.approval_status);
  if (!empCols.approval_status) {
    await queryInterface.addColumn('employees', 'approval_status', {
      type: DataTypes.ENUM('pending_approval', 'approved', 'rejected'),
      allowNull: false,
      defaultValue: 'pending_approval',
    });
  }
  if (!empCols.approved_by) {
    await queryInterface.addColumn('employees', 'approved_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!empCols.approved_at) {
    await queryInterface.addColumn('employees', 'approved_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!empCols.rejection_reason) {
    await queryInterface.addColumn('employees', 'rejection_reason', { type: DataTypes.STRING(500), allowNull: true });
  }
  if (!empCols.resubmitted_at) {
    await queryInterface.addColumn('employees', 'resubmitted_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!empHadApproval) {
    await sequelize.query(
      `UPDATE employees SET approval_status = 'approved', approved_at = COALESCE(approved_at, created_at) WHERE id > 0`
    );
  }

  // 4. Candidate resume & interview fields
  const candCols = await queryInterface.describeTable('candidates');
  if (!candCols.resume_storage_key) {
    await queryInterface.addColumn('candidates', 'resume_storage_key', { type: DataTypes.STRING(120), allowNull: true });
  }
  if (!candCols.resume_file_name) {
    await queryInterface.addColumn('candidates', 'resume_file_name', { type: DataTypes.STRING(255), allowNull: true });
  }
  if (!candCols.resume_mime_type) {
    await queryInterface.addColumn('candidates', 'resume_mime_type', { type: DataTypes.STRING(120), allowNull: true });
  }
  if (!candCols.resume_file_size) {
    await queryInterface.addColumn('candidates', 'resume_file_size', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true });
  }
  if (!candCols.interview_at) {
    await queryInterface.addColumn('candidates', 'interview_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!candCols.interviewer_user_id) {
    await queryInterface.addColumn('candidates', 'interviewer_user_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!candCols.meeting_link) {
    await queryInterface.addColumn('candidates', 'meeting_link', { type: DataTypes.STRING(500), allowNull: true });
  }
  if (!candCols.hr_remarks) {
    await queryInterface.addColumn('candidates', 'hr_remarks', { type: DataTypes.TEXT, allowNull: true });
  }

  // 5. Unified Shifts & User Shift Assignments
  if (!tableSet.has('shifts')) {
    await queryInterface.createTable('shifts', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      start_time: { type: DataTypes.STRING(8), allowNull: false },
      end_time: { type: DataTypes.STRING(8), allowNull: false },
      grace_minutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      working_days: { type: DataTypes.JSON, allowNull: false },
      break_policy_note: { type: DataTypes.STRING(255), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('user_shift_assignments')) {
    await queryInterface.createTable('user_shift_assignments', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      shift_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      previous_shift_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      effective_date: { type: DataTypes.DATEONLY, allowNull: false },
      end_date: { type: DataTypes.DATEONLY, allowNull: true },
      changed_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      reason: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('user_shift_assignments', ['user_id', 'effective_date'], { name: 'idx_usa_user_effective' });
    await queryInterface.addIndex('user_shift_assignments', ['shift_id'], { name: 'idx_usa_shift_id' });
  }

  // 6. Leave requests routing & reversal fields
  await sequelize.query(
    `ALTER TABLE leave_requests MODIFY COLUMN status ENUM('Pending', 'Approved', 'Rejected', 'Cancelled', 'Recorded') NOT NULL DEFAULT 'Pending'`
  );
  const leaveCols = await queryInterface.describeTable('leave_requests');
  if (!leaveCols.assigned_approver_id) {
    await queryInterface.addColumn('leave_requests', 'assigned_approver_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!leaveCols.applicant_role_slug) {
    await queryInterface.addColumn('leave_requests', 'applicant_role_slug', { type: DataTypes.STRING(40), allowNull: true });
  }
  if (!leaveCols.cancelled_at) {
    await queryInterface.addColumn('leave_requests', 'cancelled_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!leaveCols.reversed_by) {
    await queryInterface.addColumn('leave_requests', 'reversed_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!leaveCols.reversal_note) {
    await queryInterface.addColumn('leave_requests', 'reversal_note', { type: DataTypes.STRING(255), allowNull: true });
  }

  // 7. Non-destructive leave attendance reversal + duplicate-safe indexes
  const attCols = await queryInterface.describeTable('attendance_logs');
  if (!attCols.source_leave_request_id) {
    await queryInterface.addColumn('attendance_logs', 'source_leave_request_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!attCols.is_voided) {
    await queryInterface.addColumn('attendance_logs', 'is_voided', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false });
  }
  if (!attCols.reversed_by) {
    await queryInterface.addColumn('attendance_logs', 'reversed_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!attCols.reversed_at) {
    await queryInterface.addColumn('attendance_logs', 'reversed_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!attCols.reversal_reason) {
    await queryInterface.addColumn('attendance_logs', 'reversal_reason', { type: DataTypes.STRING(255), allowNull: true });
  }

  const [attIdxRows] = await sequelize.query('SHOW INDEX FROM attendance_logs');
  const attIdxNames = new Set(attIdxRows.map((r) => r.Key_name));
  if (attIdxNames.has('uniq_attendance_user_date')) {
    await queryInterface.removeIndex('attendance_logs', 'uniq_attendance_user_date');
  }
  if (!attIdxNames.has('idx_attendance_user_date_void')) {
    await queryInterface.addIndex('attendance_logs', ['user_id', 'attendance_date', 'is_voided'], { name: 'idx_attendance_user_date_void' });
  }
  if (!attIdxNames.has('uniq_attendance_leave_date')) {
    await queryInterface.addIndex('attendance_logs', ['source_leave_request_id', 'attendance_date'], {
      unique: true,
      name: 'uniq_attendance_leave_date',
    });
  }

  // 8. Leave-attendance conflicts table
  if (!tableSet.has('leave_attendance_conflicts')) {
    await queryInterface.createTable('leave_attendance_conflicts', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      leave_request_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      conflict_date: { type: DataTypes.DATEONLY, allowNull: false },
      existing_attendance_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      existing_status: { type: DataTypes.STRING(40), allowNull: false },
      resolution_status: { type: DataTypes.ENUM('Pending', 'Resolved', 'Ignored'), allowNull: false, defaultValue: 'Pending' },
      resolved_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      resolved_at: { type: DataTypes.DATE, allowNull: true },
      resolution_note: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('leave_attendance_conflicts', ['leave_request_id', 'conflict_date'], {
      unique: true,
      name: 'uniq_leave_conflict_date',
    });
  }

  // 9. Transactional Task Reassignments
  if (!tableSet.has('task_reassignments')) {
    await queryInterface.createTable('task_reassignments', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      from_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      to_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      reassigned_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      leave_request_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      reason: { type: DataTypes.STRING(255), allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('task_reassignments', ['task_id'], { name: 'idx_task_reassignments_task' });
    await queryInterface.addIndex('task_reassignments', ['leave_request_id'], { name: 'idx_task_reassignments_leave' });
  }
};

module.exports = {
  name: '010_milestone1_governance_shifts_leave',
  up,
};
