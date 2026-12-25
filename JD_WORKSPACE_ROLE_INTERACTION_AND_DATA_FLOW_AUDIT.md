# JD WorkSpace — Role Interaction, Task Lifecycle & Data Flow Audit

> **Audit Mode:** Strictly READ-ONLY code, model, route, service, and test inspection. No files edited, no database changes, no screenshots captured.

---

## Executive Summary

JD WorkSpace enforces **one canonical `User.id` identity** across seven principal global roles (`super_admin`, `hr`, `project_manager`, `team_lead`, `mentor`, `employee`, `intern`) combined with **project-specific governance** (`Project.projectManagerId`, `ProjectMember`, `Team.teamLeadId`, `TeamMember`).

- **What is solid & verified:** Project allocation/replacement notifications (`superAdminController.js`), PM project/team/member/task creation boundaries (`workController.js`, `taskController.js`, `projectScopeService.js`), strict `eligibleProjectMembers`/`eligibleTeamLeads` enforcement, official document audience/grants & revocation on member removal, scoped project messaging, and HR-only leave approval routing.
- **Key gaps before Team Lead Dashboard Phase 5:**
  1. `taskController.updateTaskStatus` checks global role (`team_lead`/`project_manager`) instead of verifying `getUserProjectScope` on `task.projectId` (cross-project review IDOR risk if a TL/PM guesses another project's task ID).
  2. `workforceController.reviewDeliverable` lacks `getUserProjectScope` project-ownership verification, `AuditLog` recording, and submitter notification/email.
  3. `taskController.editTask` enqueues `task_updated` email to the assignee, but omits an in-app `Notification` and omits Team Lead notification on priority/deadline changes.
  4. `superAdminController.updateProjectControl` updates priority/deadline/status with `AuditLog`, but only triggers PM email/in-app notification when `projectManagerId` changes (not on deadline/hold/status-only changes).
  5. Team Lead does not yet have a dedicated dashboard (`dashboardController.js` falls into generic non-PM/non-SA view).

---

## 1. Role Responsibility Matrix

| Global Role / Appointment | Core Authority | Explicit Restrictions | Status |
|---|---|---|---|
| **Super Admin** (`super_admin`) | Company Owner Control Room, create/reassign Projects, approve Scope Changes, User/Role governance, Audit Trail, SMTP, Global Analytics | Excluded from ordinary `Add Project Member` & `Primary Team Lead` selectors (`projectScopeService.js`) | **Verified in code/tests** |
| **Project Manager** (`project_manager` + `Project.projectManagerId`) | Manage assigned projects, create Project Teams, appoint Primary Team Leads, add/remove members (except self), create/assign/reassign/edit Tasks, review deliverables, log RAID, request Scope Changes, scoped Direct Notifications & Project Analytics | Cannot create Projects (`403`), Clients (`403`), Global Teams (`403`), or Company Announcements (`403`); cannot export HR CSVs (`403`); cannot self-approve leave | **Verified in code/tests** |
| **Team Lead** (`team_lead` + `Team.teamLeadId`) | Monitor team tasks, review/approve/request revision on tasks (`updateTaskStatus`), log comments/blockers, review daily reports, view Team Availability | Cannot create/reassign tasks (`403` in `createTask`/`reassignTask`), cannot create teams or add/remove project members (`403`), cannot approve leave (`403`) | **Verified in code/tests** (needs dedicated Dashboard + project-scope check in `updateTaskStatus`) |
| **Employee** (`employee`) | Personal `My Day`, Attendance/Breaks, `My Shift`, Leave Requests, view assigned project/team docs/chats, submit task work & deliverables, Time Logs, Daily Reports | Cannot create/reassign tasks, cannot self-approve tasks (`403` in `updateTaskStatus`), cannot manage project teams | **Verified in code/tests** |
| **Intern** (`intern`) | Same execution scope as Employee plus Learning Hub, Evaluations, Mentor visibility, Certificates/PPO | Cannot self-approve tasks (`403`), cannot manage projects/teams, leave routes to HR | **Verified in code/tests** |
| **HR** (`hr`) | Candidates, Interns, Employees, Batches/Domains, Departments, Shifts, Clients (`POST /work/clients`), Global Teams (`POST /work/teams`), Announcements, Leave Approval for PM/TL/Mentor/Employee/Intern | Cannot approve own HR leave (routes to Super Admin); cannot grant `super_admin` role | **Verified in code/tests** |
| **Mentor** (`mentor`) | Assigned Interns, Evaluations, Learning guidance, Daily Reports review, Direct Notifications to assigned interns | Cannot manage project teams or approve leave | **Verified in code/tests** |

---

## 2. Super Admin ↔ PM Visibility Matrix

| Action & Actor | DB Tables Updated | Super Admin Visibility | PM Visibility | Notification / Email | Audit Trail |
|---|---|---|---|---|---|
| **SA creates Project & assigns PM** (`superAdminController.createProjectControl`) | `projects`, `project_members`, `email_queue`, `notifications`, `audit_logs` | Portfolio (`/admin/projects`), Project Control (`/admin/projects/:id`), Dashboard KPIs | Assigned Projects (`/projects`), Project Detail (`/projects/:id`), PM Dashboard | PM gets `project_assigned` email + in-app `Notification` (`/projects/:id`, idempotent) | `PROJECT_CREATED` (**Verified**) |
| **SA replaces PM / pauses / changes deadline** (`superAdminController.updateProjectControl`) | `projects`, `project_members` (old PM `Project Manager` row removed), `notifications`, `email_queue`, `audit_logs` | `/admin/projects/:id`, Dashboard, Audit Trail | Incoming PM sees project immediately; Outgoing PM gets `403` on `/projects/:id`. Priority/deadline/status updates reflect live on PM Dashboard & `/projects/:id` | **Verified** on PM replacement (`prj_pm_replace_in_*` / `out_*`); **Missing** email/in-app notification on deadline/status-only changes | `PROJECT_CONTROL_*` with `previousValue`/`newValue` (**Verified**) |
| **PM creates Team / appoints Team Lead / adds Member** (`workController.js`) | `teams`, `project_members`, `team_members`, `project_conversations`, `email_queue`, `notifications`, `audit_logs` | Visible live in `/admin/projects/:id` & `/admin/audit-logs` | Live in `/projects/:id` Teams tab & PM Dashboard `Team Lead Execution View` | Incoming/replaced Team Lead gets `team_lead_appointed` email; team member gets `team_membership_changed` email + `Notification`. No SA email (monitoring only) | `PROJECT_TEAM_CREATED`, `TEAM_LEAD_APPOINTED`, `PROJECT_TEAM_MEMBER_ADDED` (**Verified**) |
| **PM updates project progress / logs RAID** (`workController.updateProjectProgress`, `opsExtensionsController.createRisk`) | `projects`, `project_risks`, `audit_logs` | Visible live in `/admin/projects/:id`, `/admin/projects`, `/ops/risks` | Live in `/projects/:id` & `/ops/risks` | Monitoring only (no SA notification) | `PROJECT_UPDATED` (**Verified**; `createRisk` has no `AuditLog` — minor gap) |
| **PM requests Material Scope Change** (`workController.requestScopeChange`) | `approval_requests`, `audit_logs` | Appears in `/admin/approvals` (Approval Center) & `/admin/projects/:id` | Shows `Pending` in `/projects/:id` RAID & Scope tab | Visible in SA Approval Center (**Implemented**, email to SA not verified) | Audited |
| **PM removes Project Member** (`workController.removeProjectMemberScoped`) | `project_members`, `team_members`, `teams` (`teamLeadId: null`), `project_document_grants`, `project_conversation_participants` (`isActive: false`), `tasks` (reminders reset) | Visible in `/admin/projects/:id` & `/admin/audit-logs` | Live in `/projects/:id`; open tasks remain in PM queue | Removed user immediately loses doc downloads & chat (`403`) | Audited (**Verified**) |

---

## 3. Task Lifecycle Matrix (`taskController.js` + `mailService.js`)

| Lifecycle Stage | Authorized Actor | DB Fields / Tables Updated | Previous / New Preserved | PM / TL / Assignee / SA Visibility | Email & In-App Notification | Audit Entry |
|---|---|---|---|---|---|---|
| **1. Task Created (Unassigned Draft)** | Assigned PM (`canCreateTasks`) | `tasks` (`status: 'Backlog'`, `teamId`, `teamLeadUserId`, `assigneeUserId: null`) | New row | PM & SA see in `Backlog`; TL sees team task; no assignee | **None** (no premature assignment email) (**Verified**) | `TASK_CREATED` |
| **2. Task Created & Assigned** | Assigned PM (`canCreateTasks`) | `tasks` (`status: 'To Do'`, `assigneeUserId`, `teamId`, `teamLeadUserId`, `reviewerUserId`) | New row | PM & SA see project task; TL sees in team tasks; Assignee sees in `/work/tasks` & `My Day` | Assignee gets `task_assigned` email + in-app `Notification` (**Verified**). Team Lead is **not** separately notified | `TASK_CREATED` |
| **3. Priority / Deadline / Instructions Edited** | Assigned PM (`canAssignTasks`) | `tasks` (`priority`, `dueDate`, `description`, `instructions`, `reminder24hSentAt: null`, `overdueAlertSentAt: null`) | `previousValue` & `newValue` in `AuditLog` | Updated live for all 4 roles; obsolete reminder flags cleared | Assignee gets `task_updated` email (**No** in-app `Notification` in `editTask` — minor gap) | `TASK_UPDATED` |
| **4. Task Reassigned** | Assigned PM (`canAssignTasks`) | `tasks` (`assigneeUserId`, reminder flags reset) + `task_reassignments` (`fromUserId`, `toUserId`, `reason`) | `TaskReassignment` row + `AuditLog` | PM/TL/SA see new assignee; old assignee loses ownership | Both new and previous assignees get `task_reassigned` email + in-app `Notification` (**Verified**) | `TASK_REASSIGNED` |
| **5. Work Started / Progress / Blocked** | Assignee or authorized reviewer (`updateTaskStatus`) | `tasks.status` (`In Progress`, `Blocked`), `tasks.blockedReason` | `AuditLog` | Live on Kanban, `/projects/:id`, PM Dashboard `Needs Your Attention` | No automatic email on `In Progress` / `Blocked` | `TASK_STATUS_UPDATED` |
| **6. Overdue Reminders** | System Scheduler (`mailService.runScheduledReminders`) | `tasks.reminder24hSentAt`, `tasks.overdueAlertSentAt`, `email_queue` | Timestamp flags prevent duplicates | Appears in PM Dashboard & `tasks.ejs` Overdue badge | Idempotent 24h & overdue reminders (**Verified** in `super_admin_phase1.test.js`) | Queue log |
| **7. Deliverable Submitted / Work Submitted** | Assignee (`submitTaskWork`) or deliverable upload (`workforceController`) | `tasks` (`status: 'Under Review'`, `submissionUrl`, `githubRepoUrl`, `prUrl`) / `project_deliverables` | Preserved in `tasks` / `project_deliverables` | PM (`Pending Reviews`), TL, SA see `Under Review` | `submitTaskWork` queues `task_submission` email to reviewer & submitter + reviewer `Notification` (**Verified**) | `TASK_SUBMITTED_FOR_REVIEW` |
| **8. Review: Revision / Approval / Completed** | Reviewer (`PM`, `TL`, `Mentor`, `SA`; self-approval `403` for Employee/Intern) | `tasks` (`status`, `reviewFeedback`, `approvedBy`, `approvedAt`) | `AuditLog` (`TASK_STATUS_UPDATED`) | Live across `/work/tasks`, `/projects/:id`, PM Dashboard | Assignee gets `task_submission` email + in-app `Notification` (**Verified**) | `TASK_STATUS_UPDATED` (Note: `reviewDeliverable` lacks project-scope check & audit/notif) |

---

## 4. Team Lead ↔ Employee/Intern Interaction
- **Project-Specific Appointment (`Team.teamLeadId`):** Distinct from global `team_lead` role. One Project can have multiple Teams, each with one Primary Team Lead.
- **What Team Lead CAN do today:** View assigned project/team, monitor team tasks, update/review/approve/request revision on tasks (`updateTaskStatus`), review daily stand-ups (`reportsPage`), view Team Availability (`work/availability`), participate in `# Team Chat` / `# Project Chat` / DMs.
- **What Team Lead CANNOT do (`403` Enforced):** Cannot create or reassign tasks (`createTask`, `reassignTask`), cannot edit task priority/deadline/instructions (`editTask`), cannot create teams or add/remove project members (`createProjectTeam`, `addProjectMember`, `removeProjectMemberScoped`), cannot approve leave (`403`).
- **Missing Dedicated Experience:** Team Lead still shares generic non-PM/non-SA dashboard rendering in `dashboardController.js` (deferred to Team Lead Dashboard Phase 5).

---

## 5. Email and Notification Trigger Matrix
- **SMTP Transport Handling:** `mailService.js` encrypts transient credential payloads (`AES-256-GCM`), purges after delivery, prevents duplicates via `idempotencyKey` / `dedupeKey`, and records `Accepted` (never falsely labeled `Delivered` without provider webhook confirmation).
- **Verified Triggers:** Project allocation (`project_assigned`), PM replacement (`project_assigned` + `project_update`), Team Lead appointment (`team_lead_appointed`), Team membership (`team_membership_changed`), Task assigned (`task_assigned`), Task updated (`task_updated`), Task reassigned (`task_reassigned`), Task submitted/reviewed (`task_submission`), Scheduled 24h/overdue reminders, PM direct scoped notifications (`POST /notifications/direct`).
- **Gaps Found:** `editTask` does not emit an in-app `Notification`; `updateProjectControl` does not notify PM on deadline/status-only changes; `reviewDeliverable` does not emit email/in-app notification.

---

## 6. Database Tables and Relationships
- **Core Identity & RBAC:** `users` (`id` canonical), `roles`, `user_roles`, `employees` (`user_id`), `interns` (`user_id`), `departments`, `designations`.
- **Projects & Teams:** `clients`, `projects` (`project_manager_id`, `client_id`), `project_members` (`project_id`, `user_id`), `teams` (`project_id`, `team_lead_id`), `team_members` (`team_id`, `user_id` — alias `teamMemberships`).
- **Execution & Governance:** `sprints`, `tasks` (`project_id`, `team_id`, `team_lead_user_id`, `assignee_user_id`, `reviewer_user_id`), `task_reassignments`, `project_milestones`, `project_deliverables`, `project_risks`, `project_official_documents`, `project_document_grants`, `project_document_access_logs`, `project_conversations`, `project_conversation_participants`, `project_messages`, `approval_requests`, `meetings`, `meeting_decisions`.
- **Operations & Audit:** `attendance_logs`, `attendance_breaks`, `user_shift_assignments`, `leave_requests`, `daily_reports`, `task_time_logs`, `notifications`, `email_queue`, `audit_logs`.

---

## 7. Dashboard Data Refresh / Consistency
- **PM Dashboard (`dashboardController.js`):** Queries live MySQL tables (`Project`, `Team`, `Task`, `ProjectRisk`, `ApprovalRequest`, `ProjectDeliverable`, `AttendanceLog`, `DailyReport`, `Notification` with `deletedAt: null, dismissedAt: null`).
- **Attendance Consistency:** `checkIn -> startBreak -> endBreak -> checkOut` updates `AttendanceLog` (`status`, `workingHours`, `netWorkingHours`), immediately reflected in `My Day` (`/dashboard`) and `Monthly Attendance %` (`/hr/attendance`, excluding `Holiday`/`Weekend`/`On Leave`).

---

## 8. Permission and Security Gaps (Found in This Audit)
1. **Cross-Project Review Gap (`taskController.updateTaskStatus` — Critical/High):** Checks global `hasAnyRole(req, 'super_admin', 'project_manager', 'team_lead', 'mentor')` without verifying `getUserProjectScope` on `task.projectId`. A `team_lead` or `project_manager` from Project A could submit a `POST` to `/work/tasks/:id/status` for a task in Project B.
2. **Cross-Project Deliverable Review Gap (`workforceController.reviewDeliverable` — High):** Route `/work/deliverables/:id/review` lacks `getUserProjectScope` verification on `item.projectId`, plus lacks `AuditLog` and submitter notification.
3. **Minor Notification/Audit Gaps:** `taskController.editTask` omits in-app `Notification`; `superAdminController.updateProjectControl` omits PM notification on deadline/status-only edits; `opsExtensionsController.createRisk` omits `AuditLog`.

---

## 9. Broken or Missing Workflows
- **Dedicated Team Lead Dashboard:** Intentionally not started yet (Phase 5).
- **PM Deadline/Hold Notification from Super Admin Control:** Missing when `projectManagerId` stays unchanged.

---

## 10. Critical Issues vs Minor Issues
- **Critical / High (Fix before Team Lead Phase 5):**
  1. Add `getUserProjectScope` project-membership/lead check inside `taskController.updateTaskStatus`.
  2. Add `getUserProjectScope` project-manager/lead check + `AuditLog` + notification inside `workforceController.reviewDeliverable`.
- **Minor:**
  1. Add `notifyTaskInApp` in `taskController.editTask`.
  2. Add PM `Notification` on `updateProjectControl` deadline/status changes.
  3. Add `AuditLog` in `opsExtensionsController.createRisk`.
  4. Owner decision needed on `PM-UAT-023` (`Aditi Patil` `#284` vs `#895` identity confirmation) and whether Team Leads should receive automatic in-app notifications when PM assigns a task to their team.

---

## 11. Readiness Assessment for Team Lead Dashboard (Phase 5)
**Verdict: CONDITIONALLY READY — Fix the 2 High-Priority Cross-Project Scoping Guards First.**
The underlying schema (`teams.team_lead_id`, `tasks.team_id`, `tasks.team_lead_user_id`), `getUserProjectScope` (`ledTeamIds`, `isTeamLeadInProject`), and PM boundaries are already in place. Resolving `updateTaskStatus` and `reviewDeliverable` project-scope checks before building the Team Lead Dashboard ensures Team Leads only act on their assigned teams/projects.

---

## 12. Pre-Team-Lead Security & Workflow Closure (Verified)

All five targeted pre-Team-Lead security and workflow closures have been implemented and verified across all 7 test suites while preserving Super Admin UI/logic untouched:

| Closure Item | Files Changed | Behavior Implemented | Verification |
|---|---|---|---|
| **A. Task Status Authorization** | `workspace/controllers/taskController.js` (`updateTaskStatus`) | Resolves `getUserProjectScope(req.wsUser.id, task.projectId, req.wsUser.roles)`. `super_admin` retains global control; `project_manager` restricted to assigned projects (`scope.isAssignedPm`); `team_lead` restricted to tasks in their `ledTeamIds`/`teamLeadUserId`; `mentor` restricted to `scope.isProjectMember`; `employee`/`intern` restricted to own `assigneeUserId` & non-reviewer transitions. Cross-project/cross-team/forged attempts return HTTP `403`. | Verified in `pm_ecosystem.test.js` (PM own `302` / other `403`; TL own team `302` / other team `403`; Employee own `302` / other `403`; Super Admin `302`). |
| **B. Deliverable Review Authorization** | `workspace/controllers/workforceController.js` (`reviewDeliverable`) | Resolves `item.projectId` from `ProjectDeliverable` DB record and `getUserProjectScope`; enforces `scope.isSuperAdmin \|\| scope.isAssignedPm` (or Team Lead on linked `taskId` in `ledTeamIds`). Cross-project reviews return HTTP `403`. Records `AuditLog` (`DELIVERABLE_REVIEWED`) and deduplicated submitter in-app `Notification` (`deliv_rev_*`). | Verified in `pm_ecosystem.test.js` (`302` own project + `AuditLog` + `Notification`; `403` cross-project). |
| **C. `editTask` In-App Notification** | `workspace/controllers/taskController.js` (`editTask`) | Tracks actual `changedFields`; sends `task_updated` email + `notifyTaskInApp` (`Task Updated: <code/>`) only when material fields change. Unchanged retries do not duplicate notifications. | Verified in `pm_ecosystem.test.js` (`count === 1` after change & unchanged retry). |
| **D. Risk Creation Audit Trail** | `workspace/controllers/opsExtensionsController.js` (`createRisk`) | Records `PROJECT_RISK_CREATED` `AuditLog` with actor, `projectId`, `targetId`, `itemType`, `title`, `severity`, `ownerUserId`, `dueDate`, `status`. | Verified in `pm_ecosystem.test.js`. |
| **E. Team Lead Assignment Awareness** | `workspace/controllers/taskController.js` (`createTask`, `notifyTaskInApp`) | Sends deduplicated operational heads-up `Notification` (`task_tl_heads_up_<taskId>_<leadId>`) to the team's Primary Team Lead without sending employee `task_assigned` emails or granting reassignment permission. | Verified in `pm_ecosystem.test.js`. |
| **F. Super Admin PM-Notification on Deadline/Hold Edits** | `workspace/controllers/superAdminController.js` (`updateProjectControl`) | **NOT MODIFIED.** Recorded as **`OWNER APPROVAL REQUIRED`**; existing Super Admin logic & UI remain untouched. | Preserved (`super_admin_phase1.test.js` exit `0`). |

### Automated Test Suite Results (All 7 Suites Exit Code `0`)
- `node workspace/tests/pm_ecosystem.test.js` — **Exit Code `0`**
- `node workspace/tests/super_admin_phase1.test.js` — **Exit Code `0`**
- `node workspace/tests/regression.test.js` — **Exit Code `0`**
- `node workspace/tests/milestone1.test.js` — **Exit Code `0`**
- `node workspace/tests/milestone2.test.js` — **Exit Code `0`**
- `node workspace/tests/milestone3.test.js` — **Exit Code `0`**
- `node workspace/tests/milestone4.test.js` — **Exit Code `0`**

**Team Lead Dashboard Readiness Verdict:** **READY FOR TEAM LEAD DASHBOARD PHASE 5** (pending Owner go-ahead).

---

## 13. Owner-Approved Super Admin Project Update Notification (`superAdminController.updateProjectControl`)

- **Approval Status:** **OWNER APPROVAL GRANTED** (Backend-only notification change; Super Admin UI/EJS/CSS/JS untouched).
- **Implementation (`workspace/controllers/superAdminController.js`, lines 1133–1168):**
  - When `projectManagerId` remains unchanged and Super Admin modifies `targetDate` (deadline), `status` (lifecycle), or Hold/Resume (`pause`/`resume`), creates **one consolidated in-app `Notification`** for the persisted `project.projectManagerId` only.
  - Includes `project.name`, `project.projectCode`, changed fields & new values, IST timestamp (`formatIstTimestamp`), and authorized link `/projects/:id` (never `/admin/*`).
  - Uses `Notification.findOrCreate` with `dedupeKey: prj_sa_upd_<projectId>_<pmId>_<changedFields>` so retries or unchanged values create zero duplicates.
  - Does not send emails and does not notify unrelated project members.
  - Preserves existing PM replacement email + in-app notification flow (`prj_pm_replace_in_*` / `out_*`) and `AuditLog` entries.
- **Automated Verification (`workspace/tests/pm_ecosystem.test.js`):**
  - Verified deadline-only change, status/Hold (`pause`) & Resume (`resume`), `/projects/:id` link, zero member notifications, zero email sends, and zero duplicates on unchanged retry.

---

## 14. Event-Level Notification Deduplication & Team Lead Dual Responsibility Closure

### A. Event-Level Super Admin Project Update Notification Deduplication
- **`workspace/services/auditService.js` (`recordAuditEvent`):** Now returns the persisted `AuditLog` instance (`created`).
- **`workspace/controllers/superAdminController.js` (`updateProjectControl`):** Captures `const auditEntry = await recordAuditEvent(...)` and uses `dedupeKey = \`prj_sa_upd_evt_\${auditEntry.id}\`` whenever `changedParts.length > 0` (`targetDate`, `status`, Hold/Resume `pause`/`resume`).
  - **Why this supports both retries and future legitimate updates:** Because `changedParts` compares submitted values against `prev` loaded from MySQL, retrying an already-persisted update produces `changedParts.length === 0` (zero duplicate notifications). Any later genuine change (including `20 -> 25 -> 30 -> 25`) creates a new `AuditLog.id`, generating a distinct `prj_sa_upd_evt_<auditId>` notification while preventing duplicate inserts for that event via `Notification.findOrCreate`.

### B. Team Lead Dual Responsibility (Leadership + Individual Task Execution)
- **PM → Team Lead Assignment (`taskController.createTask`, `work/tasks.ejs`, `work/project-detail.ejs`):** Primary Team Lead is selectable as `assigneeUserId` (with `teamLeadUserId` mapped to the same lead). `createTask` validates `selectedTeam` belongs to `project.id` and `assigneeUserId` is a member or `teamLeadId` of `selectedTeam`, sending `task_assigned` email + in-app notification without duplicate heads-up notifications.
- **Self-Approval Prevention & Cross-Team Isolation (`taskController.js`, `workforceController.js`):**
  - `updateTaskStatus` blocks Team Lead / Mentor self-approval (`REVIEWER_ONLY_STATUSES` blocked with `403` when `assigneeUserId === req.wsUser.id` unless `super_admin` or `isAssignedPm`).
  - `reviewDeliverable` blocks Team Lead self-approval of own deliverables (`403` when `submittedBy === req.wsUser.id` unless `super_admin` or `isAssignedPm`).
  - `listTasks` and `taskDetail` enforce team-scoped visibility so a Team Lead cannot access another team's task via `/work/tasks/:id` (`403`).
- **PM Dashboard Distinction (`dashboardController.js`, `views/dashboard.ejs`):** `Team Lead Execution View` now displays `Lead Own (Done/Total)` separately from `Team Tasks (Done/Total)` without duplicate counting.

---

## 15. Dynamic Team Lead Appointment, Removal & Unified Employee/Intern Workspace

### Lifecycle & Architecture
- **Unified Identity:** No separate Team Lead login or duplicate dashboard. An active Employee or Intern (`User.id`) is appointed via `Team.teamLeadId` (`appointedBy`, `appointedAt`), keeping their existing password, email, employment profile, attendance, shifts, leave, tasks, deliverables, and time logs.
- **Immediate Permission Refresh (`workspace/middleware/auth.js`):** `requireWorkspaceAuth` queries live `Team.findAll({ where: { teamLeadId: user.id, status: 'active' } })` on every request, attaching `req.wsUser.ledTeams` and `res.locals.wsLedTeams`, and toggling `My Team` (`/work/my-team`) in `buildGroupedNavigation`.
- **PM Management (`workspace/controllers/workController.js`, `views/work/project-detail.ejs`):**
  - `appointTeamLead` (`POST /projects/:id/teams/:teamId/team-lead`): assigns or replaces Primary Team Lead transactionally, preserves history in `AuditLog` (`TEAM_LEAD_APPOINTED`), and notifies incoming/outgoing leads.
  - `removeTeamLead` (`POST /projects/:id/teams/:teamId/team-lead/remove`): sets `team.teamLeadId = null` transactionally while preserving `User`, `Employee`/`Intern`, `TeamMember`, `ProjectMember`, tasks, deliverables, attendance, and audit history; records `TEAM_LEAD_REMOVED` `AuditLog` and notifies removed lead (`/dashboard`).
- **Scoped Team Operations (`GET /workspace/work/my-team`, `workController.myTeamOperations`, `views/work/my-team.ejs`):** Returns `403` when the user has no active `Team.teamLeadId` appointment or requests an unappointed `?teamId=`. Separates `My Work — Tasks Assigned to Me` from `My Team — Team Member Tasks` without duplicate counting.

---

## 16. Legacy Global `team_lead` Dashboard Branch Removal (Final Six-Dashboard Architecture)

- **Legacy Role Inspection (Local MySQL `jd_workspace`):** Queried `users` joined with `roles.slug = 'team_lead'` — **0** existing users in the database held the legacy global `team_lead` role (so no legacy-only orphaned accounts exist).
- **Removed 7th Dashboard Branch (`workspace/controllers/dashboardController.js`, `workspace/views/dashboard.ejs`):**
  - Removed the standalone `else if (roleKey === 'team_lead')` branch and its unscoped global `Task.count` / `Sprint.findAll` / `DailyReport.findAll` queries.
  - Replaced `roleKey` resolution with `DASHBOARD_PRECEDENCE = ['super_admin', 'hr', 'project_manager', 'mentor', 'employee', 'intern']`, falling back to `intern` (if `Intern` profile exists) or `employee` if a legacy `team_lead`-only account is ever encountered.
- **Resulting Six-Dashboard Architecture:**
  1. Super Admin
  2. HR
  3. Project Manager
  4. Mentor
  5. Employee (with dynamic `My Team` when active `Team.teamLeadId` appointment exists)
  6. Intern (with dynamic `My Team` when active `Team.teamLeadId` appointment exists)
- **Verification (`workspace/tests/pm_ecosystem.test.js`):** Verified `tl1` (`['employee', 'team_lead']` with 0 active appointments) receives the Employee dashboard (not `Sprint & Team Execution`), sees no `My Team`, and receives `403` on `/workspace/work/my-team`.

---

## 17. Automatic Project Status, Progress & Super Admin Live Visibility

- **Shared Calculation Service (`workspace/services/projectTrackingService.js`):**
  - `getEligibleProjectTasks`: excludes `Cancelled` tasks and unassigned `Backlog` drafts.
  - `computeTaskTrackingSummary`: computes `percent` (`completedTasks / totalTasks * 100`, `0% / Not Started` when 0 eligible tasks), `inProgressTasks`, `underReviewTasks`, `blockedTasks`, `overdueTasks` (`Approved` & `Completed` count as complete; `Under Review`, `Revision Required`, `Blocked` do not).
  - `deriveLifecycleStatus`: `Planning` (0 eligible tasks) -> `In Progress` (on first assigned task) -> `Completed` (only when all eligible tasks are `Approved`/`Completed`, all milestones are `Completed`, and no deliverables are pending review). Preserves explicit `On Hold` and `Closed` states; `forceResume` restores calculated active state.
  - `recalculateProjectTracking`: atomically locks `Project`, persists `status` + `progressPercent`, and records `PROJECT_AUTO_STATUS_UPDATED` `AuditLog` only on genuine status transitions.
- **Triggers Wired:** `taskController` (`createTask`, `updateTaskStatus`, `reassignTask`, `submitTaskWork`), `workController` (`addMilestone`, `updateMilestoneStatus`, `updateProjectProgress` `resume`), `workforceController` (`submitDeliverable`, `reviewDeliverable`), and `superAdminController` (`updateProjectControl` `resume`, `computeProjectProgress`).
- **PM Project Details (`views/work/project-detail.ejs`):** Removed manual `progressPercent` input and manual status `<select>`; replaced with read-only Overview + explicit `Hold` / `Resume` / `Close` lifecycle controls (`400` on manual progress tamper).
- **Self-Review Check (Section 11):** In `taskController.updateTaskStatus`, `canReviewerApprove = scope.isSuperAdmin || scope.isAssignedPm || (!isAssignee && ...)`. When an ordinary Team Lead, Mentor, Employee, or Intern is both `assigneeUserId` and `reviewerUserId`, `!isAssignee` blocks self-approval (`403`). When the assigned PM (`scope.isAssignedPm`) or Super Admin (`scope.isSuperAdmin`) is also the `assigneeUserId`, existing rules permit final approval on their own project; existing security rules were preserved without silently introducing an exception.

---

## 18. PM Task Assignment, Super Admin Reporting & Independent Approval Workflow

- **Reporting Hierarchy Enforced:** Intern/Employee → Team Lead (coordination) → Project Manager → Super Admin.
- **Super Admin → PM Task Assignment (`taskController.createTask`):** Reuses nullable `Task.teamId` (no fake team/lead needed, no migration). Assigns canonical `pm.id` as `assigneeUserId` and resolves an independent active `super_admin` (`!== assigneeUserId`) as `reviewerUserId`.
- **Absolute Self-Approval Prevention (`taskController.updateTaskStatus`, `workforceController.reviewDeliverable`, `views/work/task-detail.ejs`):**
  - No user (including `project_manager` and `super_admin`) may approve, complete, or request revision on their own assigned task or submitted deliverable (`403`).
  - PM-assigned tasks require an independent `super_admin` reviewer (`403` if PM attempts `editTask`, `reassignTask`, setting `reviewerUserId` to self, or `updateTaskStatus` reviewer transition).
  - `views/work/task-detail.ejs` hides `Reviewer Decision & Status` whenever `isAssignee` is true (showing `Update Progress` + read-only reviewer/approval status instead).
- **Super Admin Review & Approval Center (`adminController.approvalsPage`, `views/admin/approvals.ejs`, `views/admin/project-detail.ejs`):** Submitted PM tasks (`Under Review`) appear in `/workspace/admin/approvals` (`Pending PM Task Reviews`) and link directly to `/workspace/work/tasks/:id` with deduplicated reviewer notifications.
- **Coexistence Preserved:** PM retains full final approval authority for Employee, Intern, and Team Lead submissions where PM is not the assignee.


---

## HR Ecosystem & Dashboard Implementation Update (Migration 020)

- **HR Role Boundaries:** HR manages recruitment (`candidates`, `candidate_interviews`), employee/intern onboarding (`pending_approval` gate), department/position masters, intern duration/extensions/early terminations, primary mentor assignment/reassignment, HR-controlled certificate issuance (no mandatory evaluation/attendance blockers), attendance/non-HR leaves, shifts, and workforce analytics. HR cannot approve accounts, grant `super_admin`, approve HR's own leave, or manage PM project teams/tasks. PPO is removed from HR navigation while historical `ppo_records` are preserved.
- **Department-Based PM Integration:** `projects.department_id` enables default same-department member filtering in `getEligibleProjectStaffUsers` and `work/project-detail.ejs`, while authorized cross-department selection requires explicit override and creates an `AuditLog` (`PROJECT_MEMBER_CROSS_DEPT_ADDED`).
- **Welcome Email & Reminders:** `mailService.js` includes Department, Position, Employment Type, Joining Date, Assigned Mentor (Interns only), Login URL, 24h temporary password, and HR contact—with zero Offer Letter references. `runScheduledReminders()` dispatches idempotent 15-day, 7-day, and End-Date internship notifications to Intern and HR.

---

## Final HR Cleanup & Two-Option Mentor Update (Migration 021)

- Restricted Department creation/editing/deletion strictly to `super_admin`; removed pure `hr` access from Clients, Project Teams, Sprints, Deliverables review, Time Log decisions, Daily Report reviews, Team Availability, Resource Finder, Risks, PPO, and `/admin/users` while preserving dual-role `HR + PM` authority.
- Added `intern_mentors` (`021_hr_manual_mentor_support.js`) supporting Option A (existing Employee Mentor) and Option B (manually added External Mentor with zero `User`/`Employee` account creation).

---

## Final System Integration, Data Integrity & Security Closure

| Source Update | Authoritative Table / Column | Propagates To | Sync Mechanism |
| :--- | :--- | :--- | :--- |
| Department Rename | `departments.name` | `employees.department_name`, HR/SA/PM views | Transactional `syncDepartmentRename` in `masterDataService.js` |
| Designation Rename | `designations.name` | `employees.position_title`, `employees.designation`, `interns.position_title` | Transactional `syncDesignationRename` in `masterDataService.js` |
| Project Department | `projects.department_id` | PM member selection (`projectScopeService`), SA/PM Project Detail | Set/updated via `superAdminController.createProjectControl` / `updateProjectControl` |
| Task Checklist / Comments | `task_checklists`, `task_comments` | Task Detail | Protected by `canUserAccessTask` (`403` for unauthorized users) |
| Employee Exit Clearance | `employee_exits.assets_cleared` | `employees.employment_status`, `users.status`, `workspace_sessions` | Blocked (`409` / error) while `CompanyAsset` status is `'Assigned'` |
