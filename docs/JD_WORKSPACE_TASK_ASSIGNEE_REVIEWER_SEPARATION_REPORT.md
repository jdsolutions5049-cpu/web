# JD WorkSpace — Task Assignee vs. Reviewer Separation & PM Review Workflow Report

**Repository:** `C:\Projects\web`  
**Branch:** `feature/jd-workspace-phase-2`  
**Status:** Implemented & Verified Across All 8 Suites (Awaiting Owner Manual Browser UAT)  

---

## 1. Exact Root Cause

1. **UI Defect (`workspace/views/work/task-detail.ejs`):**
   - `Submission Workspace` (`#wsTaskSubmitForm`) previously checked `((isAssignee && ['In Progress', 'Revision Required'].includes(task.status)) || isReviewer)`. Because of `|| isReviewer`, the assigned Project Manager (or Team Lead / Super Admin reviewer) saw the Employee's `Submit for Review` form on another user's task (`JDS-TSK-2026-0393`).
2. **Backend Authorization Defect (`workspace/controllers/taskController.js` — `submitTaskWork`):**
   - `canSubmit` previously allowed `Number(task.assigneeUserId) === Number(req.wsUser.id) || hasAnyRole(req, 'super_admin', 'project_manager', 'team_lead')`, enabling a PM, Team Lead, or Super Admin to POST deliverables on behalf of another assignee.
3. **Generic Reviewer Status Dropdown (`task-detail.ejs`):**
   - Reviewers previously saw a generic `<select name="status">` instead of explicit `Approve Submission` (PM/SA only) and `Request Revision` (mandatory feedback) actions.

---

## 2. Assignee vs. Reviewer Capability Matrix (`taskCaps`)

Centralized in `taskController.taskDetail`:
- `canSubmit`: `isAssignee && ['In Progress', 'Revision Required'].includes(task.status)`
- `isAwaitingReviewAssignee`: `isAssignee && task.status === 'Under Review'` → renders read-only **`Submitted – Awaiting Reviewer Decision`**
- `canReview`: `isReviewer && !isAssignee` → renders **`Submission Review Workspace`**
- `canApprove`: `canFinalApprove && !isAssignee` → PM / Super Admin only (`Approve Submission`)
- `canRequestRevision`: `isReviewer && !isAssignee` → PM / Super Admin / active appointed Team Lead (`Request Revision` with mandatory feedback)

---

## 3. Task `JDS-TSK-2026-0393` (`id: 908`) & Project-Wide Consistency

- **DB Inspection:** `JDS-TSK-2026-0393` (`JDS-PRJ-2026-092`, `id: 233`) has `status = 'Under Review'`, `teamId = null`, `teamLeadUserId = null`, `assigneeUserId = 188` (`dhanu`), `reviewerUserId = 896` (`Deshmukh Pradeep Jay`), and `deliverables = []`. No DB records were altered.
- **PM View Now:** When PM (`896`) opens Task `908`, the Assignee submit form is **absent**; PM sees **`Submission Review Workspace`** with `Awaiting Assignee Submission` (since `deliverables` is empty) and explicit `Approve Submission` / `Request Revision` actions.
- **Project-Wide Label Consistency:** Both `views/work/task-detail.ejs` and `views/work/project-detail.ejs` (`Tasks` tab) now display `Project-Wide · PM Review` whenever `teamId` is `null`, and `Not documented` for missing description/instructions/acceptance criteria.

---

## 4. Exact Files Modified
- [workspace/controllers/taskController.js](file:///c:/Projects/web/workspace/controllers/taskController.js) — Enforced `authenticatedUserId === task.assigneeUserId` in `submitTaskWork` (`403` for PM/TL/SA on other users' tasks) and added `taskCaps` in `taskDetail`.
- [workspace/views/work/task-detail.ejs](file:///c:/Projects/web/workspace/views/work/task-detail.ejs) — Strict separation between Assignee `Submission Workspace` (`canSubmit`), Assignee read-only `Submitted – Awaiting Reviewer Decision`, and Reviewer `Submission Review Workspace` with explicit `Approve Submission` / `Request Revision` actions.
- [workspace/views/work/project-detail.ejs](file:///c:/Projects/web/workspace/views/work/project-detail.ejs) — Consistent `Project-Wide · PM Review` label in Project `Tasks` tab.
- [workspace/tests/pm_ecosystem.test.js](file:///c:/Projects/web/workspace/tests/pm_ecosystem.test.js) — Added Section 15 verifying Assignee vs. Reviewer separation, `403` on PM/TL delegated submit, `Submission Review Workspace`, and `Project-Wide · PM Review`.

---

## 5. Automated Test Results & Manual Browser UAT Checklist

All **8** workspace test suites ran sequentially after the final edit and passed (exit code `0`):
- `milestone1.test.js`, `milestone2.test.js`, `milestone3.test.js`, `milestone4.test.js`, `regression.test.js`, `super_admin_phase1.test.js`, `hr_ecosystem.test.js`, `pm_ecosystem.test.js` — **ALL 8 SUITES PASSED**.

### Manual Browser UAT Checklist
- [ ] Log in as Employee (`dhanu`), open an `In Progress` task → verify `Submission Workspace` renders; submit PR/file → verify status becomes `Under Review` and view switches to read-only `Submitted – Awaiting Reviewer Decision`.
- [ ] Log in as PM (`Deshmukh Pradeep Jay`), open `JDS-TSK-2026-0393` → verify `Submission Review Workspace` renders (with `Awaiting Assignee Submission` if no files/links) and **no** `Submit for Review` form is shown.
- [ ] Test `Request Revision` (verify mandatory feedback) → Employee sees feedback and `Resubmit for Review` → resubmits → PM clicks `Approve Submission` → verify automatic progress updates.
- [ ] Open `JDS-PRJ-2026-092` `Tasks` tab → verify `Project-Wide · PM Review` displays consistently.
