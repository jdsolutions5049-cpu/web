const { DataTypes } = require('sequelize');

const INITIAL_DOMAINS = [
  ['Data Analysis', 'IT'],
  ['Data Science', 'IT'],
  ['Artificial Intelligence', 'IT'],
  ['Machine Learning', 'IT'],
  ['Web Development', 'IT'],
  ['Software Development', 'IT'],
  ['Software Testing', 'IT'],
  ['Cloud Computing', 'IT'],
  ['Java Development', 'IT'],
  ['Python Development', 'IT'],
  ['Full Stack Development', 'IT'],
  ['Database Management', 'IT'],
  ['Other IT Domains', 'IT'],
  ['AutoCAD', 'Mechanical'],
  ['SolidWorks', 'Mechanical'],
  ['CATIA', 'Mechanical'],
];

const up = async (queryInterface, sequelize) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  // Add first-login password change & profile columns to users safely
  const usersCols = await queryInterface.describeTable('users');
  if (!usersCols.phone) {
    await queryInterface.addColumn('users', 'phone', { type: DataTypes.STRING(32), allowNull: true });
  }
  if (!usersCols.must_change_password) {
    await queryInterface.addColumn('users', 'must_change_password', { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false });
  }
  if (!usersCols.temp_password_expires_at) {
    await queryInterface.addColumn('users', 'temp_password_expires_at', { type: DataTypes.DATE, allowNull: true });
  }

  if (!tableSet.has('sequences')) {
    await queryInterface.createTable('sequences', {
      seq_key: { type: DataTypes.STRING(64), primaryKey: true },
      current_value: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('domains')) {
    await queryInterface.createTable('domains', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
      category: { type: DataTypes.ENUM('IT', 'Mechanical', 'Other'), allowNull: false, defaultValue: 'IT' },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  const now = new Date();
  for (const [name, category] of INITIAL_DOMAINS) {
    await sequelize.query(
      `INSERT IGNORE INTO domains (name, category, is_active, created_at, updated_at)
       VALUES (:name, :category, true, :now, :now)`,
      { replacements: { name, category, now } }
    );
  }

  if (!tableSet.has('batches')) {
    await queryInterface.createTable('batches', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      batch_code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      domain_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      mode: { type: DataTypes.ENUM('Online', 'Offline', 'Hybrid'), allowNull: false, defaultValue: 'Offline' },
      start_date: { type: DataTypes.DATEONLY, allowNull: false },
      end_date: { type: DataTypes.DATEONLY, allowNull: false },
      duration_label: { type: DataTypes.STRING(60), allowNull: true },
      hr_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: { type: DataTypes.ENUM('upcoming', 'active', 'completed', 'archived'), allowNull: false, defaultValue: 'upcoming' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('batches', ['status', 'start_date'], { name: 'idx_batches_status_start' });
  }

  if (!tableSet.has('candidates')) {
    await queryInterface.createTable('candidates', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      full_name: { type: DataTypes.STRING(120), allowNull: false },
      email: { type: DataTypes.STRING(254), allowNull: false },
      phone: { type: DataTypes.STRING(32), allowNull: false },
      college: { type: DataTypes.STRING(160), allowNull: true },
      degree: { type: DataTypes.STRING(100), allowNull: true },
      branch: { type: DataTypes.STRING(100), allowNull: true },
      academic_year: { type: DataTypes.STRING(40), allowNull: true },
      city: { type: DataTypes.STRING(100), allowNull: true },
      applied_role: { type: DataTypes.ENUM('intern', 'employee'), allowNull: false, defaultValue: 'intern' },
      domain_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      resume_path: { type: DataTypes.STRING(255), allowNull: true },
      status: {
        type: DataTypes.ENUM(
          'Applied',
          'Under Review',
          'Aptitude Test',
          'Technical Interview',
          'HR Interview',
          'Selected',
          'Rejected',
          'Waitlisted',
          'Joining Confirmed'
        ),
        allowNull: false,
        defaultValue: 'Applied',
      },
      aptitude_status: { type: DataTypes.STRING(60), allowNull: true },
      interview_feedback: { type: DataTypes.TEXT, allowNull: true },
      converted_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('candidates', ['email'], { name: 'idx_candidates_email' });
    await queryInterface.addIndex('candidates', ['status'], { name: 'idx_candidates_status' });
  }

  if (!tableSet.has('interns')) {
    await queryInterface.createTable('interns', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true },
      intern_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      candidate_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      batch_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      domain_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      mentor_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      phone: { type: DataTypes.STRING(32), allowNull: false },
      college: { type: DataTypes.STRING(160), allowNull: true },
      degree: { type: DataTypes.STRING(100), allowNull: true },
      branch: { type: DataTypes.STRING(100), allowNull: true },
      academic_year: { type: DataTypes.STRING(40), allowNull: true },
      city: { type: DataTypes.STRING(100), allowNull: true },
      mode: { type: DataTypes.ENUM('Online', 'Offline', 'Hybrid'), allowNull: false, defaultValue: 'Offline' },
      duration_label: { type: DataTypes.STRING(60), allowNull: true },
      joining_date: { type: DataTypes.DATEONLY, allowNull: false },
      end_date: { type: DataTypes.DATEONLY, allowNull: true },
      completion_status: {
        type: DataTypes.ENUM('onboarding', 'active', 'completed', 'dropped', 'converted'),
        allowNull: false,
        defaultValue: 'onboarding',
      },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('interns', ['batch_id'], { name: 'idx_interns_batch_id' });
    await queryInterface.addIndex('interns', ['mentor_user_id'], { name: 'idx_interns_mentor_id' });
  }

  if (!tableSet.has('employees')) {
    await queryInterface.createTable('employees', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true },
      employee_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      candidate_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      converted_from_intern_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      department_name: { type: DataTypes.STRING(100), allowNull: true },
      designation: { type: DataTypes.STRING(100), allowNull: false },
      reporting_manager_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      employment_type: {
        type: DataTypes.ENUM('Full-Time', 'Part-Time', 'Contract', 'Probation'),
        allowNull: false,
        defaultValue: 'Full-Time',
      },
      phone: { type: DataTypes.STRING(32), allowNull: true },
      joining_date: { type: DataTypes.DATEONLY, allowNull: false },
      exit_date: { type: DataTypes.DATEONLY, allowNull: true },
      employment_status: {
        type: DataTypes.ENUM('active', 'on_leave', 'resigned', 'terminated'),
        allowNull: false,
        defaultValue: 'active',
      },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('email_delivery_logs')) {
    await queryInterface.createTable('email_delivery_logs', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      recipient_email: { type: DataTypes.STRING(254), allowNull: false },
      recipient_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      template_key: { type: DataTypes.STRING(60), allowNull: false },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      status: { type: DataTypes.ENUM('sent', 'failed', 'skipped'), allowNull: false },
      error_message: { type: DataTypes.STRING(255), allowNull: true },
      sent_at: { type: DataTypes.DATE, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('email_delivery_logs', ['recipient_user_id'], { name: 'idx_email_logs_recipient' });
  }
};

module.exports = {
  name: '002_phase2b_intern_employee_onboarding',
  up,
};
