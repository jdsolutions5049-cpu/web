const up = async (queryInterface, sequelize) => {
  // 1. Preflight check: fail safely if duplicate active attendance records exist
  const [duplicates] = await sequelize.query(
    `SELECT user_id, attendance_date, COUNT(*) AS cnt,
            GROUP_CONCAT(id ORDER BY id) AS ids,
            GROUP_CONCAT(status ORDER BY id) AS statuses
     FROM attendance_logs
     WHERE is_voided = 0
     GROUP BY user_id, attendance_date
     HAVING COUNT(*) > 1`
  );

  if (duplicates.length > 0) {
    const summary = duplicates
      .map((d) => `user_id=${d.user_id}, date=${d.attendance_date}, ids=[${d.ids}], statuses=[${d.statuses}]`)
      .join('; ');
    throw new Error(`Cannot create unique active attendance index; unresolved duplicate active records found: ${summary}`);
  }

  // 2. Add STORED generated column + UNIQUE index enforcing at most 1 active row per (user_id, attendance_date)
  const attCols = await queryInterface.describeTable('attendance_logs');
  if (!attCols.active_user_date) {
    await sequelize.query(
      `ALTER TABLE attendance_logs
       ADD COLUMN active_user_date VARCHAR(40)
       GENERATED ALWAYS AS (IF(is_voided = 0, CONCAT(user_id, ':', attendance_date), NULL)) STORED`
    );
  }

  const [attIdxRows] = await sequelize.query('SHOW INDEX FROM attendance_logs');
  const attIdxNames = new Set(attIdxRows.map((r) => r.Key_name));
  if (!attIdxNames.has('uniq_attendance_active_user_date')) {
    await sequelize.query(
      `ALTER TABLE attendance_logs
       ADD UNIQUE INDEX uniq_attendance_active_user_date (active_user_date)`
    );
  }

  // 3. Support missing-shift configuration conflicts in leave_attendance_conflicts
  const conflictCols = await queryInterface.describeTable('leave_attendance_conflicts');
  if (!conflictCols.conflict_type) {
    await sequelize.query(
      `ALTER TABLE leave_attendance_conflicts
       ADD COLUMN conflict_type ENUM('existing_attendance', 'missing_shift') NOT NULL DEFAULT 'existing_attendance' AFTER conflict_date`
    );
  }
  await sequelize.query(
    `ALTER TABLE leave_attendance_conflicts
     MODIFY COLUMN existing_attendance_id BIGINT UNSIGNED NULL`
  );
};

module.exports = {
  name: '011_milestone1_attendance_integrity',
  up,
};
