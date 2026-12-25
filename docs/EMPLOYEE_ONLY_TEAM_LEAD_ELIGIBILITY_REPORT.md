# JD WorkSpace — Employee-Only Primary Team Lead Eligibility Report

**Repository:** `C:\Projects\web`  
**Branch:** `feature/jd-workspace-phase-2`  
**Priority:** Production-Critical Role Eligibility  

---

## 1. Root Cause

In `workspace/services/projectScopeService.js`, `getEligibleProjectStaffUsers` previously built `eligibleTeamLeads` directly from `allEligible` (`isEligibleProjectStaffRecord`), which allowed any active user holding a role in `['employee', 'intern', 'team_lead', 'mentor', 'project_manager', 'hr']`—without verifying an approved, active `Employee` profile. Similarly, `workController.createProjectTeam`, `workController.appointTeamLead`, `workController.listTeams`, `workController.createTeam`, and `workController.createProject` either validated against `validateProjectStaffEligibility` (which permitted Interns and Mentor-only accounts) or did not enforce Employee-only Primary Team Lead validation at all.

As a result, Interns, Mentor-only accounts, HR-only accounts, and accounts lacking an active `Employee` profile appeared in the Primary Team Lead dropdown and could be appointed via direct POST requests.

---

## 2. Corrected Employee Eligibility Query

Added `isEligiblePrimaryTeamLeadRecord(user)` and `validatePrimaryTeamLeadEligibility(userId, options)` in `workspace/services/projectScopeService.js`:

- **Included (Primary Team Lead):**
  - `user.status === 'active'`
  - `!roleSlugs.includes('super_admin')`
  - Holds at least one eligible role in `['employee', 'team_lead', 'project_manager']`
  - Has a valid linked `Employee` profile (`user.employeeProfile`) with `approvalStatus === 'approved'` and `employmentStatus === 'active'`
  - **Converted Interns:** A converted Intern who holds an approved, active `Employee` profile and `'employee'` role remains eligible even if their historical `Intern` profile still exists.
- **Excluded:**
  - Active Intern-only accounts (no `Employee` profile)
  - Mentor-only accounts / External or Manual Mentors
  - HR-only accounts without an eligible Employee/leadership role
  - Inactive, resigned, terminated, or unapproved (`pending_approval` / `rejected`) `Employee` profiles
  - Super Admin accounts and the project's own assigned Project Manager (for project-scoped Team Lead selectors)

Updated `workController.listTeams` to populate `leads` using `Employee` (`required: true`) filtered through `isEligiblePrimaryTeamLeadRecord`.

---

## 3. Backend Enforcement

Enforced `validatePrimaryTeamLeadEligibility` on every route and controller action that sets or updates `Team.teamLeadId` (or project-level `teamLeadId`):

- `POST /workspace/projects/:id/teams` → `workController.createProjectTeam` (`disallowProjectManager: true`)
- `POST /workspace/projects/:id/teams/:teamId/team-lead` → `workController.appointTeamLead` (`disallowProjectManager: true`)
- `POST /workspace/work/teams` → `workController.createTeam` (`disallowProjectManager: false`)
- `POST /workspace/projects` → `workController.createProject` (`disallowProjectManager: false`)

Direct POST manipulation submitting an Intern, Mentor-only account, inactive/terminated Employee, or account without an active `Employee` profile is rejected with **HTTP 403** (`Only an eligible active Employee can be appointed as Primary Team Lead...`) or **HTTP 400** if the user does not exist / is inactive.

---

## 4. Project Member vs. Primary Team Lead Distinction

- **Primary Team Lead (`eligibleTeamLeads`):** Active, approved **Employees only** (`isEligiblePrimaryTeamLeadRecord`).
- **Project Team Member (`eligibleProjectMembers`, `eligibleTeamMembers`):** Unchanged (`isEligibleProjectStaffRecord`). Both eligible **Employees** and **Interns** remain selectable in `Add Project Member` and `Add member to team`, and Interns retain full project membership and task execution capabilities.

---

## 5. Existing `Team.teamLeadId` Appointments (DB Inspection)

Read-only inspection of `teams` (`team_lead_id IS NOT NULL`) found:
- **18** rows with `team_lead_id IS NOT NULL`, all of which are leftover test-artifact rows (`TM-A-*`, `TM-B-*`, `TM-C-*`) whose linked `User` (`user: null`) and `Project` (`project: null`) were already cleaned up.
- **0** active appointments where `Team.teamLeadId` points to an active Intern without a valid `Employee` profile.
- No historical records, `Team` rows, or `UserRole` assignments were modified.

---

## 6. Automated Test Results

Updated `workspace/tests/pm_ecosystem.test.js` (Section 8, Section 8B, and Section 9) to verify all 10 required scenarios:
1. Active Employee appears in Primary Team Lead dropdown (`<select name="teamLeadId">`).
2. Active Intern does not appear in Primary Team Lead dropdown.
3. Intern submitted via direct POST (`appointTeamLead` and `createProjectTeam`) is rejected with `403`.
4. Mentor-only account is excluded from dropdown and rejected with `403`.
5. Inactive/terminated Employee (`employmentStatus: 'terminated'`) is excluded from dropdown and rejected with `403`.
6. Converted Intern with active approved `Employee` profile (`convertedFromInternId` set, historical `Intern` profile preserved) appears in dropdown and is appointable (`302`).
7. Employees and Interns remain eligible in `Add Project Member` (`<select name="userId">`) and `POST /projects/:id/members` (`302`).
8. Existing valid Employee Team Lead appointments continue working (`tl1`, `dynEmp`).
9. Multiple active Employee Team Lead appointments remain supported (`dynEmp` leading `qaTeam` and `dataTeam`).
10. Removing/replacing appointments preserves base Employee identity (`status: 'active'`), `TeamMember` record, and `AuditLog`.

All **8** workspace test suites passed sequentially after the final edit:
- `milestone1.test.js` — PASSED
- `milestone2.test.js` — PASSED
- `milestone3.test.js` — PASSED
- `milestone4.test.js` — PASSED
- `regression.test.js` — PASSED
- `super_admin_phase1.test.js` — PASSED
- `hr_ecosystem.test.js` — PASSED
- `pm_ecosystem.test.js` — PASSED

---

## 7. Database Impact & Remaining Manual UAT

- **Database Impact:** Zero migrations added; zero database records modified or truncated.
- **Remaining Manual UAT:** Log in as PM in the browser, open a project's **Teams & Primary Team Lead Appointment** tab, confirm the `Primary Team Lead` dropdown lists only active Employees (including converted Interns who are now active Employees) while `Add Project Member` continues listing both Employees and Interns.
