# JD WorkSpace — Final Role-Based Work Execution, Sprint, Scrum & Collaboration Architecture Blueprint

**Repository:** `C:\Projects\web`  
**Branch:** `feature/jd-workspace-phase-2`  
**Date:** 2026-12-24  
**Mode:** READ-ONLY ARCHITECTURE REVIEW & IMPLEMENTATION BLUEPRINT (No code, migrations, or DB records modified)  

---

## 1. Final Role Responsibility Matrix

| Role | Core Scope | Permitted Actions | Prohibited Actions | Current Code Status |
| :--- | :--- | :--- | :--- | :--- |
| **Super Admin** | Company Governance Control Room | Global visibility, org/HR/project/PM setup, Approval Center, PM-owned task review, global reporting | Self-approval on own tasks | **PASS** |
| **Project Manager (PM)** | Assigned Projects | Project Brief/scope/docs, Teams, Employee-only Primary Team Lead appointments, Members, Tasks, Sprints, Daily Scrum monitoring, **Submission Review & Final Approval**, RAID, Reports, Team Comms | Approve own assigned tasks; access unassigned projects; global HR-only admin | **PASS** |
| **Team Lead** *(Active Employee + active `Team.teamLeadId` appointment)* | **Team Visibility & Communication Only** *(NOT a PM reviewer/manager)* | View appointed team members, tasks, status/progress, current Sprint; Daily Scrum participation; Team Chat; escalate blockers to PM; normal Employee rights on **own** assigned tasks | Create/assign/reassign tasks; change priority/deadline/status of others' tasks; **formal Request Revision or Approval**; unrelated teams/projects; PM controls | **FAIL (Conflict Found — see Sec. 6)** |
| **Employee** | Personal Execution | Own tasks, authorized project/brief/doc viewing, Attendance/Leave/Shift, Daily Reports, Time Logs, Deliverable Submission, Sprint viewing, Daily Scrum, same-team Messaging, Profile/Settings | Manual progress %, self-approval, PM controls, other members' private submissions | **PASS** (Manual UAT Pending) |
| **Intern** | Guided Internship Execution | Own tasks, authorized project/team/brief/doc viewing, Sprint viewing, Daily Scrum, Submission/Revision, Team Comms, Learning Hub, Attendance/Leave, Internship & Mentor info | Manual progress %, self-approval, manage others' tasks, unrelated teams/projects, HR modules, My Skills | **PASS** (Manual UAT Pending) |

*(Valid dual-role combinations like `hr + project_manager` remain preserved; converted Employees resolve to active `employee` experience; independent Mentor Dashboard remains removed.)*

---

## 2. Role-Based Navigation Matrix (Target Final State)

- **Super Admin:** Control Room, Approvals, People & Roles, Projects, Analytics, Audit Logs, Settings.
- **HR:** HR Overview, Recruitment, People & Onboarding, Internship & Mentor Management, Workforce Ops, Certificates, My Work.
- **Project Manager:** Dashboard, Notifications, Projects, Tasks & Board, Sprints, Daily Scrum, Deliverables, Project Messages, Meetings, My Work, Profile/Settings.
- **Employee** *(conditional `My Team` when active `Team.teamLeadId` exists)*: My Day, Notifications, My Tasks, My Projects, *(My Team)*, Deliverables, Project Messages, Attendance, My Leave, My Shift, Time Logs, Daily Reports, Onboarding Checklist, My Documents, My Assets, My Performance, My Recognition, Learning Hub, Skill Matrix, Meetings, My Profile, Settings. *(No `PPO & Career`, no `Certificates`.)*
- **Intern:** My Day, Notifications, My Tasks, My Projects, Sprints, Project Messages, Attendance, My Leave, My Shift, Daily Reports, Learning Hub, My Internship (Details, Timeline, My Mentor), Meetings, My Profile, Settings. *(No `My Skills`, no HR pages.)*

**Status:** **PASS** (Employee/Intern/PM/HR/SA sidebars implemented; `My Team` nav item exists; `Daily Scrum` nav link is **NOT IMPLEMENTED**).

---

## 3. Master Permission Matrix (`Allow` / `Deny` / `Conditional`)

