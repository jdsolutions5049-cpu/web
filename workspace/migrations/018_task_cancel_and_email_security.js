const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  // 1. Tasks: support Cancelled status + idempotent 24h & overdue reminder tracking
  await sequelize.query(
    `ALTER TABLE tasks MODIFY COLUMN status ENUM('Backlog', 'To Do', 'In Progress', 'Under Review', 'Revision Required', 'Approved', 'Completed', 'Blocked', 'Cancelled') NOT NULL DEFAULT 'To Do'`
  );
  const taskCols = await queryInterface.describeTable('tasks');
  if (!taskCols.reminder_24h_sent_at) {
    await queryInterface.addColumn('tasks', 'reminder_24h_sent_at', { type: DataTypes.DATE, allowNull: true });
  }
  if (!taskCols.overdue_alert_sent_at) {
    await queryInterface.addColumn('tasks', 'overdue_alert_sent_at', { type: DataTypes.DATE, allowNull: true });
  }

  // 2. Meetings: idempotent 24h reminder tracking
  const meetCols = await queryInterface.describeTable('meetings');
  if (!meetCols.reminder_24h_sent_at) {
    await queryInterface.addColumn('meetings', 'reminder_24h_sent_at', { type: DataTypes.DATE, allowNull: true });
  }

  // 3. EmailQueue: encrypted transient payload + redaction tracking
  const eqCols = await queryInterface.describeTable('email_queue');
  if (!eqCols.encrypted_payload) {
    await queryInterface.addColumn('email_queue', 'encrypted_payload', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!eqCols.payload_purged_at) {
    await queryInterface.addColumn('email_queue', 'payload_purged_at', { type: DataTypes.DATE, allowNull: true });
  }

  // 4. Password Reset Tokens for Forgot Password workflow
  if (!tableSet.has('password_reset_tokens')) {
    await queryInterface.createTable('password_reset_tokens', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      token_hash: { type: DataTypes.STRING(128), allowNull: false, unique: true },
      expires_at: { type: DataTypes.DATE, allowNull: false },
      used_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('password_reset_tokens', ['user_id'], { name: 'idx_prt_user' });
  }
};

module.exports = {
  name: '018_task_cancel_and_email_security',
  up,
};
