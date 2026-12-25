require('dotenv').config();
const { spawnSync } = require('child_process');
const path = require('path');
const { assertSafeTestDatabaseName, assertSafeTestDatabase } = require('./testDbGuard');

const TEST_DB = process.env.TEST_MYSQL_DATABASE || 'jd_workspace_test';
assertSafeTestDatabaseName(TEST_DB);

process.env.MYSQL_DATABASE = TEST_DB;
process.env.NODE_ENV = 'test';
process.env.EMAIL_DELIVERY_MODE = 'test';

const SUITES = [
  'milestone1.test.js',
  'milestone2.test.js',
  'milestone3.test.js',
  'milestone4.test.js',
  'regression.test.js',
  'super_admin_phase1.test.js',
  'hr_ecosystem.test.js',
  'pm_ecosystem.test.js',
];

const main = async () => {
  const { sequelize } = require('../config/database');
  try {
    await sequelize.authenticate();
    const activeDb = await assertSafeTestDatabase(sequelize);
    console.log(`[TEST ISOLATION VERIFIED] Running suites against isolated DB: ${activeDb}`);
  } finally {
    await sequelize.close();
  }

  for (const suite of SUITES) {
    console.log(`=== RUNNING ${suite} (DB: ${TEST_DB}) ===`);
    const result = spawnSync(process.execPath, [path.join(__dirname, suite)], {
      stdio: 'inherit',
      env: { ...process.env, MYSQL_DATABASE: TEST_DB, NODE_ENV: 'test', EMAIL_DELIVERY_MODE: 'test' },
    });
    if (result.status !== 0) {
      console.error(`FAILED: ${suite} (exit ${result.status})`);
      process.exit(result.status || 1);
    }
  }
  console.log(`ALL ${SUITES.length} SUITES PASSED ON ISOLATED DB (${TEST_DB})`);
};

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
