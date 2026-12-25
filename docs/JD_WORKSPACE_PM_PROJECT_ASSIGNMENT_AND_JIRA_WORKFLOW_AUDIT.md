# JD WorkSpace — PM Project Assignment, Hierarchy & Jira Execution Workflow Audit

**Date:** 24 December 2026  
**Mode:** **STRICT READ-ONLY AUDIT** (zero source code changes, zero operational DB changes, zero Git operations)  
**Target DB inspected (read-only):** `jd_workspace`

---

## 1. Screenshot Investigation Root Cause (`JDS-PRJ-2026-092` & `dhanu`)

### Exact Read-Only Operational Evidence
- **Project:** `JDS-PRJ-2026-092` (ID `233`, `"demo pro"`, `Client` ID `33`, `status: In Progress`, `progress_percent: 0`)
- **Assigned PM on Project `233`:** `Deshmukh Pradeep Jay` (User ID **`896`**, global roles: `project_manager`, `employee`)
- **Logged-in user `dhanu`:** User ID **`188`** (`abhishek.bharti`, `Employee` `JDS-EMP-2026-0011`, designation `PM2`, `reporting_manager_id: null`)
  - **Global roles (`user_roles`):** `project_manager`, `employee`, **`intern`** *(residual dual role — previously flagged)*
  - **Project `233` membership (`project_members` ID `1155`):** `role_in_project: "Team Lead"`
  - **Project `233` team (`teams` ID `315`, `"Development"`):** `team_lead_id: 188`, `status: active`
- **All active projects in `jd_workspace`:**
  - `65` (`JDS-PRJ-2026-014`, `"Tourist help"`) → assigned PM User ID `284`
  - `233` (`JDS-PRJ-2026-092`, `"demo pro"`) → assigned PM User ID `896`
  - *(User `188` `dhanu` is currently NOT the assigned PM on any project.)*

