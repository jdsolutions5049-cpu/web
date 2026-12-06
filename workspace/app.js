const express = require('express');
const path = require('path');
const { connectWorkspaceDB, getWorkspaceDatabaseStatus } = require('./config/database');
const {
  workspaceSecurityHeaders,
  workspaceNoStore,
  workspaceRequestGuard,
  workspaceErrorHandler,
} = require('./middleware/security');

const workspaceApp = express();

workspaceApp.disable('x-powered-by');
workspaceApp.use(workspaceSecurityHeaders);
workspaceApp.use(express.static(path.join(__dirname, 'public'), { index: false }));
workspaceApp.use(express.urlencoded({ extended: false, limit: '32kb' }));
workspaceApp.use(express.json({ limit: '32kb' }));
workspaceApp.set('view engine', 'ejs');
workspaceApp.set('views', path.join(__dirname, 'views'));
workspaceApp.use(workspaceRequestGuard);

workspaceApp.get('/health', workspaceNoStore, (req, res) => {
  const db = getWorkspaceDatabaseStatus();
  res.status(db.ready ? 200 : 503).json({
    service: 'jd-workspace',
    status: db.ready ? 'ok' : 'degraded',
    database: db.ready ? 'connected' : 'disconnected',
    databaseState: db.status,
  });
});

workspaceApp.get('/', (req, res) => {
  res.json({
    service: 'jd-workspace',
    phase: 1,
    status: 'online',
  });
});

workspaceApp.use((req, res) => {
  res.status(404).json({ error: 'Workspace endpoint not found.' });
});

workspaceApp.use(workspaceErrorHandler);

connectWorkspaceDB().catch((error) => {
  console.error('JD WorkSpace database setup failed:', error.message);
});

module.exports = workspaceApp;
