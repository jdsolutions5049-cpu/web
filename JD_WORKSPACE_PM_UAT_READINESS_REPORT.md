# JD WorkSpace — PM Ecosystem UAT Gate & Super Admin Protection Review

**Date:** 2026-12-13  
**Branch:** `feature/jd-workspace-phase-2`  
**Gate Status:** **READY FOR PM UAT** (`PM-UAT-GAP-001` resolved & verified; Phase 5 Team Lead Dashboard NOT started, per directive).

---

## A. Super Admin Freeze Verification & Git Diff Review
- **Protected Files Audited:** `workspace/views/dashboard.ejs`, `workspace/controllers/dashboardController.js`, `workspace/middleware/auth.js`, `workspace/routes/web.js`, and shared models/services.
- **Dashboard & Controller Isolation:**
  - `dashboardController.js`: `if (roleKey === 'super_admin')` block (lines 125–395) was **untouched** during Phases 0–4; only `else if (roleKey === 'project_manager')` was expanded.
  - `dashboard.ejs`: `if (roleKey === 'super_admin' && metrics)` block (lines 11–268) was **untouched**; only `else if (roleKey === 'project_manager')` was updated.
  - `middleware/auth.js`: Super Admin navigation group was **untouched**; only `{ label: 'Project Messages', path: '/work/messages', icon: 'bi-chat-dots' }` was added to `Work & Delivery`.
  - `routes/web.js`: All `/admin/*` Super Admin routes remain intact.
- **Visual Baseline Comparison:** All 45 JD Solutions brand screenshots in `qa-evidence/screenshots/` remain preserved and identical.

---

## B. Project Manager Account Workflows (Scenarios A, B, C)
1. **Scenario A (HR creates PM candidate → Owner approves → credentials sent):** **VERIFIED** via `hrController.createEmployee` → `adminController.approveEmployee` (transactional approval, 24h cryptographically random temporary password, AES-256-GCM encrypted `EmailQueue` payload, `mustChangePassword: true`).
2. **Scenario B (Super Admin directly creates & activates PM):** **VERIFIED** via `superAdminController.addHrUser` (`POST /admin/users/create-person` with `initialRole: 'project_manager'`).
3. **Scenario C (Existing Employee receives PM role):** **VERIFIED** via `superAdminController.assignRoleToUser` (`POST /admin/users/assign-role`), preserving User ID, joining date, and account history without duplicate accounts or unnecessary password resets.

---

## C. Project Allocation & Replacement Email Trace
- **Verified Path:** `superAdminController.createProjectControl` (line 634) & `updateProjectControl` (line 1052) → `enqueueEmail({ templateKey: 'project_assigned' | 'project_update' })` → `EmailQueue` + `EmailDeliveryLog`.
- **External SMTP Note:** Local environment does not have live external SMTP provider credentials configured; queue/delivery logging and retry logic (`Retry Pending` → `Accepted`) are verified via mocked transport in `super_admin_phase1.test.js`, while real provider delivery remains **NOT VERIFIED** without live SMTP credentials.
- **Fix Applied (`PM-UAT-GAP-001` — RESOLVED & VERIFIED):**
  - **Root Cause:** `createProjectControl` and `updateProjectControl` in `workspace/controllers/superAdminController.js` previously passed `/admin/projects/${project.id}` (a Super Admin-only route returning `403` to PMs) in `projectUrl` and `Notification.linkPath`, and `createProjectControl` did not create an in-app `Notification` for the appointed PM.
  - **Files Changed:** `workspace/controllers/superAdminController.js` (`createProjectControl`, `updateProjectControl`), `workspace/tests/pm_ecosystem.test.js`.
  - **Corrected PM Route:** `${getWorkspaceBaseUrl()}/projects/${project.id}` (canonical PM-accessible `workController.projectDetail` route; outgoing replaced PM receives `/projects` list link so no removed-project link is sent).
  - **Idempotency & Replacement:** Added `idempotencyKey` (`prj_alloc_*`, `prj_pm_replace_in_*`, `prj_pm_replace_out_*`) to `enqueueEmail` and `dedupeKey` to `Notification.findOrCreate` so retries and non-PM edits never duplicate allocation emails or notifications.
  - **Verification:** Verified in `pm_ecosystem.test.js` (HTTP `200` for assigned PM, `403` for unauthorized PM2 and unassigned user, `403` for outgoing PM after replacement, unread notification visible in `/workspace/notifications`, and exact single-row `EmailQueue` / `Notification` counts).
  - **Remaining Limitation:** External SMTP provider delivery remains **NOT VERIFIED** locally (verified through `EmailQueue` + `EmailDeliveryLog` + mocked transport).

---

