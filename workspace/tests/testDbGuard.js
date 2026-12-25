/**
 * Hard database-name safety guard for automated write-capable tests.
 * Prevents tests from ever executing against operational `jd_workspace` or production.
 */
const assertSafeTestDatabaseName = (dbName) => {
  const name = String(dbName || '').trim().toLowerCase();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SAFETY ABORT: Automated tests must NEVER run with NODE_ENV=production.');
  }
  if (!name || name === 'jd_workspace' || !name.endsWith('_test')) {
    throw new Error(
      `SAFETY ABORT: Refusing to run write-capable tests against database "${dbName || '(unset)'}". ` +
      'Set MYSQL_DATABASE=jd_workspace_test (must end with "_test").'
    );
  }
  return name;
};

const assertSafeTestDatabase = async (sequelize) => {
  const configured = sequelize?.config?.database || process.env.MYSQL_DATABASE;
  assertSafeTestDatabaseName(configured);
  const [rows] = await sequelize.query('SELECT DATABASE() AS db');
  const activeDb = rows && rows[0] ? rows[0].db : '';
  assertSafeTestDatabaseName(activeDb);
  return activeDb;
};

module.exports = { assertSafeTestDatabaseName, assertSafeTestDatabase };
