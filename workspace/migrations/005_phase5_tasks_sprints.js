const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('sprints')) {
    await queryInterface.createTable('sprints', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      sprint_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      goal: { type: DataTypes.STRING(500), allowNull: true },
      start_date: { type: DataTypes.DATEONLY, allowNull: false },
      end_date: { type: DataTypes.DATEONLY, allowNull: false },
      status: { type: DataTypes.ENUM('Planned', 'Active', 'Completed'), allowNull: false, defaultValue: 'Planned' },
      retrospective_notes: { type: DataTypes.TEXT, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('sprints', ['project_id', 'status'], { name: 'idx_sprints_project_status' });
  }

  if (!tableSet.has('tasks')) {
    await queryInterface.createTable('tasks', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      task_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      title: { type: DataTypes.STRING(180), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      team_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      sprint_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      assignee_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      reviewer_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      priority: { type: DataTypes.ENUM('Low', 'Medium', 'High', 'Critical'), allowNull: false, defaultValue: 'Medium' },
      status: {
        type: DataTypes.ENUM(
          'Backlog',
          'To Do',
          'In Progress',
          'Under Review',
          'Revision Required',
          'Approved',
          'Completed',
          'Blocked'
        ),
        allowNull: false,
        defaultValue: 'To Do',
      },
      start_date: { type: DataTypes.DATEONLY, allowNull: true },
      due_date: { type: DataTypes.DATEONLY, allowNull: true },
      estimated_hours: { type: DataTypes.DECIMAL(6, 2), allowNull: true },
      submission_url: { type: DataTypes.STRING(500), allowNull: true },
      github_repo_url: { type: DataTypes.STRING(500), allowNull: true },
      pr_url: { type: DataTypes.STRING(500), allowNull: true },
      review_feedback: { type: DataTypes.TEXT, allowNull: true },
      approved_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      approved_at: { type: DataTypes.DATE, allowNull: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('tasks', ['project_id', 'status'], { name: 'idx_tasks_project_status' });
    await queryInterface.addIndex('tasks', ['assignee_user_id', 'status'], { name: 'idx_tasks_assignee_status' });
    await queryInterface.addIndex('tasks', ['sprint_id'], { name: 'idx_tasks_sprint_id' });
  }

  if (!tableSet.has('task_checklists')) {
    await queryInterface.createTable('task_checklists', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      label: { type: DataTypes.STRING(200), allowNull: false },
      is_completed: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('task_checklists', ['task_id'], { name: 'idx_task_checklists_task_id' });
  }

  if (!tableSet.has('task_comments')) {
    await queryInterface.createTable('task_comments', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      author_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('task_comments', ['task_id', 'created_at'], { name: 'idx_task_comments_task_created' });
  }
};

module.exports = {
  name: '005_phase5_tasks_sprints',
  up,
};