### Why `/workspace/work/tasks` Returned HTTP 403
1. **The 403 is CORRECT project-scoped security enforcement.**
   - `taskController.createTask` ([taskController.js](file:///c:/Projects/web/workspace/controllers/taskController.js#L416-L424)) checks `scope.canCreateTasks`, which evaluates `isSuperAdmin || Number(project.projectManagerId) === Number(userId)`.
   - Because `project_manager_id` is **`896`** (not `188`), `dhanu` is only an appointed Team Lead on Project `233`, **not** its assigned PM.
2. **Why the UI misled the user (2 confirmed UX mismatches):**
   - **Global Role Badge in Sidebar:** [sidebar.ejs](file:///c:/Projects/web/workspace/views/partials/sidebar.ejs#L19) displays `<span class="ws-role-pill"><%= wsUser.primaryRoleName %></span>` → `"Project Manager"` regardless of the user's contextual role on the active project.
   - **Create Task Form Project Dropdown Leak:** [taskController.js](file:///c:/Projects/web/workspace/controllers/taskController.js#L237-L239) sets `canCreateTasks = hasAnyRole(req, 'super_admin', 'project_manager')` and filters the project dropdown by `accessibleProjectIds` (which includes projects where the user is only a Team Lead/Member) rather than `pmOwnedProjectIds` (projects where `project_manager_id = req.wsUser.id`). So `dhanu` saw the Create Task form with `JDS-PRJ-2026-092` selectable, only to receive HTTP `403` on submit.

---

## 2. Company Reporting Hierarchy & Current Architecture

- **Intended hierarchy:** `Super Admin / Owner / Director` → `Project Manager` → `Team Lead (Active Employee)` → `Employees & Interns`.
- **Verified in `jd_workspace`:** `dhanu` (`employee.reporting_manager_id`) is **`null`** — no inherited reporting link to previous PM `896`.
- **Canonical identity:** One `users.id` (`188`), no duplicate account needed.
- **Residual role gap (informational):** `dhanu` still holds the legacy `intern` global role row alongside `employee` and `project_manager`. Not changed during this audit.

---

## 3. Super Admin Project Assignment & Handover Audit

### Current `Project` Model Coverage vs Required Handover Checklist

| Required Handover Item | Model Field (`projects`) | Status on `JDS-PRJ-2026-092` (ID `233`) | Gap |
| --- | --- | --- | --- |
| Project identity & client | `project_code`, `name`, `client_id` | Populated (`client_id: 33`) | Complete |
| Business objective & problem statement | `objective`, `description` | Placeholder strings | Needs real content / "Not documented" indicator |
| Scope & exclusions | `scope_exclusions` | `null` | Show clearly as **Not documented** |
| Functional & non-functional reqs | `functional_requirements`, `non_functional_requirements` | `null` / `null` | Show clearly as **Not documented** |
| Expected deliverables | `expected_deliverables` | `null` | Show clearly as **Not documented** |
| Acceptance criteria | `acceptance_criteria` | `null` | Show clearly as **Not documented** |
| Tech stack & repositories | `tech_stack`, `github_url`, `external_links_json` | `tech_stack: "MERN STACK"`; URLs `null` | Show missing repo URLs explicitly |
| Start date, target date & deadlines | `start_date`, `target_date` | `2026-12-13` → `2026-12-24` | Complete |
| Milestones | `project_milestones` table | `0` rows | Show empty handover state |
| Approved resources | `department_id`, `budget_amount` | `null` / `null` | Show clearly as **Not documented** |
| Assigned PM & ownership | `project_manager_id` | `896` (`Deshmukh Pradeep Jay`) | Complete |

### PM Handover Gaps Found in `superAdminController.updateProjectControl`
- [superAdminController.js](file:///c:/Projects/web/workspace/controllers/superAdminController.js#L1047) sets `updates.projectManagerId = Number(req.body.projectManagerId)` **without** re-validating that the target user is active and holds the `project_manager` role (unlike `createProjectControl`, lines `539-543`).
- On PM reassignment, the outgoing PM loses `project.projectManagerId` authority immediately (`scope.isAssignedPm` becomes `false`), **but** any stale `ProjectMember.roleInProject = 'Project Manager'` label should be updated/cleaned in the handover transaction so UI lists don't show two Project Managers.

---

## 4. Jira-Style PM Execution Workflow Audit

| Step | Workflow | Current State | Gap |
| --- | --- | --- | --- |
| 1 | Review assigned Project Brief | Supported in `project-detail.ejs` | Add explicit **"Not documented"** handover completeness banner |
| 2 | Create Teams | Supported (`POST /projects/:id/teams`) | None |
| 3 | Assign eligible active Employees/Interns | Supported | None |
| 4 | Appoint active Employee as Primary TL | Supported | None |
| 5 | Create Sprint (Name, Goal, Start/End) | Supported (`POST /work/sprints`) | Confirm `goal` column/UI & restrict project dropdown to PM-owned projects |
| 6 | Add backlog tasks to Sprint | Supported | `JDS-PRJ-2026-092` currently has `0` sprints |
| 7 | Assign Task to authorized member | Enforced server-side | `listTasks` Create Task form shows non-owned projects (causes screenshot 403) |
| 8 | Attach description, criteria, priority, due date, refs | Supported (`task_reference_materials`) | None |
| 9 | Monitor Daily Scrum & blockers | Supported (`daily_scrum_updates`) | None |
| 10 | Review actual submissions | Supported (evidence guard active) | None |
| 11 | Approve / Request Revision | Enforced (self-approval blocked) | None |
| 12 | Automatic progress & reports | Supported (`projectTrackingService.js`) | None |

### Team Lead Policy Check
- Active Team Lead appointment (`Team.teamLeadId`) gives visibility & communication only on others' work.
- Cannot create/assign/reassign/edit/revise/approve other members' tasks or deliverables (`403` verified).
- Retains normal Employee permissions on own assigned tasks.
- If the same user is explicitly assigned `project.projectManagerId` on Project X, PM permissions apply on Project X only (still cannot self-approve).

---

## 5. Exact Files Requiring Changes (When Approved)

1. **`workspace/controllers/taskController.js`**
   - In `listTasks`: populate the Create Task form's `creatableProjects` strictly with projects where `isSuperAdmin || projectManagerId === req.wsUser.id`. Hide/disable the Create Task panel when `creatableProjects.length === 0`.
   - Same strict `creatableProjects` filter for `listSprints` (`createSprint` project selector) so global PMs only see projects they actually own in Sprint creation dropdowns.
2. **`workspace/views/work/tasks.ejs`** (and **`views/work/sprints.ejs`**)
   - Render the Create Task / Create Sprint form using `creatableProjects` instead of all `accessibleProjects`.
3. **`workspace/views/partials/sidebar.ejs`** & contextual view headers (**`project-detail.ejs`**, **`task-detail.ejs`**)
   - Add clear **contextual role labels** alongside the global account badge:
     - `Project Manager — Assigned Project` (when `scope.isAssignedPm`)
     - `Team Lead — Appointed Team` (when `scope.isTeamLeadInProject && !scope.isAssignedPm`)
     - `Employee — Project Member` / `Intern — Project Member` (otherwise)
4. **`workspace/controllers/superAdminController.js`** (`updateProjectControl`)
   - Validate newly assigned `projectManagerId` is an active user with `project_manager` role (matching `createProjectControl`).
   - Inside a transaction on PM handover: downgrade outgoing PM's `ProjectMember.roleInProject` from `'Project Manager'` to `'Former PM'` (or remove if appropriate per Owner policy), ensure incoming PM has `ProjectMember` row `'Project Manager'`, and write a dedicated `PROJECT_PM_HANDOVER` audit event.
5. **`workspace/views/work/project-detail.ejs`**
   - Display a **Handover Completeness** summary showing each missing field explicitly as **`Not documented`** (never inventing data).

---

## 6. Migration Requirements

- **No new database migrations are required.** All required Project Brief columns (`scope_exclusions`, `functional_requirements`, `non_functional_requirements`, `expected_deliverables`, `acceptance_criteria`, `tech_stack`, `github_url`, `external_links_json`, `start_date`, `target_date`, `department_id`, `budget_amount`), `sprints`, `task_reference_materials`, and `daily_scrum_updates` already exist on `jd_workspace`.

---

## 7. Regression Test Plan (`jd_workspace_test` Only)

1. User holding global `project_manager` role who is **only** appointed Team Lead on Project A:
   - `GET /workspace/work/tasks` does **not** include Project A in Create Task dropdown (and hides form if user owns 0 projects).
   - Direct `POST /workspace/work/tasks` for Project A still returns `403`.
   - Project A detail header renders contextual badge **`Team Lead — Appointed Team`** (never `Project Manager — Assigned Project`).
2. Same user explicitly assigned as PM on Project B:
   - Can create Sprints, create/assign tasks, attach refs, and review others' submissions on Project B.
   - Cannot self-approve own tasks on Project B (`403`).
   - Contextual badge on Project B renders **`Project Manager — Assigned Project`**.
3. Super Admin PM handover (Project B: PM1 → PM2):
   - Rejects inactive or non-PM target user (`400`/error redirect).
   - Updates `ProjectMember` role labels cleanly and records `PROJECT_PM_HANDOVER` audit event.
   - Outgoing PM1 immediately receives `403` on task creation/review/sprint management for Project B.
   - Incoming PM2 immediately gains full assigned-PM authority on Project B.
4. Newly promoted PM reports directly to Super Admin (`reporting_manager_id` remains `null`; previous PM has zero inherited authority).
5. Project Brief displays `"Not documented"` explicitly for `null`/empty handover fields.

---

## 8. State Preservation Confirmation

- **Operational DB (`jd_workspace`):** **NOT modified** (no assignment changes, no migrations, no test records).
- **Source code:** Updated **only** for the 5 Owner-approved corrections after this audit was delivered (see Section 9).
- **Git working tree:** **Unchanged** (no commit, push, reset, clean, or discard).

---

## 9. Approved Implementation & Verification Summary

**Implemented on 24 December 2026 (zero new migrations):**

1. **Contextual Role Badges**
   - Added `resolveContextualProjectRoleLabel(scope, userRoles)` in `workspace/services/projectScopeService.js`.
   - Passed `contextualRoleLabel` into `projectDetail` (`workspace/controllers/workController.js`) and `taskDetail` (`workspace/controllers/taskController.js`).
   - Rendered `[data-contextual-role]` badge in `workspace/views/work/project-detail.ejs` and `workspace/views/work/task-detail.ejs` (`Project Manager — Assigned Project`, `Super Admin — Governance`, `Team Lead — Appointed Team`, `Employee — Project Member`, `Intern — Project Member`) while keeping the global account badge untouched in `sidebar.ejs`.
2. **Project-Scoped `creatableProjects` Filter**
   - Updated `listTasks`, `listSprints`, `createSprint`, and `updateSprintStatus` in `workspace/controllers/taskController.js`.
   - Updated `workspace/views/work/tasks.ejs` and `workspace/views/work/sprints.ejs` to render Create Task / Create Sprint dropdowns strictly from `creatableProjects` and show `View Only` for non-owned sprint rows.
   - Read-only project visibility remains preserved; direct `POST` requests enforce `scope.isSuperAdmin || scope.isAssignedPm` (`403` otherwise).
3. **Validated Transactional PM Handover**
   - Updated `updateProjectControl` in `workspace/controllers/superAdminController.js`:
     - Validates incoming `projectManagerId` is an active user with `project_manager` role (and approved/active Employee profile if present).
     - Inside `sequelize.transaction(...)`: updates `project.projectManagerId`, removes outgoing PM active `ProjectMember` row (`roleInProject: 'Project Manager'`) so access is revoked immediately (matching `pm_ecosystem.test.js`), ensures incoming PM `ProjectMember` row has `roleInProject: 'Project Manager'`, and emits dedicated `PROJECT_PM_HANDOVER` `AuditLog` event.
     - Never modifies global roles, `reporting_manager_id`, tasks, deliverables, comments, or messages.
4. **Project Handover Completeness**
   - Updated `workspace/views/work/project-detail.ejs` to explicitly display **`Not documented`** for missing `techStack`, `githubUrl`, `startDate`/`targetDate`, `department`, `budgetAmount`, `milestones`, and all Project Brief fields.
5. **Regression Verification (`jd_workspace_test` ONLY)**
   - `node workspace/tests/security_and_features.test.js` — **31 / 31 PASS** (includes Phase 6 tests for contextual badges, `Not documented` handover fields, `creatableProjects` dropdown exclusion & `403`, invalid non-PM handover rejection, valid PM handover authority swap, and `PROJECT_PM_HANDOVER` audit event).
   - `milestone1`–`milestone4`, `regression` — **PASS**.
   - `super_admin_phase1.test.js` — **PASS** (clean standalone run; initial queued batch ran behind prior suites).
   - `hr_ecosystem.test.js` — **PASS**.
   - `pm_ecosystem.test.js` — **PASS** (caught outgoing PM losing access immediately, confirmed enforced).
   - Live Chrome browser UAT against isolated fixtures for these 5 UI updates was **not** re-run in this turn; Owner can verify live once ready.