| Capability | Super Admin | PM (Assigned) | Team Lead *(Others' Tasks)* | Employee | Intern |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Project Visibility | Allow | Allow | Conditional (appointed team's project) | Conditional (member) | Conditional (member) |
| Team Membership Mgmt | Allow | Allow | Deny | Deny | Deny |
| Task Viewing | Allow | Allow | Conditional (appointed team) | Own / Reviewer | Own only |
| Task Creation / Assignment | Allow | Allow | **Deny** *(Conflict in code)* | Deny | Deny |
| Task Status Update (Others) | Allow | Allow | **Deny** *(Conflict in code)* | Deny | Deny |
| Task Submission | Own only | Own only | Own only | Own only | Own only |
| Formal Revision Request | Allow (independent) | Allow (independent) | **Deny** *(Conflict in code)* | Deny | Deny |
| Final Task Approval | Allow (independent) | Allow (independent) | **Deny** | Deny | Deny |
| Sprint View / Manage | Allow / Allow | Allow / Allow | Conditional / **Deny** | Conditional / Deny | Conditional / Deny |
| Daily Scrum (Own / Team View) | Governance | Team View | Own / Appointed Team | Own / Own Team | Own / Own Team |
| Team Messaging | Allow | Assigned Projects | Appointed Team + PM | Same Active Team | Same Active Team |
| Reference Doc Viewing | Allow | Assigned Projects | Appointed Team/Project | Authorized Scope | Authorized Scope |
| Submission Evidence Access | Allow | Assigned Projects | Read-only Appointed Team | Own only | Own only |
| Manual Progress % | Deny | Deny | Deny | Deny | Deny |

---

## 4. Task Assignment Reference vs. Assignee Submission Evidence

- **Current Code Status:** **PARTIAL**.
- **Permanent Separation Required:**
  1. **Assignment Reference Materials** *(PM-provided before work begins; read-only)*: PDF, DOC/DOCX, PPT/PPTX, images/diagrams, GitHub reference links, API docs, Figma links. **NOT IMPLEMENTED** as a dedicated task-level attachment/reference model (currently only `ProjectOfficialDocument` at project level and plain text `instructions`).
  2. **Assignee Submission Evidence** *(Assignee-provided after work completes)*: `ProjectDeliverable` (`taskId`, `projectId`, `submittedBy`, version, storage metadata) or validated `prUrl`/`githubRepoUrl`/`submissionUrl`. **PASS** (enforced in `submitTaskWork` and `updateTaskStatus`).
- **Rule:** PM-provided Reference Materials must **NEVER** satisfy the submission or approval-evidence guard.

---

## 5. Task Submission & Approval Evidence Guard Review

Review of `docs/TASK_APPROVAL_EVIDENCE_GUARD_REPORT.md` & `workspace/controllers/taskController.js`:
- **PASS:** Empty/notes-only submissions blocked (`400`) in `submitTaskWork`.
- **PASS:** Approvals/Completions without same-task/same-project `ProjectDeliverable` or valid `http(s)` submission URL blocked (`400`) in `updateTaskStatus`.
- **PASS:** Free-text `"No Attachment Required"` in `instructions`/`acceptanceCriteria` **cannot** bypass the approval guard.
- **PARTIAL:** Explicit PM-controlled `submission_requirement` column (`Evidence Required` vs. `No Attachment Required`) does **not** exist yet (proposed migration awaiting Owner approval — default remains mandatory proof).
- **PARTIAL:** Task-type-specific submission rules (PR URL mandatory for code tasks; file upload for doc tasks) are not yet enforced.
- **PASS (No Risk of PM Reference Leak):** No task-level PM reference URL column exists yet, so PM reference links cannot accidentally satisfy the approval guard; future implementation **must** store reference links separately from `prUrl`/`githubRepoUrl`/`submissionUrl`.

---

## 6. Exact Team Lead Code Conflicts to Resolve *(Owner Policy Change)*

Under the finalized rule (**Team Lead = Visibility & Communication only**), the following **existing code conflicts** must be removed in a future Owner-approved PR:

| File / Line | Current Behavior (Conflict) | Smallest Safe Correction |
| :--- | :--- | :--- |
| `workspace/controllers/taskController.js#L131` | `canManageSprints` includes `'team_lead'` | Remove `'team_lead'` |
| `workspace/controllers/taskController.js#L237` | `canCreateTasks` includes `'team_lead'` | Remove `'team_lead'` |
| `workspace/controllers/taskController.js#L639,L756` | `isReviewer` and `canReviewerApprove` include `isTeamLeadForTask` | Remove `isTeamLeadForTask` (keep PM / SA / explicit independent reviewer) |
| `workspace/views/work/my-team.ejs#L36,L41-L68` | Renders `Under Review Queue` with **`Request Revision`** form | Replace with read-only Task Status/Progress, Current Sprint, Daily Scrum Updates, Team Messages |
| `workspace/routes/web.js#L66,L81-L82,L95-L96,L124,L128,L134,L139,L161-L162` | Legacy `requireRoles(..., 'team_lead')` on write/review POST routes | Remove `'team_lead'` from mutation/review routes |

