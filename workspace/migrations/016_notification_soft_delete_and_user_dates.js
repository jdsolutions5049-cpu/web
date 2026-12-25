const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  const notifCols = await queryInterface.describeTable('notifications');
  if (!notifCols.deleted_at) await queryInterface.addColumn('notifications', 'deleted_at', { type: DataTypes.DATE, allowNull: true });
  if (!notifCols.deleted_by) await queryInterface.addColumn('notifications', 'deleted_by', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  if (!notifCols.delete_reason) await queryInterface.addColumn('notifications', 'delete_reason', { type: DataTypes.STRING(255), allowNull: true });
  if (!notifCols.dismissed_at) await queryInterface.addColumn('notifications', 'dismissed_at', { type: DataTypes.DATE, allowNull: true });

  const [notifIdx] = await sequelize.query('SHOW INDEX FROM notifications');
  if (!new Set(notifIdx.map((r) => r.Key_name)).has('idx_notif_deleted_at')) {
    await queryInterface.addIndex('notifications', ['deleted_at'], { name: 'idx_notif_deleted_at' });
  }

  const userCols = await queryInterface.describeTable('users');
  if (!userCols.invitation_sent_at) await queryInterface.addColumn('users', 'invitation_sent_at', { type: DataTypes.DATE, allowNull: true });

  // Allow employees.joining_date to be nullable so account creation never fabricates today's date
  await sequelize.query('ALTER TABLE employees MODIFY COLUMN joining_date DATE NULL');
};

module.exports = {
  name: '016_notification_soft_delete_and_user_dates',
  up,
};
