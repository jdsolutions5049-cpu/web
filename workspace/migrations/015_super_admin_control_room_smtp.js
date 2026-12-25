const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  // 1. Expand audit_logs for centralized IST audit trail
  const auditCols = await queryInterface.describeTable('audit_logs');
  if (!auditCols.actor_name) await queryInterface.addColumn('audit_logs', 'actor_name', { type: DataTypes.STRING(120), allowNull: true });
  if (!auditCols.actor_role) await queryInterface.addColumn('audit_logs', 'actor_role', { type: DataTypes.STRING(60), allowNull: true });
  if (!auditCols.module) await queryInterface.addColumn('audit_logs', 'module', { type: DataTypes.STRING(60), allowNull: true });
  if (!auditCols.previous_value) await queryInterface.addColumn('audit_logs', 'previous_value', { type: DataTypes.JSON, allowNull: true });
  if (!auditCols.new_value) await queryInterface.addColumn('audit_logs', 'new_value', { type: DataTypes.JSON, allowNull: true });
  if (!auditCols.reason) await queryInterface.addColumn('audit_logs', 'reason', { type: DataTypes.STRING(255), allowNull: true });
  if (!auditCols.correlation_id) await queryInterface.addColumn('audit_logs', 'correlation_id', { type: DataTypes.STRING(64), allowNull: true });

  const [auditIdx] = await sequelize.query('SHOW INDEX FROM audit_logs');
  if (!new Set(auditIdx.map((r) => r.Key_name)).has('idx_audit_module_created')) {
    await queryInterface.addIndex('audit_logs', ['module', 'created_at'], { name: 'idx_audit_module_created' });
  }

  // 2. Designations (soft-deactivate only, never hard-delete)
  if (!tableSet.has('designations')) {
    await queryInterface.createTable('designations', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      department_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      description: { type: DataTypes.STRING(255), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  // 3. Projects enhancements (On Hold / Closed, priority, recovery plan, explanation)
  await sequelize.query(
    `ALTER TABLE projects MODIFY COLUMN status ENUM('Planning', 'In Progress', 'Under Review', 'On Hold', 'Completed', 'Closed') NOT NULL DEFAULT 'Planning'`
  );
  const projCols = await queryInterface.describeTable('projects');
  if (!projCols.priority) {
    await queryInterface.addColumn('projects', 'priority', {
      type: DataTypes.ENUM('Low', 'Medium', 'High', 'Critical'),
      allowNull: false,
      defaultValue: 'Medium',
    });
  }
  if (!projCols.recovery_plan) await queryInterface.addColumn('projects', 'recovery_plan', { type: DataTypes.TEXT, allowNull: true });
  if (!projCols.delay_reason) await queryInterface.addColumn('projects', 'delay_reason', { type: DataTypes.STRING(255), allowNull: true });
  if (!projCols.explanation_requested_at) await queryInterface.addColumn('projects', 'explanation_requested_at', { type: DataTypes.DATE, allowNull: true });
  if (!projCols.explanation_note) await queryInterface.addColumn('projects', 'explanation_note', { type: DataTypes.TEXT, allowNull: true });

  // 4. Official Project Documents (strictly separate from task deliverables; PDF/DOC/DOCX)
  if (!tableSet.has('project_official_documents')) {
    await queryInterface.createTable('project_official_documents', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      title: { type: DataTypes.STRING(180), allowNull: false },
      file_type: { type: DataTypes.ENUM('PDF', 'DOC', 'DOCX'), allowNull: false },
      description: { type: DataTypes.STRING(500), allowNull: true },
      file_name: { type: DataTypes.STRING(255), allowNull: false },
      storage_key: { type: DataTypes.STRING(120), allowNull: false },
      mime_type: { type: DataTypes.STRING(120), allowNull: false },
      file_size: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      version_number: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      visibility: { type: DataTypes.ENUM('AdminAndPM', 'ProjectTeam'), allowNull: false, defaultValue: 'ProjectTeam' },
      uploaded_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('project_official_documents', ['project_id'], { name: 'idx_pod_project' });
  }

  // 5. Approval & Decision Center (scope, commitment, spending, special access + history)
  if (!tableSet.has('approval_requests')) {
    await queryInterface.createTable('approval_requests', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      request_type: {
        type: DataTypes.ENUM('project_scope_change', 'client_commitment_change', 'additional_spending', 'special_access'),
        allowNull: false,
      },
      title: { type: DataTypes.STRING(180), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: false },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      requested_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      amount_estimate: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      payload_json: { type: DataTypes.JSON, allowNull: true },
      status: {
        type: DataTypes.ENUM('Pending', 'Correction Requested', 'Approved', 'Rejected'),
        allowNull: false,
        defaultValue: 'Pending',
      },
      decided_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      decided_at: { type: DataTypes.DATE, allowNull: true },
      decision_reason: { type: DataTypes.STRING(500), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('approval_requests', ['status', 'request_type'], { name: 'idx_ar_status_type' });
  }

  if (!tableSet.has('approval_history')) {
    await queryInterface.createTable('approval_history', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      request_type: { type: DataTypes.STRING(60), allowNull: false },
      request_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      actor_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      action: { type: DataTypes.STRING(60), allowNull: false },
      previous_status: { type: DataTypes.STRING(40), allowNull: true },
      new_status: { type: DataTypes.STRING(40), allowNull: false },
      reason: { type: DataTypes.STRING(500), allowNull: true },
      changes_json: { type: DataTypes.JSON, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('approval_history', ['request_type', 'request_id'], { name: 'idx_ah_req' });
  }

  // 6. Notifications multi-links, priority High, and sender-only edit history
  await sequelize.query(
    `ALTER TABLE notifications MODIFY COLUMN priority ENUM('Normal', 'High', 'Important', 'Urgent') NOT NULL DEFAULT 'Normal'`
  );
  const notifCols = await queryInterface.describeTable('notifications');
  if (!notifCols.links_json) await queryInterface.addColumn('notifications', 'links_json', { type: DataTypes.JSON, allowNull: true });
  if (!notifCols.target_scope) await queryInterface.addColumn('notifications', 'target_scope', { type: DataTypes.STRING(60), allowNull: true });
  if (!notifCols.edited_at) await queryInterface.addColumn('notifications', 'edited_at', { type: DataTypes.DATE, allowNull: true });
  if (!notifCols.edit_count) await queryInterface.addColumn('notifications', 'edit_count', { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 });
  if (!notifCols.edit_history_json) await queryInterface.addColumn('notifications', 'edit_history_json', { type: DataTypes.JSON, allowNull: true });

  // 7. Live Workforce Monitor & Screen Monitoring Agent Integration
  if (!tableSet.has('work_sessions')) {
    await queryInterface.createTable('work_sessions', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      attendance_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: { type: DataTypes.ENUM('Working', 'On Break', 'On Leave', 'Checked Out'), allowNull: false, defaultValue: 'Working' },
      work_mode: { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'Office' },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      task_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      started_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      ended_at: { type: DataTypes.DATE, allowNull: true },
      consent_accepted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      monitoring_indicator_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('work_sessions', ['user_id', 'ended_at'], { name: 'idx_ws_user_active' });
  }

  if (!tableSet.has('monitoring_agents')) {
    await queryInterface.createTable('monitoring_agents', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false, unique: true },
      device_id: { type: DataTypes.STRING(120), allowNull: true },
      agent_version: { type: DataTypes.STRING(40), allowNull: true },
      connection_status: { type: DataTypes.ENUM('Connected', 'Disconnected'), allowNull: false, defaultValue: 'Disconnected' },
      last_heartbeat_at: { type: DataTypes.DATE, allowNull: true },
      consent_accepted_at: { type: DataTypes.DATE, allowNull: true },
      excluded_apps_json: { type: DataTypes.JSON, allowNull: true },
      screenshot_interval_minutes: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 15 },
      retention_days: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 30 },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('monitoring_screenshots')) {
    await queryInterface.createTable('monitoring_screenshots', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      work_session_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      storage_key: { type: DataTypes.STRING(120), allowNull: false },
      captured_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      is_purged: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('monitoring_screenshots', ['user_id', 'captured_at'], { name: 'idx_ms_user_cap' });
  }

  // 8. Central SMTP Configuration, Templates & Email Queue
  if (!tableSet.has('smtp_configs')) {
    await queryInterface.createTable('smtp_configs', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      provider_name: { type: DataTypes.STRING(80), allowNull: false, defaultValue: 'Custom SMTP' },
      host: { type: DataTypes.STRING(180), allowNull: true },
      port: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 587 },
      encryption: { type: DataTypes.ENUM('TLS', 'SSL', 'None'), allowNull: false, defaultValue: 'TLS' },
      sender_email: { type: DataTypes.STRING(254), allowNull: true },
      sender_name: { type: DataTypes.STRING(120), allowNull: false, defaultValue: 'JD WorkSpace' },
      username: { type: DataTypes.STRING(180), allowNull: true },
      is_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      last_test_status: { type: DataTypes.STRING(40), allowNull: true },
      last_test_message: { type: DataTypes.STRING(255), allowNull: true },
      last_tested_at: { type: DataTypes.DATE, allowNull: true },
      updated_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('email_templates')) {
    await queryInterface.createTable('email_templates', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      template_key: { type: DataTypes.STRING(80), allowNull: false, unique: true },
      category: { type: DataTypes.STRING(60), allowNull: false },
      name: { type: DataTypes.STRING(150), allowNull: false },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      html_body: { type: DataTypes.TEXT, allowNull: false },
      text_body: { type: DataTypes.TEXT, allowNull: false },
      variables_json: { type: DataTypes.JSON, allowNull: true },
      is_enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      updated_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('email_queue')) {
    await queryInterface.createTable('email_queue', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      idempotency_key: { type: DataTypes.STRING(140), allowNull: true, unique: true },
      recipient_email: { type: DataTypes.STRING(254), allowNull: false },
      recipient_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      template_key: { type: DataTypes.STRING(80), allowNull: false },
      category: { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'system' },
      subject: { type: DataTypes.STRING(200), allowNull: false },
      html_body: { type: DataTypes.TEXT, allowNull: false },
      text_body: { type: DataTypes.TEXT, allowNull: false },
      related_type: { type: DataTypes.STRING(60), allowNull: true },
      related_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      triggered_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      status: {
        type: DataTypes.ENUM('Queued', 'Processing', 'Accepted', 'Retry Pending', 'Failed', 'Permanently Failed'),
        allowNull: false,
        defaultValue: 'Queued',
      },
      attempt_count: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      max_attempts: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 3 },
      next_retry_at: { type: DataTypes.DATE, allowNull: true },
      last_attempt_at: { type: DataTypes.DATE, allowNull: true },
      smtp_response: { type: DataTypes.STRING(255), allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('email_queue', ['status', 'next_retry_at'], { name: 'idx_eq_status_retry' });
  }

  await sequelize.query(
    `ALTER TABLE email_delivery_logs MODIFY COLUMN status ENUM('sent', 'accepted', 'queued', 'retry_pending', 'failed', 'permanently_failed', 'skipped') NOT NULL`
  );
};

module.exports = {
  name: '015_super_admin_control_room_smtp',
  up,
};
