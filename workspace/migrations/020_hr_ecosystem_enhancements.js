const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  // 1. Projects: canonical department_id for Department-based PM member filtering
  const projectCols = await queryInterface.describeTable('projects');
  if (!projectCols.department_id) {
    await queryInterface.addColumn('projects', 'department_id', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await queryInterface.addIndex('projects', ['department_id'], { name: 'idx_projects_department_id' });
  }

  // 2. Employees: canonical position_title and designation_id
  const empCols = await queryInterface.describeTable('employees');
  if (!empCols.position_title) {
    await queryInterface.addColumn('employees', 'position_title', {
      type: DataTypes.STRING(120),
      allowNull: true,
    });
  }
  if (!empCols.designation_id) {
    await queryInterface.addColumn('employees', 'designation_id', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await queryInterface.addIndex('employees', ['designation_id'], { name: 'idx_employees_designation_id' });
  }

  // 3. Interns: canonical position_title, designation_id, termination metadata, and reminder idempotency timestamps
  const internCols = await queryInterface.describeTable('interns');
  if (!internCols.position_title) {
    await queryInterface.addColumn('interns', 'position_title', {
      type: DataTypes.STRING(120),
      allowNull: true,
    });
  }
  if (!internCols.designation_id) {
    await queryInterface.addColumn('interns', 'designation_id', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
  }
  if (!internCols.termination_date) {
    await queryInterface.addColumn('interns', 'termination_date', {
      type: DataTypes.DATEONLY,
      allowNull: true,
    });
  }
  if (!internCols.termination_reason) {
    await queryInterface.addColumn('interns', 'termination_reason', {
      type: DataTypes.STRING(500),
      allowNull: true,
    });
  }
  if (!internCols.reminder_15d_sent_at) {
    await queryInterface.addColumn('interns', 'reminder_15d_sent_at', {
      type: DataTypes.DATE,
      allowNull: true,
    });
  }
  if (!internCols.reminder_7d_sent_at) {
    await queryInterface.addColumn('interns', 'reminder_7d_sent_at', {
      type: DataTypes.DATE,
      allowNull: true,
    });
  }
  if (!internCols.reminder_end_sent_at) {
    await queryInterface.addColumn('interns', 'reminder_end_sent_at', {
      type: DataTypes.DATE,
      allowNull: true,
    });
  }

  // 4. Candidates: structured profile fields and employee conversion reference
  const candCols = await queryInterface.describeTable('candidates');
  if (!candCols.department_id) {
    await queryInterface.addColumn('candidates', 'department_id', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await queryInterface.addIndex('candidates', ['department_id'], { name: 'idx_candidates_department_id' });
  }
  if (!candCols.position_title) {
    await queryInterface.addColumn('candidates', 'position_title', {
      type: DataTypes.STRING(120),
      allowNull: true,
    });
  }
  if (!candCols.skills) {
    await queryInterface.addColumn('candidates', 'skills', {
      type: DataTypes.TEXT,
      allowNull: true,
    });
  }
  if (!candCols.education) {
    await queryInterface.addColumn('candidates', 'education', {
      type: DataTypes.STRING(255),
      allowNull: true,
    });
  }
  if (!candCols.experience_summary) {
    await queryInterface.addColumn('candidates', 'experience_summary', {
      type: DataTypes.STRING(255),
      allowNull: true,
    });
  }
  if (!candCols.application_source) {
    await queryInterface.addColumn('candidates', 'application_source', {
      type: DataTypes.STRING(80),
      allowNull: true,
    });
  }
  if (!candCols.converted_employee_id) {
    await queryInterface.addColumn('candidates', 'converted_employee_id', {
      type: DataTypes.BIGINT.UNSIGNED,
      allowNull: true,
    });
  }

  // 5. Candidate Interview Rounds History
  if (!tableSet.has('candidate_interviews')) {
    await queryInterface.createTable('candidate_interviews', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      candidate_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
      },
      round_type: {
        type: DataTypes.ENUM('Screening', 'Aptitude Test', 'Technical Interview', 'HR Interview', 'Final Review'),
        allowNull: false,
        defaultValue: 'Technical Interview',
      },
      interview_at: { type: DataTypes.DATE, allowNull: true },
      interviewer_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: {
        type: DataTypes.ENUM('Scheduled', 'Completed', 'Cancelled', 'No Show'),
        allowNull: false,
        defaultValue: 'Scheduled',
      },
      feedback: { type: DataTypes.TEXT, allowNull: true },
      score: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
      meeting_link: { type: DataTypes.STRING(500), allowNull: true },
      decision: {
        type: DataTypes.ENUM('Pending', 'Passed', 'Hold', 'Rejected'),
        allowNull: false,
        defaultValue: 'Pending',
      },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    });
    await queryInterface.addIndex('candidate_interviews', ['candidate_id'], { name: 'idx_candidate_interviews_cand' });
  }

  // 6. Intern Lifecycle Events (extensions, terminations, mentor assignments/reassignments)
  if (!tableSet.has('intern_lifecycle_events')) {
    await queryInterface.createTable('intern_lifecycle_events', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      intern_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
      },
      event_type: {
        type: DataTypes.ENUM('extension', 'termination', 'mentor_assigned', 'mentor_reassigned'),
        allowNull: false,
      },
      previous_end_date: { type: DataTypes.DATEONLY, allowNull: true },
      new_end_date: { type: DataTypes.DATEONLY, allowNull: true },
      previous_mentor_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      new_mentor_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      reason: { type: DataTypes.STRING(500), allowNull: true },
      actor_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    });
    await queryInterface.addIndex('intern_lifecycle_events', ['intern_id', 'event_type'], { name: 'idx_intern_lifecycle_intern_type' });
  }
};

const down = async (queryInterface) => {
  await queryInterface.dropTable('intern_lifecycle_events').catch(() => {});
  await queryInterface.dropTable('candidate_interviews').catch(() => {});
};

module.exports = { name: '020_hr_ecosystem_enhancements', up, down };
