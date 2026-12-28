# JD WorkSpace — Production Deployment & Rollback Guide (`/workspace`)

## 1. Finalized Architecture
- **Single Node.js Application**: Root `app.js` serves both:
  - Main Website: `https://jdsolutionss.com/` (MongoDB / Mongoose)
  - JD WorkSpace: `https://jdsolutionss.com/workspace` (MySQL 8 / Sequelize)
- **No second Node.js application and no subdomain deployment.**
- **Separate Sessions**: Main site uses its MongoDB session store/cookie; JD WorkSpace uses `MySQLSessionStore` with `__Host-jds.ws.sid` (`HttpOnly; Secure; SameSite=Lax; Path=/`) in production.

## 2. Pre-Deployment Verification (MilesWeb)
1. **SSL**: Confirm HTTPS/TLS is active for `jdsolutionss.com`.
2. **MySQL Provisioning**: Confirm `jd_workspace` exists and the DB user has `SELECT, INSERT, UPDATE, DELETE, CREATE, INDEX, ALTER, REFERENCES` privileges.
3. **Environment Variables** (see `.env.example`):
   - `NODE_ENV=production`
   - `SESSION_SECRET` (32+ random chars; optionally `EMAIL_QUEUE_SECRET` for credential payload encryption)
   - `ADMIN_USERNAME`, `ADMIN_PASSWORD` (14+ chars)
   - `MONGODB_URI`
   - `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE=jd_workspace`, `MYSQL_USER`, `MYSQL_PASSWORD`
   - `WORKSPACE_PUBLIC_URL=https://jdsolutionss.com/workspace`
   - `WORKSPACE_ADMIN_NAME`, `WORKSPACE_ADMIN_EMAIL`, `WORKSPACE_ADMIN_USERNAME`, `WORKSPACE_ADMIN_PASSWORD` (14+ chars)
   - `WORKSPACE_EMAIL_MODE=log` (keeps email delivery log-only until explicitly activated)
   - When ready to activate SMTP: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`, and switch `WORKSPACE_EMAIL_MODE=smtp`

## 3. Deployment Steps
1. Take a full backup of MySQL (`mysqldump jd_workspace > backup.sql`), `workspace/uploads/`, and MongoDB.
2. Deploy commit from `feature/jd-workspace-phase-2` and run `npm ci --omit=dev`.
3. Run versioned MySQL migrations:
   ```bash
   node workspace/migrations/runner.js
   ```
   (Migrations `001`–`026` are idempotent and already recorded on `jd_workspace`.)
4. Restart the single Node.js application in MilesWeb.
5. Verify health endpoints:
   - `https://jdsolutionss.com/api/health` → `200`
   - `https://jdsolutionss.com/workspace/health` → `200` (`database: "connected"`)

## 4. Post-Deployment Smoke Checks
1. `GET https://jdsolutionss.com/` → `200` (Main Website & `/sitemap.xml` preserved)
2. `GET https://jdsolutionss.com/workspace/health` → `200` (`database: "connected"`)
3. `GET https://jdsolutionss.com/workspace/login` → `200`
4. `GET https://jdsolutionss.com/workspace/css/workspace.css` → `200`
5. Verify private upload directories (`workspace/uploads/...`) are NOT served over HTTP (`404`).
6. Sign in as each role (SA, HR, PM, Employee, Intern) and confirm all redirects stay under `/workspace/*`.

## 5. Rollback Procedure
1. Switch the MilesWeb deployment back to the previous release commit and restart the single Node.js process.
2. Main website MongoDB data is untouched. If needed, restore `jd_workspace` from the pre-deploy `mysqldump` backup.
