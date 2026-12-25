const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  // 1. Teams: scope project teams to a project with Primary Team Lead appointment metadata
  const teamCols = await queryInterface.describeTable('teams');
  if (!teamCols.project_id) {
    await queryInterface.addColumn('teams', 'project_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
    await queryInterface.addIndex('teams', ['project_id'], { name: 'idx_teams_project' });
  }
  if (!teamCols.description) {
    await queryInterface.addColumn('teams', 'description', { type: DataTypes.STRING(500), allowNull: true });
  }
  if (!teamCols.appointed_by) {
    await queryInterface.addColumn('teams', 'appointed_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!teamCols.appointed_at) {
    await queryInterface.addColumn('teams', 'appointed_at', { type: DataTypes.DATE, allowNull: true });
  }

  // 2. Tasks: PM authoritative assignment fields (instructions, acceptance criteria, dependencies, responsible team lead, blocked reason)
  const taskCols = await queryInterface.describeTable('tasks');
  if (!taskCols.instructions) {
    await queryInterface.addColumn('tasks', 'instructions', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!taskCols.acceptance_criteria) {
    await queryInterface.addColumn('tasks', 'acceptance_criteria', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!taskCols.dependencies) {
    await queryInterface.addColumn('tasks', 'dependencies', { type: DataTypes.STRING(500), allowNull: true });
  }
  if (!taskCols.team_lead_user_id) {
    await queryInterface.addColumn('tasks', 'team_lead_user_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!taskCols.blocked_reason) {
    await queryInterface.addColumn('tasks', 'blocked_reason', { type: DataTypes.STRING(500), allowNull: true });
  }

  // 3. Project Official Documents: audience-based sharing & version parent
  const docCols = await queryInterface.describeTable('project_official_documents');
  if (!docCols.audience_type) {
    await queryInterface.addColumn('project_official_documents', 'audience_type', {
      type: DataTypes.ENUM('ProjectTeam', 'SelectedTeam', 'EntireProject', 'OwnerShare', 'SelectedMembers', 'PrivateDraft'),
      allowNull: false,
      defaultValue: 'ProjectTeam',
    });
  }
  if (!docCols.team_id) {
    await queryInterface.addColumn('project_official_documents', 'team_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!docCols.parent_document_id) {
    await queryInterface.addColumn('project_official_documents', 'parent_document_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }

  if (!tableSet.has('project_document_grants')) {
    await queryInterface.createTable('project_document_grants', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      document_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      granted_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      grant_source: { type: DataTypes.ENUM('audience', 'explicit', 'owner'), allowNull: false, defaultValue: 'explicit' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_document_grants', ['document_id', 'user_id'], { unique: true, name: 'uniq_doc_grant_user' });
  }

  if (!tableSet.has('project_document_access_logs')) {
    await queryInterface.createTable('project_document_access_logs', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      document_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      action: { type: DataTypes.ENUM('upload', 'version', 'share', 'download', 'revoke'), allowNull: false },
      details: { type: DataTypes.STRING(500), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_document_access_logs', ['document_id'], { name: 'idx_doc_access_doc' });
  }

  // 4. Project Messaging Workspace (Project Chat, Team Chat, Direct Messages)
  if (!tableSet.has('project_conversations')) {
    await queryInterface.createTable('project_conversations', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      team_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      conversation_type: { type: DataTypes.ENUM('project_chat', 'team_chat', 'direct_message'), allowNull: false },
      title: { type: DataTypes.STRING(180), allowNull: false },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_conversations', ['project_id', 'conversation_type'], { name: 'idx_proj_conv_type' });
  }

  if (!tableSet.has('project_conversation_participants')) {
    await queryInterface.createTable('project_conversation_participants', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      conversation_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      last_read_at: { type: DataTypes.DATE, allowNull: true },
      joined_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      removed_at: { type: DataTypes.DATE, allowNull: true },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_conversation_participants', ['conversation_id', 'user_id'], { unique: true, name: 'uniq_conv_part_user' });
  }

  if (!tableSet.has('project_messages')) {
    await queryInterface.createTable('project_messages', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      conversation_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      sender_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: false },
      attachment_doc_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      mentions_json: { type: DataTypes.JSON, allowNull: true },
      delivery_status: { type: DataTypes.ENUM('sent', 'failed'), allowNull: false, defaultValue: 'sent' },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      edited_at: { type: DataTypes.DATE, allowNull: true },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_messages', ['conversation_id', 'created_at'], { name: 'idx_proj_msg_conv_time' });
  }

  // 5. Project RAID expansion (Risk, Assumption, Issue, Dependency)
  await sequelize.query(
    `ALTER TABLE project_risks MODIFY COLUMN item_type ENUM('Risk', 'Assumption', 'Issue', 'Dependency') NOT NULL DEFAULT 'Risk'`
  );
  const riskCols = await queryInterface.describeTable('project_risks');
  if (!riskCols.probability) {
    await queryInterface.addColumn('project_risks', 'probability', { type: DataTypes.STRING(32), allowNull: true });
  }
  if (!riskCols.impact) {
    await queryInterface.addColumn('project_risks', 'impact', { type: DataTypes.STRING(120), allowNull: true });
  }
  if (!riskCols.affected_milestone_id) {
    await queryInterface.addColumn('project_risks', 'affected_milestone_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  }
  if (!riskCols.next_action) {
    await queryInterface.addColumn('project_risks', 'next_action', { type: DataTypes.STRING(255), allowNull: true });
  }
};

module.exports = {
  name: '019_pm_team_lead_ecosystem',
  up,
};
