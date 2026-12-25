const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('clients')) {
    await queryInterface.createTable('clients', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      client_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      company_name: { type: DataTypes.STRING(160), allowNull: false },
      contact_name: { type: DataTypes.STRING(120), allowNull: false },
      contact_email: { type: DataTypes.STRING(254), allowNull: true },
      contact_phone: { type: DataTypes.STRING(32), allowNull: true },
      industry: { type: DataTypes.STRING(100), allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.ENUM('active', 'inactive'), allowNull: false, defaultValue: 'active' },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('teams')) {
    await queryInterface.createTable('teams', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      team_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      department_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      project_manager_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      team_lead_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      mentor_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      capacity: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 10 },
      status: { type: DataTypes.ENUM('active', 'archived'), allowNull: false, defaultValue: 'active' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('teams', ['department_id'], { name: 'idx_teams_department_id' });
  }

  if (!tableSet.has('team_members')) {
    await queryInterface.createTable('team_members', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      team_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      member_role: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'member' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('team_members', ['team_id', 'user_id'], { unique: true, name: 'uniq_team_members_team_user' });
  }

  if (!tableSet.has('projects')) {
    await queryInterface.createTable('projects', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(160), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      objective: { type: DataTypes.STRING(255), allowNull: true },
      category: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Web Development' },
      project_scope: { type: DataTypes.ENUM('Internal', 'Client'), allowNull: false, defaultValue: 'Internal' },
      client_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      team_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      project_manager_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      team_lead_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      tech_stack: { type: DataTypes.STRING(255), allowNull: true },
      github_url: { type: DataTypes.STRING(255), allowNull: true },
      budget_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      start_date: { type: DataTypes.DATEONLY, allowNull: true },
      target_date: { type: DataTypes.DATEONLY, allowNull: true },
      status: {
        type: DataTypes.ENUM('Planning', 'Not Started', 'In Progress', 'On Hold', 'Under Review', 'Completed', 'Cancelled'),
        allowNull: false,
        defaultValue: 'Planning',
      },
      progress_percent: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('projects', ['status'], { name: 'idx_projects_status' });
    await queryInterface.addIndex('projects', ['client_id'], { name: 'idx_projects_client_id' });
    await queryInterface.addIndex('projects', ['team_id'], { name: 'idx_projects_team_id' });
  }

  if (!tableSet.has('project_members')) {
    await queryInterface.createTable('project_members', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      role_in_project: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Contributor' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_members', ['project_id', 'user_id'], { unique: true, name: 'uniq_project_members_proj_user' });
  }

  if (!tableSet.has('project_milestones')) {
    await queryInterface.createTable('project_milestones', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      title: { type: DataTypes.STRING(160), allowNull: false },
      description: { type: DataTypes.STRING(500), allowNull: true },
      due_date: { type: DataTypes.DATEONLY, allowNull: true },
      status: { type: DataTypes.ENUM('Pending', 'In Progress', 'Completed', 'Delayed'), allowNull: false, defaultValue: 'Pending' },
      completed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_milestones', ['project_id'], { name: 'idx_milestones_project_id' });
  }

  if (!tableSet.has('project_comments')) {
    await queryInterface.createTable('project_comments', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      author_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_comments', ['project_id', 'created_at'], { name: 'idx_project_comments_proj_created' });
  }
};

module.exports = {
  name: '004_phase4_projects_clients_teams',
  up,
};
