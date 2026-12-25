const express = require('express');
const path = require('path');
const session = require('express-session');
const { sequelize, connectWorkspaceDB, getWorkspaceDatabaseStatus } = require('./config/database');
const MySQLSessionStore = require('./middleware/mysqlSessionStore');
const {
  workspaceSecurityHeaders,
  workspaceNoStore,
  workspaceRequestGuard,
  workspaceErrorHandler,
} = require('./middleware/security');
const {
  attachWorkspaceBasePath,
  workspaceCsrfProtection,
} = require('./middleware/auth');
const { bootstrapSuperAdmin } = require('./services/bootstrapAdmin');
const { runScheduledReminders, processEmailQueue, seedDefaultTemplates } = require('./services/mailService');
const webRoutes = require('./routes/web');

const isProduction = process.env.NODE_ENV === 'production';
const workspaceApp = express();

if (process.env.TRUST_PROXY_HOPS) {
  const proxyHops = Number(process.env.TRUST_PROXY_HOPS);
  if (!Number.isInteger(proxyHops) || proxyHops < 1) throw new Error('TRUST_PROXY_HOPS must be a positive integer.');
  workspaceApp.set('trust proxy', proxyHops);
} else if (isProduction) {
  workspaceApp.set('trust proxy', 1);
}

workspaceApp.disable('x-powered-by');
workspaceApp.use(workspaceSecurityHeaders);
workspaceApp.use(express.static(path.join(__dirname, 'public'), { index: false }));
workspaceApp.use(express.urlencoded({ extended: false, limit: '32kb' }));
workspaceApp.use(express.json({ limit: '32kb' }));
workspaceApp.set('view engine', 'ejs');
workspaceApp.set('views', path.join(__dirname, 'views'));
workspaceApp.use(attachWorkspaceBasePath);

workspaceApp.get('/health', workspaceNoStore, (req, res) => {
  const db = getWorkspaceDatabaseStatus();
  res.status(db.ready ? 200 : 503).json({
    service: 'jd-workspace',
    status: db.ready ? 'ok' : 'degraded',
    database: db.ready ? 'connected' : 'disconnected',
    databaseState: db.status,
  });
});

workspaceApp.use((req, res, next) => {
  if (!getWorkspaceDatabaseStatus().ready) {
    return res.status(503).render('error', {
      title: 'Workspace Unavailable',
      statusCode: 503,
      message: 'JD WorkSpace database is currently unavailable. Please try again shortly.',
    });
  }
  next();
});

const workspaceSessionStore = new MySQLSessionStore(sequelize);
const workspaceSessionMiddleware = session({
  name: isProduction ? '__Host-jds.ws.sid' : 'jds.ws.sid',
  store: workspaceSessionStore,
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    path: '/',
    maxAge: 2 * 60 * 60 * 1000,
  },
});

workspaceApp.use(workspaceSessionMiddleware);
workspaceApp.use(workspaceRequestGuard);
workspaceApp.use(workspaceCsrfProtection);

workspaceApp.use('/', webRoutes);

workspaceApp.use((req, res) => {
  res.status(404).render('error', {
    title: 'Page Not Found',
    statusCode: 404,
    message: 'The requested JD WorkSpace page could not be found.',
  });
});

workspaceApp.use(workspaceErrorHandler);

const startWorkspaceScheduler = () => {
  if (
    process.env.WORKSPACE_DISABLE_SCHEDULER === '1'
    || process.env.NODE_ENV === 'test'
    || process.env.WORKSPACE_TEST_MODE === '1'
  ) {
    return;
  }
  const runTick = async () => {
    try {
      await runScheduledReminders();
      await processEmailQueue({ limit: 25 });
    } catch (err) {
      console.error('JD WorkSpace scheduler tick failed:', err.message);
    }
  };
  const intervalMs = 5 * 60 * 1000;
  const timer = setInterval(runTick, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
};

connectWorkspaceDB()
  .then((status) => {
    if (status.ready) {
      return bootstrapSuperAdmin()
        .then(() => seedDefaultTemplates().catch(() => {}))
        .then(() => startWorkspaceScheduler())
        .catch((error) => {
          console.error('JD WorkSpace Super Admin bootstrap error:', error.message);
        });
    }
  })
  .catch((error) => {
    console.error('JD WorkSpace database setup failed:', error.message);
  });

module.exports = workspaceApp;
