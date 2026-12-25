const fs = require('fs');
const { Sequelize } = require('sequelize');

const isProduction = process.env.NODE_ENV === 'production';
const mysqlDatabase = process.env.MYSQL_DATABASE || 'jd_workspace';
const mysqlHost = process.env.MYSQL_HOST || '127.0.0.1';
const mysqlPort = Number(process.env.MYSQL_PORT) || 3306;
const mysqlUser = process.env.MYSQL_USER || '';
const mysqlPassword = process.env.MYSQL_PASSWORD || '';
const isLoopbackHost = ['127.0.0.1', 'localhost', '::1'].includes(mysqlHost.toLowerCase());

const dialectOptions = {
  connectTimeout: 10000,
};

if (String(process.env.MYSQL_SSL || '').toLowerCase() === 'true') {
  dialectOptions.ssl = {
    rejectUnauthorized: String(process.env.MYSQL_SSL_REJECT_UNAUTHORIZED || '').toLowerCase() !== 'false',
  };
} else if (process.env.MYSQL_RSA_PUBLIC_KEY_PATH) {
  dialectOptions.serverPublicKey = fs.readFileSync(process.env.MYSQL_RSA_PUBLIC_KEY_PATH);
} else if (!isProduction && isLoopbackHost) {
  // Permit RSA public-key retrieval only for local loopback development without TLS
  dialectOptions.allowPublicKeyRetrieval = true;
}

const sequelize = new Sequelize(mysqlDatabase, mysqlUser, mysqlPassword, {
  host: mysqlHost,
  port: mysqlPort,
  dialect: 'mysql',
  logging: false,
  pool: {
    max: 5,
    min: 0,
    acquire: 10000,
    idle: 10000,
  },
  dialectOptions,
});

const dbState = {
  ready: false,
  status: 'disconnected',
  lastCheckedAt: null,
  lastError: null,
};

const connectWorkspaceDB = async () => {
  dbState.status = 'connecting';
  dbState.lastCheckedAt = new Date().toISOString();

  if (!mysqlUser) {
    dbState.ready = false;
    dbState.status = 'unconfigured';
    dbState.lastError = 'MYSQL_USER is not configured.';
    console.warn('JD WorkSpace MySQL skipped: MYSQL_USER is not configured.');
    return getWorkspaceDatabaseStatus();
  }

  try {
    await sequelize.authenticate();
    dbState.ready = true;
    dbState.status = 'connected';
    dbState.lastError = null;
    console.log(`JD WorkSpace MySQL connected (${mysqlDatabase})`);
  } catch (error) {
    dbState.ready = false;
    dbState.status = 'error';
    dbState.lastError = error.name || 'ConnectionError';
    console.error('JD WorkSpace MySQL connection failed:', error.message);
  }

  return getWorkspaceDatabaseStatus();
};

const getWorkspaceDatabaseStatus = () => ({
  ready: dbState.ready,
  status: dbState.status,
  database: mysqlDatabase,
  lastCheckedAt: dbState.lastCheckedAt,
  error: dbState.lastError,
});

module.exports = {
  sequelize,
  connectWorkspaceDB,
  getWorkspaceDatabaseStatus,
};
