const { DataTypes } = require('sequelize');

const INITIAL_DEPARTMENTS = [
  { code: 'ENG', name: 'Engineering & Software', description: 'Web, mobile, and custom software delivery.' },
  { code: 'DATA', name: 'Data & AI', description: 'Data analytics, data science, and machine learning.' },
  { code: 'MECH', name: 'Mechanical & CAD', description: 'AutoCAD, SolidWorks, and CATIA engineering.' },
  { code: 'HR', name: 'Human Resources', description: 'Recruitment, onboarding, and people operations.' },
  { code: 'OPS', name: 'Operations & Delivery', description: 'Project governance, client coordination, and QA.' },
];

const up = async (queryInterface, sequelize) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('departments')) {
    await queryInterface.createTable('departments', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      code: { type: DataTypes.STRING(24), allowNull: false, unique: true },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      description: { type: DataTypes.STRING(255), allowNull: true },
      head_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      parent_department_id: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('departments', ['parent_department_id'], { name: 'idx_departments_parent' });
  }

  const now = new Date();
  for (const dept of INITIAL_DEPARTMENTS) {
    await sequelize.query(
      `INSERT IGNORE INTO departments (code, name, description, is_active, created_at, updated_at)
       VALUES (:code, :name, :description, true, :now, :now)`,
      { replacements: { ...dept, now } }
    );
  }

  const empCols = await queryInterface.describeTable('employees');
  if (!empCols.department_id) {
    await queryInterface.addColumn('employees', 'department_id', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await queryInterface.addIndex('employees', ['department_id'], { name: 'idx_employees_department_id' });
  }

  const internCols = await queryInterface.describeTable('interns');
  if (!internCols.department_id) {
    await queryInterface.addColumn('interns', 'department_id', {
      type: DataTypes.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await queryInterface.addIndex('interns', ['department_id'], { name: 'idx_interns_department_id' });
  }
};

module.exports = {
  name: '003_phase3_organization_departments',
  up,
};
