const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));

  const internCols = await queryInterface.describeTable('interns');
  if (!internCols.mentor_type) {
    await queryInterface.addColumn('interns', 'mentor_type', {
      type: DataTypes.ENUM('internal', 'external'),
      allowNull: true,
    });
  }
  if (!internCols.external_mentor_name) {
    await queryInterface.addColumn('interns', 'external_mentor_name', { type: DataTypes.STRING(120), allowNull: true });
  }
  if (!internCols.external_mentor_designation) {
    await queryInterface.addColumn('interns', 'external_mentor_designation', { type: DataTypes.STRING(120), allowNull: true });
  }
  if (!internCols.external_mentor_department) {
    await queryInterface.addColumn('interns', 'external_mentor_department', { type: DataTypes.STRING(120), allowNull: true });
  }
  if (!internCols.external_mentor_email) {
    await queryInterface.addColumn('interns', 'external_mentor_email', { type: DataTypes.STRING(254), allowNull: true });
  }
  if (!internCols.external_mentor_phone) {
    await queryInterface.addColumn('interns', 'external_mentor_phone', { type: DataTypes.STRING(32), allowNull: true });
  }

  if (!tableSet.has('intern_mentors')) {
    await queryInterface.createTable('intern_mentors', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      intern_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      mentor_type: { type: DataTypes.ENUM('internal', 'external'), allowNull: false, defaultValue: 'internal' },
      mentor_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      full_name: { type: DataTypes.STRING(120), allowNull: false },
      designation: { type: DataTypes.STRING(120), allowNull: true },
      department_name: { type: DataTypes.STRING(120), allowNull: true },
      email: { type: DataTypes.STRING(254), allowNull: true },
      phone: { type: DataTypes.STRING(32), allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      reason: { type: DataTypes.STRING(500), allowNull: true },
      assigned_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      assigned_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      ended_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    });
    await queryInterface.addIndex('intern_mentors', ['intern_id', 'is_active'], { name: 'idx_intern_mentors_active' });
  }
};

const down = async (queryInterface) => {
  await queryInterface.dropTable('intern_mentors').catch(() => {});
};

module.exports = { name: '021_hr_manual_mentor_support', up, down };
