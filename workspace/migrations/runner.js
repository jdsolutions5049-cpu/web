require('dotenv').config();
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const migration001 = require('./001_phase2a_auth_rbac');
const migration002 = require('./002_phase2b_intern_employee_onboarding');
const migration003 = require('./003_phase3_organization_departments');

const migrations = [migration001, migration002, migration003];

const ensureMigrationsTable = async (queryInterface) => {
  const tables = await queryInterface.showAllTables();
  const tableSet = new Set(tables.map((t) => String(t).toLowerCase()));
  if (!tableSet.has('workspace_migrations')) {
    await queryInterface.createTable('workspace_migrations', {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      applied_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    });
  }
};

const runMigrations = async () => {
  const queryInterface = sequelize.getQueryInterface();
  await ensureMigrationsTable(queryInterface);

  const [appliedRows] = await sequelize.query('SELECT name FROM workspace_migrations');
  const appliedSet = new Set(appliedRows.map((row) => row.name));

  const newlyApplied = [];
  for (const migration of migrations) {
    if (appliedSet.has(migration.name)) continue;
    await migration.up(queryInterface, sequelize);
    await sequelize.query(
      'INSERT INTO workspace_migrations (name, applied_at) VALUES (:name, :now)',
      { replacements: { name: migration.name, now: new Date() } }
    );
    newlyApplied.push(migration.name);
  }

  return newlyApplied;
};

if (require.main === module) {
  require('dotenv').config();
  sequelize.authenticate()
    .then(() => runMigrations())
    .then((applied) => {
      console.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Workspace migrations already up to date.');
      process.exit(0);
    })
    .catch((error) => {
      console.error('Migration failed:', error.message);
      process.exit(1);
    });
}

module.exports = { runMigrations };
