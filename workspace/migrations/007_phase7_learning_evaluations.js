const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('learning_resources')) {
    await queryInterface.createTable('learning_resources', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      title: { type: DataTypes.STRING(180), allowNull: false },
      category: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Coding Guidelines' },
      domain_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      resource_type: {
        type: DataTypes.ENUM('Course', 'PDF Notes', 'Video Link', 'Documentation', 'Assignment', 'Quiz', 'Guideline'),
        allowNull: false,
        defaultValue: 'Documentation',
      },
      url: { type: DataTypes.STRING(500), allowNull: true },
      summary: { type: DataTypes.TEXT, allowNull: true },
      is_mandatory: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('learning_resources', ['category'], { name: 'idx_learning_category' });
  }

  if (!tableSet.has('learning_progress')) {
    await queryInterface.createTable('learning_progress', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      resource_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      status: { type: DataTypes.ENUM('Not Started', 'In Progress', 'Completed'), allowNull: false, defaultValue: 'In Progress' },
      completed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('learning_progress', ['user_id', 'resource_id'], { unique: true, name: 'uniq_learning_user_resource' });
  }

  if (!tableSet.has('evaluation_rubrics')) {
    await queryInterface.createTable('evaluation_rubrics', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      task_completion_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 25 },
      technical_skills_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 25 },
      code_quality_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 15 },
      problem_solving_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 10 },
      communication_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 10 },
      teamwork_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 10 },
      attendance_weight: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 5 },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      updated_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  const [rubricCount] = await sequelize.query('SELECT COUNT(*) AS cnt FROM evaluation_rubrics');
  if (Number(rubricCount[0].cnt) === 0) {
    const now = new Date();
    await sequelize.query(
      `INSERT INTO evaluation_rubrics
       (name, task_completion_weight, technical_skills_weight, code_quality_weight, problem_solving_weight, communication_weight, teamwork_weight, attendance_weight, is_active, created_at, updated_at)
       VALUES ('Standard JD WorkSpace Rubric', 25, 25, 15, 10, 10, 10, 5, true, :now, :now)`,
      { replacements: { now } }
    );
  }

  if (!tableSet.has('evaluations')) {
    await queryInterface.createTable('evaluations', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      evaluatee_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      evaluator_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      rubric_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      review_period: { type: DataTypes.STRING(60), allowNull: false },
      task_completion_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      technical_skills_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      code_quality_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      problem_solving_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      communication_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      teamwork_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      attendance_score: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false },
      weighted_total: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
      strengths: { type: DataTypes.TEXT, allowNull: true },
      improvement_plan: { type: DataTypes.TEXT, allowNull: true },
      feedback: { type: DataTypes.TEXT, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('evaluations', ['evaluatee_user_id'], { name: 'idx_evaluations_evaluatee' });
  }
};

module.exports = {
  name: '007_phase7_learning_evaluations',
  up,
};
