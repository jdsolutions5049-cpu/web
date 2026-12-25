const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('documents')) {
    await queryInterface.createTable('documents', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      title: { type: DataTypes.STRING(180), allowNull: false },
      category: {
        type: DataTypes.ENUM(
          'Resume',
          'Offer Letter',
          'Joining Documents',
          'Internship Agreement',
          'Project Report',
          'PPT',
          'Research Paper',
          'Task Attachments',
          'Evaluation Report',
          'Completion Documents',
          'Exit Documents'
        ),
        allowNull: false,
        defaultValue: 'Joining Documents',
      },
      owner_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      uploaded_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      project_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      file_name: { type: DataTypes.STRING(255), allowNull: false },
      storage_key: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      mime_type: { type: DataTypes.STRING(120), allowNull: false },
      file_size: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      version_number: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
      verification_status: { type: DataTypes.ENUM('Pending', 'Verified', 'Rejected'), allowNull: false, defaultValue: 'Pending' },
      verified_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      verified_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('documents', ['owner_user_id', 'category'], { name: 'idx_documents_owner_cat' });
  }

  if (!tableSet.has('announcements')) {
    await queryInterface.createTable('announcements', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      title: { type: DataTypes.STRING(180), allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: false },
      audience: { type: DataTypes.ENUM('All', 'Interns', 'Employees'), allowNull: false, defaultValue: 'All' },
      priority: { type: DataTypes.ENUM('Normal', 'Important', 'Urgent'), allowNull: false, defaultValue: 'Normal' },
      created_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
  }

  if (!tableSet.has('notifications')) {
    await queryInterface.createTable('notifications', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      title: { type: DataTypes.STRING(180), allowNull: false },
      message: { type: DataTypes.STRING(500), allowNull: false },
      link_path: { type: DataTypes.STRING(255), allowNull: true },
      is_read: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      read_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('notifications', ['user_id', 'is_read'], { name: 'idx_notifications_user_read' });
  }
};

module.exports = {
  name: '008_phase8_documents_notifications',
  up,
};
