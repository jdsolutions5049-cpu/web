const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const tables = new Set((await queryInterface.showAllTables()).map((t) => String(t).toLowerCase()));

  if (!tables.has('task_tickets')) {
    await queryInterface.createTable('task_tickets', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      ticket_code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      project_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'projects', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      task_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'tasks', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      raised_by_user_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      assigned_pm_user_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: true,
        references: { model: 'users', key: 'id' },
        onDelete: 'SET NULL',
        onUpdate: 'CASCADE',
      },
      category: {
        type: DataTypes.ENUM(
          'Task Requirement Clarification',
          'Technical Error',
          'Blocked / Dependency',
          'Access or Permission Issue',
          'Reference Material Issue',
          'Other Task-Related Problem'
        ),
        allowNull: false,
      },
      subject: { type: DataTypes.STRING(180), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: false },
      status: {
        type: DataTypes.ENUM('Open', 'In Progress', 'Waiting for Intern', 'Resolved', 'Closed'),
        allowNull: false,
        defaultValue: 'Open',
      },
      resolved_at: { type: DataTypes.DATE, allowNull: true },
      closed_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    });
    await queryInterface.addIndex('task_tickets', ['project_id', 'status'], { name: 'idx_task_tickets_project_status' });
    await queryInterface.addIndex('task_tickets', ['task_id'], { name: 'idx_task_tickets_task_id' });
    await queryInterface.addIndex('task_tickets', ['raised_by_user_id'], { name: 'idx_task_tickets_raised_by' });
    await queryInterface.addIndex('task_tickets', ['assigned_pm_user_id'], { name: 'idx_task_tickets_assigned_pm' });
  }

  if (!tables.has('task_ticket_comments')) {
    await queryInterface.createTable('task_ticket_comments', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      ticket_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'task_tickets', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      author_user_id: {
        type: DataTypes.BIGINT.UNSIGNED,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      },
      body: { type: DataTypes.TEXT, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    });
    await queryInterface.addIndex('task_ticket_comments', ['ticket_id', 'created_at'], { name: 'idx_task_ticket_comments_ticket' });
  }

  // Widen project_official_documents.file_type so PPT/PPTX/XLS/XLSX/CSV/JPG/JPEG/PNG/WEBP are stored cleanly
  const docCols = await queryInterface.describeTable('project_official_documents');
  if (docCols.file_type && String(docCols.file_type.type).toUpperCase().startsWith('ENUM')) {
    await queryInterface.changeColumn('project_official_documents', 'file_type', {
      type: DataTypes.STRING(16),
      allowNull: false,
      defaultValue: 'OTHER',
    });
  }
};

const down = async (queryInterface) => {
  const tables = new Set((await queryInterface.showAllTables()).map((t) => String(t).toLowerCase()));
  if (tables.has('task_ticket_comments')) {
    await queryInterface.dropTable('task_ticket_comments');
  }
  if (tables.has('task_tickets')) {
    await queryInterface.dropTable('task_tickets');
  }
};

module.exports = { name: '026_task_tickets', up, down };