*(PM review, PM final approval, and Super Admin governance remain completely unaffected.)*

---

## 7. Sprint Workspace & Daily Scrum

- **Sprint Workspace (`PARTIAL`):** `Sprint` model and `GET /work/sprints` exist for `super_admin`, `project_manager`, `employee`, `intern`. Remove `'team_lead'` from `POST /work/sprints` & `POST /work/sprints/:id/status`, and scope Employee/Intern view strictly to authorized Project/Team Sprints (read-only Goal, dates, authorized tasks, team-level progress).
- **Daily Scrum (`NOT IMPLEMENTED`):** `DailyReport` (EOD) and `Meeting` models exist, but no structured `DailyScrumUpdate` (`yesterday`, `today`, `blockers`, optional `linkedTaskId`, unique per `user_id + team_id + sprint_id + scrum_date`) exists yet. Proposed: minimal additive `daily_scrum_updates` table (Owner approval required) surfaced inside `/work/my-team` and PM Project view — no duplicate meeting/messaging engine.

---

## 8. Team Messaging Reuse & Security

- **Existing Infrastructure (`PASS` — Reuse):** `ProjectConversation`, `ProjectConversationParticipant`, `ProjectMessage`, and `pmMessagingDocsController.js` (`/work/messages`, `/dm`, `/:convId/send`, `/:convId/poll`).
- **Required Check before Production:** Verify `startDirectMessage` restricts Intern/Employee DMs strictly to members sharing an active `Team` (blocking broad directory DMs) and immediately revokes access on team removal while preserving history.

---

## 9. Automatic Progress Rules

- **Status:** **PASS** — `projectTrackingService.computeTaskTrackingSummary` is the sole canonical formula; zero manual progress % inputs exist. `Under Review`, `Revision Required`, and `Blocked` do **not** count as completed; unassigned `Backlog` and `Cancelled` are excluded.

---

## 10. Test Database Safety

- **Status:** **FAIL (P1)** — `workspace/config/database.js` connects to `process.env.MYSQL_DATABASE || 'jd_workspace'`.
- **Safe Configuration Plan (Awaiting Owner Approval):** Create a separate `jd_workspace_test` database and pass `MYSQL_DATABASE=jd_workspace_test` in test runners only. Do **not** run write-capable suites against `jd_workspace`.

---

## 11. Prioritized Implementation Roadmap (Awaiting Owner Approval)

1. **P1 — Remove Team Lead Review/Write Conflicts:** Update `taskController.js`, `routes/web.js`, and `views/work/my-team.ejs` to read-only Team Visibility & Communication.
2. **P1 — Configure Isolated `jd_workspace_test` DB:** Eliminate test pollution of `jd_workspace`.
3. **P1 — Manual Browser UAT & Git Checkpoint:** Complete browser UAT on existing 5 dashboards + commit/checkpoint the 172 uncommitted files + approve `dhanu` / `JDS-TSK-2026-0393` / `m2_*` cleanup.
4. **P2 — Task Reference Materials Separation (Additive Migration):** Add dedicated `task_reference_materials` table (or columns) permanently separate from `ProjectDeliverable`.
5. **P2 — Daily Scrum Module (Additive Migration):** Add `daily_scrum_updates` table (`Yesterday`, `Today`, `Blockers`, `linkedTaskId`) integrated into `My Team` & PM Project view.
6. **P2 — Task-Type-Specific Submission Validation & Explicit `submission_requirement`:** Enforce PR URL for code tasks, file upload for doc tasks, and optional PM-authorized `No Attachment Required`.
7. **P2 — Audit `startDirectMessage` & `email_queue` (`674` failed rows) + MilesWeb Staging SMTP Verification.**
8. **P3 — Richer Task Activity Timeline, inline file previews, mobile responsiveness.**

---

## 12. Automated & Manual UAT Requirements

- **Automated (on `jd_workspace_test`):** Team Lead gets `403` on task create/edit/reassign/status-other/revision/approval/sprint-write; Team Lead sees appointed team read-only + Team Chat; PM retains full review & final approval; Reference Materials cannot satisfy approval guard; Daily Scrum enforces one update per user/team/sprint/date and team isolation; DM blocked across unrelated teams.
- **Manual Browser UAT:** Verify all 5 role sidebars, Task `908` `Approval Locked` → `Request Revision` → resubmit → PM approve flow, read-only `My Team` view, Sprint read-only Intern/Employee view, and real SMTP staging delivery.