## D. Task Assignment, Reassignment & Reminder Emails
- **Verified in `pm_ecosystem.test.js` & `super_admin_phase1.test.js`:**
  - `POST /work/tasks` by PM creates task with `teamId`, `teamLeadUserId`, `instructions`, `acceptanceCriteria`, `dependencies`, and queues `task_assigned` email + in-app notification to assignee.
  - `POST /work/tasks/:id/reassign` by PM resets `reminder24hSentAt: null` and `overdueAlertSentAt: null` (cancelling obsolete reminders for the previous assignee) and queues `task_reassigned` emails + in-app notifications to both previous and new assignees.
  - `POST /work/tasks/:id/edit` updates priority/deadline/instructions and resets reminder flags when `dueDate` changes.
  - 24h and overdue idempotency (`task_24h_*`, `task_overdue_*`) verified in `super_admin_phase1.test.js`.

---

## E. Multiple Team Leads & Scoped Permissions
- **Verified in `pm_ecosystem.test.js`:**
  - PM creates 3 separate Teams (`Development Team`, `Data Team`, `QA Team`) in Project A and appoints 3 Primary Team Leads (plus assigns 1 Team Lead to 2 permitted teams).
  - One Team has 1 active `teamLeadId` at a time; replacement records `appointedBy`, `appointedAt`, `AuditLog`, and queues `team_lead_appointed` emails to incoming/outgoing leads.
  - Team Lead receives **HTTP 403** when attempting to create tasks (`POST /work/tasks`), reassign tasks (`POST /work/tasks/:id/reassign`), or add project members (`POST /projects/:id/members`).
  - Team Lead appointment in Project A does not grant company-wide or Project B permissions.

---

## F. Project Official Documents (Audience-Based Sharing)
- **Verified in `pm_ecosystem.test.js` & `super_admin_phase1.test.js`:**
  - Supports `ProjectTeam`, `SelectedTeam`, `EntireProject`, `OwnerShare`, `SelectedMembers`, `PrivateDraft`.
  - Server-side `canAccessOfficialDocument` enforced on `GET /projects/official-docs/:docId/download`:
    - Selected Team member gets `200`; member of another team gets `403`.
    - `PrivateDraft` returns `403` to everyone except the uploader.
    - Member removal (`POST /projects/:id/members/:userId/remove`) destroys `ProjectDocumentGrant` & `TeamMember` rows, revoking subsequent downloads (`403`).

---

## G. Project Messaging Permissions
- **Verified in `pm_ecosystem.test.js`:**
  - Default `project_chat` and per-team `team_chat` conversations are scoped to active project/team members.
  - Cross-project DM (`POST /work/messages/dm` from Project B user targeting Project A member) returns **HTTP 403**.
  - Member removal sets `isActive: false, removedAt` on `ProjectConversationParticipant`, causing subsequent `POST /work/messages/:convId/send` to return **HTTP 403**.
  - Private DMs (`direct_message`) require explicit active participation and are never inherited by replacement PMs or Team Leads.

---

## H. PM Dashboard & Workspace Screenshots (`qa-evidence/pm-screenshots/`)
Captured **9** headless Chrome screenshots via self-cleaning fixture (`overflow: false` and `err: null` on all 9):
- `pm-dashboard_1440px.png`, `pm-dashboard_390px.png`
- `pm-projects_1440px.png`, `pm-projects_390px.png`
- `pm-project-detail_1440px.png`, `pm-project-detail_390px.png`
- `pm-messages_1440px.png`, `pm-messages_390px.png`
- `pm-reports_1440px.png`

**Minor Observations Found:**
- `PM-UAT-GAP-002` (Low): `workController.projectDetail` passes `scope` as an EJS view local, which triggers an EJS 3 deprecation warning (`scope option is deprecated and will be removed in EJS 3`); rename to `projectScopeInfo` before EJS 3 upgrade.
- `PM-UAT-GAP-003` (Low): `views/work/messages.ejs` uses an inline `grid-template-columns` style on the 3-pane container; moving it to a CSS class in `workspace.css` will make `1024px`/`768px` tablet stacking cleaner.

---

## I. Migration 019 & All 7 Test Suites
- `019_pm_team_lead_ecosystem.js` is strictly additive (`teams`, `tasks`, `project_official_documents`, `project_risks`, plus 5 new tables); existing data preserved.
- All **7** Workspace test suites executed and **PASSED**:
  - `workspace/tests/pm_ecosystem.test.js`: **PASSED**
  - `workspace/tests/super_admin_phase1.test.js`: **PASSED**
  - `workspace/tests/regression.test.js`: **PASSED**
  - `workspace/tests/milestone1.test.js`: **PASSED**
  - `workspace/tests/milestone2.test.js`: **PASSED**
  - `workspace/tests/milestone3.test.js`: **PASSED**
  - `workspace/tests/milestone4.test.js`: **PASSED**
