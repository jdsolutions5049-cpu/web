# JD WorkSpace — MilesWeb Production Deployment & Rollback Guide

## 1. Architecture Summary
- **Single Node.js Application**: Root `app.js` routes `workspace.jdsolutionss.com` to `workspace/app.js` before main-site middleware.
- **Database Isolation**:
  - Main website: MongoDB + Mongoose (`MONGODB_URI`)
  - JD WorkSpace: MySQL 8 (`jd_workspace`) + Sequelize + `mysql2` (`MYSQL_*`)

## 2. Pre-Deployment Verification (MilesWeb)
1. **Subdomain Mapping**: Confirm DNS `A`/`CNAME` for `workspace.jdsolutionss.com` points to the same Node.js application reverse proxy as `jdsolutionss.com`.
2. **SSL**: Enable HTTPS/TLS certificate for `workspace.jdsolutionss.com`.
3. **MySQL Provisioning**: Confirm `jd_workspace` database exists and the MySQL user has `SELECT, INSERT, UPDATE, DELETE, CREATE, INDEX, ALTER` privileges.
4. **Environment Variables**: Set all required variables in the MilesWeb Node.js environment panel (see `.env.example`):
   - `NODE_ENV=production`
   - `SESSION_SECRET` (32+ chars)
   - `WORKSPACE_HOST=workspace.jdsolutionss.com`
   - `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE=jd_workspace`, `MYSQL_USER`, `MYSQL_PASSWORD`
   - `WORKSPACE_ADMIN_NAME`, `WORKSPACE_ADMIN_EMAIL`, `WORKSPACE_ADMIN_USERNAME`, `WORKSPACE_ADMIN_PASSWORD` (14+ chars)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`

## 3. Deployment Steps
1. Take a full backup of MongoDB and MySQL (`mysqldump jd_workspace > backup.sql`).
2. Deploy the release branch and install production dependencies (`npm ci --omit=dev`).
3. Run versioned MySQL migrations:
   ```bash
   node workspace/migrations/runner.js
   ```
4. Restart the single Node.js application in MilesWeb.
5. Verify health endpoints:
   - `https://jdsolutionss.com/api/health` → `200`
   - `https://workspace.jdsolutionss.com/health` → `200` (`database: "connected"`)

## 4. Rollback Procedure
1. Switch the MilesWeb deployment back to the previous `main` release tag/commit and restart the Node.js process.
2. Main website MongoDB data is untouched. If needed, restore `jd_workspace` from the pre-deploy `mysqldump` backup.

## 5. Backup Retention & Non-Production Restore Verification
- **Retention**: Daily automated MySQL dumps stored **outside** the application root (e.g., `/var/backups/jd-workspace/`), 7 daily / 4 weekly / 3 monthly.
- **Restore Command**: `mysql -u <user> -p jd_workspace_staging < backup.sql`
- **Post-Deployment Smoke Tests**:
  1. `GET https://jdsolutionss.com/` → `200`
  2. `GET https://workspace.jdsolutionss.com/health` → `200` (`database: "connected"`)
  3. `GET https://workspace.jdsolutionss.com/login` → `200`
  4. Verify private upload directories (`workspace/uploads/resumes`, `workspace/uploads/deliverables`, `workspace/uploads/documents`) return `404` over HTTP static paths.
