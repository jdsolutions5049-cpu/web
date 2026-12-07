const { DataTypes } = require('sequelize');

const ROLES = [
  { slug: 'super_admin', name: 'Super Admin', description: 'Full platform governance, security, and system administration.', hierarchy_level: 100 },
  { slug: 'hr', name: 'HR', description: 'People operations, onboarding, and user lifecycle management.', hierarchy_level: 80 },
  { slug: 'project_manager', name: 'Project Manager', description: 'Project planning, delivery tracking, and team allocation.', hierarchy_level: 60 },
  { slug: 'team_lead', name: 'Team Lead', description: 'Sprint execution, code/task review, and squad coordination.', hierarchy_level: 40 },
  { slug: 'mentor', name: 'Mentor', description: 'Technical guidance, feedback, and intern progress reviews.', hierarchy_level: 20 },
  { slug: 'intern', name: 'Intern', description: 'Assigned tasks, daily updates, and mentored learning.', hierarchy_level: 10 },
];

const up = async (queryInterface, sequelize) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('users')) {
    await queryInterface.createTable('users', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      username: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
      full_name: { type: DataTypes.STRING(120), allowNull: false },
      password_hash: { type: DataTypes.STRING(255), allowNull: false },
      status: { type: DataTypes.ENUM('active', 'inactive', 'pending'), allowNull: false, defaultValue: 'active' },
      last_login_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('roles')) {
    await queryInterface.createTable('roles', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      slug: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(60), allowNull: false },
      description: { type: DataTypes.STRING(255), allowNull: true },
      hierarchy_level: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  const now = new Date();
  for (const role of ROLES) {
    await sequelize.query(
      `INSERT IGNORE INTO roles (slug, name, description, hierarchy_level, created_at, updated_at)
       VALUES (:slug, :name, :description, :hierarchy_level, :now, :now)`,
      { replacements: { ...role, now } }
    );
  }

  if (!tableSet.has('user_roles')) {
    await queryInterface.createTable('user_roles', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
      },
      role_id: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
      },
      assigned_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('user_roles', ['user_id', 'role_id'], { unique: true, name: 'uniq_user_roles_user_role' });
  }

  if (!tableSet.has('workspace_sessions')) {
    await queryInterface.createTable('workspace_sessions', {
      sid_hash: { type: DataTypes.CHAR(64), primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      data: { type: DataTypes.TEXT('medium'), allowNull: false },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('workspace_sessions', ['expires_at'], { name: 'idx_workspace_sessions_expires_at' });
    await queryInterface.addIndex('workspace_sessions', ['user_id'], { name: 'idx_workspace_sessions_user_id' });
  }

  if (!tableSet.has('login_history')) {
    await queryInterface.createTable('login_history', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
      },
      identifier: { type: DataTypes.STRING(254), allowNull: false },
      success: { type: DataTypes.BOOLEAN, allowNull: false },
      failure_reason: { type: DataTypes.STRING(100), allowNull: true },
      ip_address: { type: DataTypes.STRING(64), allowNull: true },
      user_agent: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('login_history', ['user_id', 'created_at'], { name: 'idx_login_history_user_created' });
  }

  if (!tableSet.has('audit_logs')) {
    await queryInterface.createTable('audit_logs', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      actor_user_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
      },
      action: { type: DataTypes.STRING(80), allowNull: false },
      target_type: { type: DataTypes.STRING(60), allowNull: true },
      target_id: { type: DataTypes.STRING(64), allowNull: true },
      details: { type: DataTypes.JSON, allowNull: true },
      ip_address: { type: DataTypes.STRING(64), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('audit_logs', ['action', 'created_at'], { name: 'idx_audit_logs_action_created' });
  }
};

module.exports = {
  name: '001_phase2a_auth_rbac',
  up,
};
