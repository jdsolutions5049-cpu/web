# JD WorkSpace — Critical Project, Team, Task & Role UX Architecture Audit

**Repository:** `C:\Projects\web`  
**Branch:** `feature/jd-workspace-phase-2`  
**Audit Mode:** STRICT READ-ONLY (No source code, views, routes, controllers, tests, or database records were modified during the audit)  
**Post-Audit Implementation Status:** **IMPLEMENTED** — See [JD_WORKSPACE_PROJECT_TEAM_TASK_IMPLEMENTATION_REPORT.md](file:///c:/Projects/web/docs/JD_WORKSPACE_PROJECT_TEAM_TASK_IMPLEMENTATION_REPORT.md) for implemented fixes, migration `023`, dry-run data reconciliation reports, and 8-suite verification results.  
**Scope:** Project Workspace, Project Documentation, Team Lead Review Center, Task-to-Team Mapping (`JDS-PRJ-2026-092` / `JDS-TSK-2026-0393`), Intern/Employee Task Access, Dropdowns & Assignment UX, Employee Navigation (`dhanu` / `["intern", "employee"]`), Role Experience Matrix, and Global Workflow.

---

## Executive Summary & Classification Matrix

| # | Audit Area | Classification | Severity | Primary Evidence / Root Cause |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Project Workspace & Overview Completeness | **PARTIAL** | **High** | `views/work/project-detail.ejs` renders KPIs and lifecycle fields, but omits `project.objective`, scope exclusions, functional/NFRs, expected deliverables summary, and acceptance criteria. |
| 2 | Project Documentation Architecture | **PARTIAL** | **Medium** | `ProjectOfficialDocument` supports audience scoping (`ProjectTeam`, `SelectedTeam`, `EntireProject`, etc.), but lacks structured document categories (Brief, SRS, BRD, Architecture, API, DB Schema, UI/UX) and project-type-aware guidance. |
| 3 | Team Lead Review Center (`/work/my-team`) | **PARTIAL** | **High** | `workController.myTeamOperations` (`views/work/my-team.ejs`) shows basic member tasks, overdue/blocked counts, and today's attendance, but lacks dedicated `Under Review` queue, `Revision Required` queue, submission history, review feedback panel, and team activity feed. |
| 4 | Task-to-Team Mapping (`JDS-PRJ-2026-092` / `JDS-TSK-2026-0393`) | **FAIL** | **High** | Live DB confirms `JDS-TSK-2026-0393` (`id: 908`) has `teamId: null` and `teamLeadUserId: null` even though Team `315` (`Development`, lead `dhanu` / `188`) exists. Task creation allowed `General Project` (`teamId = ''`) with no team linkage. |
| 5 | Intern / Employee Task Access (`403` on Employee Task) | **PASS** | — | Live DB confirms Intern `1825` (`abhishek.bharti.3`) is a `ProjectMember`/`TeamMember` with 0 assigned tasks; `403` when opening `dhanu`'s task `JDS-TSK-2026-0393` is **expected** under personal task privacy policy. |
| 6 | Dropdowns & Assignment UX | **FAIL** | **High** | Native `<select>` elements lack search/identity metadata on several forms (`tasks.ejs` shows only `fullName`), 7 active `m2_*_93313` test accounts pollute selectors, and `tasks.ejs` Reviewer dropdown lists all `users` instead of authorized reviewers. |
| 7 | Employee Navigation (`dhanu` / Converted Intern) | **FAIL** | **High** | Live DB confirms `dhanu` (`user_id: 188`) has `roles: ["intern", "employee"]`. In `middleware/auth.js` (`L181`, `L237`), both `isInternOnly` and `isEmployeeOnly` evaluate to `false`, dropping `dhanu` into the legacy fallback sidebar (`PPO & Career`, `Certificates`, `Onboarding & Exit`, no `Settings`). |
| 8 | Role-Specific Experience Matrix | **PARTIAL** | **Medium** | Shared `tasks.ejs` Kanban/List and `project-detail.ejs` present near-identical layouts across roles instead of tailored PM / Team Lead / Employee / Intern operational views. |
| 9 | Global Project → Team → Task → Review Workflow | **PARTIAL** | **High** | Data models (`Project`, `Team`, `Task`, `ProjectDeliverable`, `ProjectOfficialDocument`) are connected, but optional `teamId` on `createTask` breaks the Team Lead review chain and `TaskSubmission` linkage. |
| 10 | Visual & Interaction Quality | **PARTIAL** | **Medium** | Empty states lack onboarding guidance, project context (`objective`, requirements) is buried or unrendered, and native multi-hundred-item `<select>` controls degrade usability. |

---

## 1. Screenshot-Based & Live Database Findings

Read-only MySQL inspection of the Owner's screenshot subjects (`JDS-PRJ-2026-092`, `JDS-TSK-2026-0393`, `dhanu`, and Intern `abhishek.bharti.3`) established exact root causes:

1. **Project `JDS-PRJ-2026-092` (`id: 233`, `demo pro`):**
   - `projectManagerId: 896` (`deshmukh.pradeep.jay`, `Deshmukh Pradeep Jay`), `departmentId: null`, `teamId: null`, `teamLeadId: null`.
   - `description: "EARSTGHDYFUJYHTGRFEDWS"`, `objective: "FWREG"`.
   - `ProjectOfficialDocument` count: **0**; `ProjectMilestone` count: **0**.
   - Active Team: `id: 315` (`JDS-TM-2026-189`, `Development`), `teamLeadId: 188` (`dhanu`), `teamMemberships`: `188` (`dhanu`), `895` (`aditi.patil`), `1825` (`abhishek.bharti.3`).
2. **Task `JDS-TSK-2026-0393` (`id: 908`, `sedfrgth`):**
   - `projectId: 233`, **`teamId: null`**, **`teamLeadUserId: null`**, `assigneeUserId: 188` (`dhanu`), `reviewerUserId: 896` (`Deshmukh Pradeep Jay`), `status: "To Do"`.
   - Because `teamId` and `teamLeadUserId` are both `null` (and `Project.teamLeadId` is `null`), `views/work/task-detail.ejs` (`L26`) renders `Team Lead: —`.
3. **User `dhanu` (`id: 188`, `abhishek.bharti`):**
   - `roles`: `["intern", "employee"]` (converted Intern `JDS-INT-2026-0008` → `Employee` `JDS-EMP-2026-0011`, `approvalStatus: 'approved'`, `employmentStatus: 'active'`).
   - Because `["intern", "employee"]` fails both `isInternOnly` and `isEmployeeOnly` in `workspace/middleware/auth.js`, `dhanu` receives the legacy fallback sidebar.
4. **Intern `abhishek.bharti.3` (`id: 1825`, `Abhishek Bharti`):**
   - `roles`: `["intern"]`; member of Project `233` (`ProjectMember` `1157`) and Team `315` (`TeamMember` `497`).
   - Assigned tasks on Project `233`: **0** (the project only has `JDS-TSK-2026-0098` assigned to `896` and `JDS-TSK-2026-0393` assigned to `188`).
5. **Test Account Pollution:**
   - **7** active `m2_*_93313` accounts (`id: 2241–2247`, `M2 SA` through `M2 Intern`) remain `status = 'active'` in `users` and appear in uncleaned selectors.

---

## 2. Project Workspace Audit (`views/work/project-detail.ejs`, `workController.projectDetail`)

**Classification:** **PARTIAL** | **Severity:** **High**

In `workspace/views/work/project-detail.ejs` (`L63–L104`):
- **Present:** `Lifecycle Status`, `Calculated Progress`, `Project Health`, `In Progress / Under Review`, `Blocked / Overdue`, `Last Updated`, `Approved Scope`, `Project Manager`, `Tech Stack`, `Start / Target Date`, and conditional `Client Organization/Contact`.
- **Missing or Poorly Surfaced:**
  - `project.objective` (business objective) is stored in DB (`demo pro` has `objective: "FWREG"`) but **not rendered** in Overview.
  - No dedicated structured fields or panels for: **Scope & Exclusions**, **Functional / Non-Functional Requirements**, **Expected Deliverables Summary**, **Acceptance Criteria**, **Key Milestones Snapshot** on Overview, or **Team Ownership** summary (Team Name → Primary Team Lead → Member count).
  - Empty `Milestones` (`0`) and `Official Docs` (`0`) tabs show plain `"No ... yet"` text without guiding PMs on what to publish or telling Team Members where to look.

---

## 3. Project Documentation Architecture

**Classification:** **PARTIAL** | **Severity:** **Medium**

In `workspace/views/work/project-detail.ejs` (`L374–L449`):
- **Reference Docs vs. Deliverables:** Correctly separated at the data model level (`ProjectOfficialDocument` for PM-published reference specs vs. `ProjectDeliverable` for task/member submissions). Audience scoping (`ProjectTeam`, `SelectedTeam`, `EntireProject`, `OwnerShare`, `SelectedMembers`, `PrivateDraft`) prevents HR-private or cross-project leakage.
- **Gaps:**
  - `ProjectOfficialDocument` has no `documentCategory` / `docType` classification (`Project Brief`, `SRS`, `BRD`, `Technical Architecture`, `API Docs`, `Database Schema`, `UI/UX Design`, `Reference Material`, `Acceptance Criteria`). Everything is a flat list under `Official Docs`.
  - **Recommended Project-Type Document Guidance (Non-Mandatory):**
    - *Software / Web / AI-ML Projects:* Recommend `Project Brief`, `SRS` or `Functional Spec`, `Architecture / DB Schema`, `API / UI-UX Designs`, `Acceptance Criteria`.
    - *Data / Research / Internal Ops Projects:* Recommend `Project Brief`, `BRD / Scope`, `Reference Materials`, `Acceptance Criteria` (do **not** force SRS on non-software projects).

---

## 4. Team Lead Review Center Requirements (`/work/my-team`)

**Classification:** **PARTIAL** | **Severity:** **High**

`workController.myTeamOperations` (`L1081–L1155`) and `views/work/my-team.ejs` (`L1–L109`) preserve the unified Employee Workspace model (no separate account or 7th dashboard), **but lack a dedicated Review Center**:
- **Currently Present:** Appointed teams switcher, KPI counts (`Appointed Teams`, `My Own Tasks`, `Team Member Tasks`, `Overdue / Blocked`), `My Work — Tasks Assigned to Me`, `My Team — Team Member Tasks` (all non-cancelled tasks mixed together), and `Team Members & Today's Availability`.
- **Missing for Team Lead Review Center:**
  1. **Submission Review Queue (`Under Review`):** Dedicated filtered tab/table for team member tasks currently `Under Review` with direct `Review / Request Revision` actions.
  2. **Revision Required Queue:** Tasks returned by Team Lead or PM awaiting member resubmission, showing `reviewFeedback`.
  3. **Submission History & Review Feedback Log:** Inline visibility of latest `ProjectDeliverable` version, PR/GitHub link, and feedback history without clicking blindly into every task.
  4. **Team Activity Feed:** Recent submissions, status changes, and comments scoped to `activeTeams`.
  5. **Strict Boundary Enforcement (Already Verified in Backend):** Team Lead can request `Revision Required` with feedback, cannot approve own work, cannot perform final PM `Approved`/`Completed`, and cannot view other teams in the same project.

---

## 5. Task-to-Team Relationship Findings (`JDS-PRJ-2026-092` / `JDS-TSK-2026-0393`)

**Classification:** **FAIL** | **Severity:** **High**

1. **Exact Root Cause of `Team Lead: —`:**
   - In `taskController.createTask` (`L390–L434`), `resolvedTeamLeadId = req.body.teamLeadUserId ? Number(req.body.teamLeadUserId) : (selectedTeam?.teamLeadId || project.teamLeadId || null)`.
   - When the PM created `JDS-TSK-2026-0393` (`id: 908`) and left `Project Team` as `General Project` (`teamId: ""`), `selectedTeam` was `null`, `teamId` was saved as `null`, and `teamLeadUserId` was saved as `null`.
   - Even though `dhanu` (`188`) is the Primary Team Lead of Team `315` (`Development`) on Project `233`, the task was never linked to Team `315`, so `task-detail.ejs` (`L26`) accurately rendered `Team Lead: —`.
2. **Self-Review / Team Lead Own Task Rule:**
   - On `JDS-TSK-2026-0393`, `assigneeUserId` is `188` (`dhanu`, who is also Team `315`'s Team Lead) and `reviewerUserId` is `896` (`Deshmukh Pradeep Jay`, the PM).
   - `taskController.createTask` (`L416–L420`) correctly kept PM (`896`) as the independent `reviewerUserId` so `dhanu` cannot review or approve their own task.
3. **Why Other Members' Tasks Enter Review Queue:**
   - `myTeamOperations` (`L1126`) queries `Task.findAll({ where: { teamId: { [Op.in]: activeTeamIds } } })`. Any task created with `teamId: null` is **invisible** in `/work/my-team`! If a project has active teams and a PM assigns a task without selecting `teamId`, the Team Lead never sees it in `My Team`.

---

## 6. Intern / Employee Task-Access Verification

**Classification:** **PASS** | **Severity:** —

- **Observed:** Intern `1825` (`abhishek.bharti.3`) is a member of Project `233` (`Development` team), sees `0` tasks in `My Tasks`, and receives **HTTP 403** when navigating directly to `JDS-TSK-2026-0393` (`id: 908`).
- **Verdict:** **Expected and Secure.** Project/Team membership grants access to Project Overview, Team roster, and authorized `ProjectOfficialDocument`s, **not** to another member's private task (`assigneeUserId: 188`) unless the user is the assignee, reviewer, appointed Team Lead for that task's team, PM, or Super Admin.
- **UX Gap (Not a Security Bug):** The Project Detail page (`views/work/project-detail.ejs`) currently shows **all** `projectTasks` in the `Tasks` tab (`L504–L511`, `L319–L328`) with an `Open` button even for tasks the Intern cannot open—causing them to click `Open` and hit `403`! The UI should either hide/disable `Open` for tasks the user is not authorized to inspect or clearly indicate `Assigned to <Name> (Private)`.

---

## 7. Dropdown & Assignment UX Audit

**Classification:** **FAIL** | **Severity:** **High**

| Selector | Location | Current Behavior & Gaps |
| :--- | :--- | :--- |
| **Primary Team Lead** | `views/work/project-detail.ejs` (`L116`, `L207`) | **Employee-only rule now fixed** in `projectScopeService.js`. Uses `formatUserOption(u)` (Name + Code/Dept/Designation), but native `<select>` has no search box. |
| **Project Member** | `views/work/project-detail.ejs` (`L136–L140`) | Has client-side Staff Type + Search + Cross-Dept filter, but only on `Add Project Member` (not on Team Member or Task selectors). `m2_*_93313` test accounts still appear if active. |
| **Task Assignee** | `views/work/tasks.ejs` (`L54–L57`), `project-detail.ejs` (`L282–L285`) | Renders **only `u.fullName`** with no Employee/Intern ID, role, department, or search. When `General Project` is chosen on `tasks.ejs`, `users` falls back to `getPmAuthorizedProjectAndMemberIds` across all PM projects instead of rich identity labels. |
| **Task Reviewer** | `views/work/tasks.ejs` (`L69–L72`) | **Bug:** Lists **all `users`** (including Interns and non-reviewers) instead of restricting to PM / Super Admin / authorized independent reviewers. |
| **Project / Team / Sprint** | `views/work/tasks.ejs` (`L29–L51`) | Native `<select>` with `opt.hidden` JS filtering; lacks searchability for large lists and allows `teamId: ""` (`General Project`) even when project teams exist without warning that Team Lead review will be bypassed. |
| **Department** | `admin/projects.ejs`, `hr/*` | Native `<select>`; `JDS-PRJ-2026-092` has `departmentId: null`, disabling same-department prioritization. |

**Recommendation:** Introduce a lightweight, reusable searchable combobox/select component (or shared `ws-searchable-select` JS enhancer) displaying `Full Name • EMP/INT Code • Role • Department • Designation` across all user selectors, clean up `m2_*_93313` test accounts (owner-approved cleanup), and restrict `Reviewer` to authorized PM / Super Admin users.

---

## 8. Employee Navigation Root Cause (`dhanu` / Dual-Role Accounts)

**Classification:** **FAIL** | **Severity:** **High**

Verified directly from `workspace/middleware/auth.js` (`L181`, `L237`, `L298–L352`) and live DB `user_roles` for `dhanu` (`user_id: 188`):
1. `convertInternToEmployee` (`hrController.js#L1561`) added `'employee'` to `user_roles` **without removing `'intern'`**, leaving `dhanu` with `["intern", "employee"]`.
2. In `workspace/middleware/auth.js`:
   - `L181`: `isInternOnly = has('intern') && !has('super_admin', 'hr', 'project_manager', 'employee')` → **`false`**
   - `L237`: `isEmployeeOnly = has('employee') && !has('super_admin', 'hr', 'project_manager', 'intern')` → **`false`**
   - `L298`: `isPmOnly = has('project_manager') && !has('super_admin', 'hr', 'intern')` → **`false`**
3. **Runtime Consequence:** `dhanu` falls into the legacy generic fallback sidebar (`L300–L352`), which renders:
   - `PPO & Career` (`/career/ppo`) and `Certificates` (`/career/certificates`) — Intern-only modules!
   - `Onboarding & Exit` (`/ops/lifecycle`), `Performance` (`/performance`), `Recognition` (`/career/recognition`) — generic labels instead of Employee self-service labels (`Onboarding Checklist`, `My Performance`, `My Recognition`).
   - **Missing** `Settings` (`/settings`).
   - Also exposes `Teams`, `Analytics`, `Risks` if legacy `team_lead` role were present, and keeps `requireRoles('intern')` routes accessible.

---

## 9. Role-Specific Experience Matrix

| Capability | Project Manager | Team Lead (Employee + Active Appointment) | Employee (Member) | Intern (Member) |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Workspace** | PM Delivery & Portfolio Control (`/dashboard`, `/projects/:id`) | Employee `My Day` + conditional **My Team Review Center** (`/work/my-team`) | Employee `My Day` + `My Tasks` + `My Projects` | Intern `My Day` + `My Internship` + `My Tasks` |
| **Project Overview** | Full control (Brief, Docs, Teams, Milestones, RAID, Scope, Client info) | Read Project Brief, Scope, Docs, Milestones, Own Team | Read Project Brief, Scope, Authorized Docs, Own Tasks | Read Project Brief, Scope, Authorized Docs, Own Tasks |
| **Task Visibility** | All tasks in assigned projects | Own tasks + all tasks in **actively appointed team(s) only** | Only tasks where assignee / reviewer | Only tasks where assignee |
| **Review Authority** | Final Approval (`Approved` / `Completed`) + Revision; never self-approve | Review team submissions → `Revision Required` (with feedback); never self-approve or final-approve | Submit own work; view feedback | Submit own work; view feedback |
| **Sidebar Self-Service** | PM Delivery + Profile + Settings | Employee Self-Service (`My Profile`, `Settings`, `My Team` conditional) | Employee Self-Service (`Onboarding Checklist`, `My Profile`, `Settings`) | Intern Self-Service (`Internship Details`, `My Mentor`, `My Profile`, `Settings`) |

---

## 10. Shared Architecture Reuse Plan & Prioritized Correction Roadmap

### Reuse Existing Components (No Rewrite)
- Reuse `projectScopeService.js` (`getUserProjectScope`, `canAccessOfficialDocument`, `validatePrimaryTeamLeadEligibility`), `ProjectOfficialDocument`, `ProjectDeliverable`, `Task`, `Team`, and `middleware/auth.js` (`buildNav`).

### Prioritized Roadmap (Awaiting Owner Approval)
1. **P0 (High — Security/UX):** Clean up `["intern", "employee"]` dual role on converted Interns (`hrController.convertInternToEmployee` + safe backfill for `user_id: 188`) and harden `auth.js` (`employee` takes precedence over historical `intern` when `Employee` profile is active) so `dhanu` immediately gets the clean Employee sidebar + `/settings` without `PPO & Career`/`Certificates`.
2. **P0 (High — Workflow):** In `taskController.createTask` & `project-detail.ejs`/`tasks.ejs`, auto-resolve or require `teamId` when project teams exist (or prompt clearly when assigning to a Team Lead / Team Member so `teamId` and `teamLeadUserId` are never silently `null`).
3. **P1 (High — Team Lead UX):** Upgrade `/work/my-team` (`workController.myTeamOperations` + `views/work/my-team.ejs`) into a true **My Team Review Center** with `Under Review` queue, `Revision Required` queue, latest submission/feedback preview, and team activity feed.
4. **P1 (High — Project Workspace & Docs):** Surface `project.objective`, scope exclusions, acceptance criteria, and team ownership in `project-detail.ejs` Overview; add optional `documentCategory` (`Brief`, `SRS`, `BRD`, `Architecture`, `API`, `Schema`, `UI/UX`, `Reference`) to `ProjectOfficialDocument`.
5. **P1 (High — Task Tab & Selectors):** Restrict `Reviewer` dropdown in `tasks.ejs` to authorized PM/Super Admin reviewers; hide/disable `Open` on private tasks in `project-detail.ejs` `Tasks` tab for non-authorized members; add a shared searchable user selector (`Name • ID • Role • Dept`); clean up `m2_*_93313` test accounts.

---

## 11. Exact Files, Routes, Controllers & Models Audited

- **Middleware:** `workspace/middleware/auth.js` (`L181`, `L237`, `L298–L380`)
- **Services:** `workspace/services/projectScopeService.js` (`L1–L335`)
- **Controllers:** `workspace/controllers/workController.js` (`projectDetail` `L446–L540`, `myTeamOperations` `L1081–L1155`), `workspace/controllers/taskController.js` (`listTasks` `L245–L315`, `createTask` `L380–L450`), `workspace/controllers/hrController.js` (`convertInternToEmployee` `L1524–L1585`)
- **Views:** `workspace/views/work/project-detail.ejs`, `workspace/views/work/my-team.ejs`, `workspace/views/work/tasks.ejs`, `workspace/views/work/task-detail.ejs`
- **Models:** `Project`, `Team`, `TeamMember`, `ProjectMember`, `Task`, `ProjectOfficialDocument`, `ProjectDeliverable`, `ProjectMilestone`, `User`, `Employee`, `Intern`, `Role`

---

## 12. Manual UAT Checklist (Post-Fix Verification)

1. Log in as `dhanu` (`abhishek.bharti`) → confirm Employee sidebar renders (no `PPO & Career` or `Certificates`, `Settings` present, `My Team` visible).
2. As PM on `JDS-PRJ-2026-092`, create a task under Team `Development` assigned to Intern `abhishek.bharti.3` → confirm `teamId` and `teamLeadUserId` (`dhanu`) populate on Task Detail.
3. As Intern `abhishek.bharti.3`, verify task appears in `My Tasks`, submit deliverable, and verify clicking another member's private task does not expose an unpermitted `Open` action.
4. As `dhanu` in **My Team Review Center**, verify Intern's submission appears in `Under Review` queue, request `Revision Required` with feedback, and confirm `dhanu`'s own task (`JDS-TSK-2026-0393`) routes to PM for final review.
5. Verify all user dropdowns exclude `m2_*_93313` test accounts and display searchable identity metadata.
