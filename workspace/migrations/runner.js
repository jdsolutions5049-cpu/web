require('dotenv').config();
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const migration001 = require('./001_phase2a_auth_rbac');
const migration002 = require('./002_phase2b_intern_employee_onboarding');
const migration003 = require('./003_phase3_organization_departments');
const migration004 = require('./004_phase4_projects_clients_teams');
const migration005 = require('./005_phase5_tasks_sprints');
const migration006 = require('./006_phase6_attendance_leave_reports');
const migration007 = require('./007_phase7_learning_evaluations');
const migration008 = require('./008_phase8_documents_notifications');
const migration009 = require('./009_phase9_recognition_certificates_ppo');
const migration010 = require('./010_milestone1_governance_shifts_leave');
const migration011 = require('./011_milestone1_attendance_integrity');
const migration012 = require('./012_milestone2_meetings_notifications');
const migration013 = require('./013_milestone3_workforce_deliverables');
const migration014 = require('./014_milestone4_skills_operations');
const migration015 = require('./015_super_admin_control_room_smtp');
const migration016 = require('./016_notification_soft_delete_and_user_dates');
const migration017 = require('./017_super_admin_ia_decisions_meetings');
const migration018 = require('./018_task_cancel_and_email_security');
const migration019 = require('./019_pm_team_lead_ecosystem');
const migration020 = require('./020_hr_ecosystem_enhancements');
const migration021 = require('./021_hr_manual_mentor_support');
const migration022 = require('./022_certificate_position_title');
const migration023 = require('./023_project_brief_and_doc_categories');
const migration024 = require('./024_task_reference_materials');
const migration025 = require('./025_daily_scrum_updates');
const migration026 = require('./026_task_tickets');

const migrations = [migration001, migration002, migration003, migration004, migration005, migration006, migration007, migration008, migration009, migration010, migration011, migration012, migration013, migration014, migration015, migration016, migration017, migration018, migration019, migration020, migration021, migration022, migration023, migration024, migration025, migration026];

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
