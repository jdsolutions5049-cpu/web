# JD WorkSpace — Task Approval Evidence Guard Report

**Repository:** `C:\Projects\web`  
**Branch:** `feature/jd-workspace-phase-2`  
**Date:** 2026-12-24  
**Status:** Implemented & Unit-Verified (Zero Writes to Operational DB; Awaiting Owner Manual UAT & Schema Decision for `No Attachment Required`)  

---

## 1. Root Cause & Confirmed Incident

Task `JDS-TSK-2026-0393` (`id: 908`) was submitted empty by `dhanu` (`user_id: 188`) at `2026-12-16T13:21:47Z` (`18:51:47 IST`, `AuditLog #13056`: `hasFile: false, prUrl: null`), 78 seconds before empty-submission prevention was added. Although `submitTaskWork` now rejects empty submissions, `updateTaskStatus` previously lacked an approval-evidence check before transitioning to `'Approved'` or `'Completed'`.

---

## 2. Approval Evidence Rules Implemented

Added `isValidEvidenceHttpUrl` and `hasValidTaskSubmissionEvidence` in [workspace/controllers/taskController.js](file:///c:/Projects/web/workspace/controllers/taskController.js), enforced in `updateTaskStatus` **before** `task.update`, `recalculateProjectTracking`, `recordAuditEvent`, `enqueueEmail`, or `Notification.create`:

- **Accepted evidence when transitioning to `Approved` or `Completed`:**
  1. A persisted `ProjectDeliverable` matching **both** `taskId === task.id` AND `projectId === task.projectId` with either:
     - valid file metadata (`fileName` AND `storageKey`), OR
     - a valid `http://` / `https://` `externalUrl` with a valid hostname containing `.`; **OR**
  2. A valid persisted `http://` / `https://` URL directly on the task (`prUrl`, `githubRepoUrl`, or `submissionUrl`).
- **Rejected (HTTP 400, zero side effects):**
  - Tasks with `0` deliverables and `null`/invalid URLs.
  - Deliverables belonging to another `taskId` or another `projectId`.
  - Malformed or non-HTTP URLs (`not-a-url`, `javascript:...`, `https://localhost/only`).
  - Free-text `"No Attachment Required"` in `instructions` or `acceptanceCriteria` **does NOT bypass** the approval guard.
- **UI Clarity ([workspace/views/work/task-detail.ejs](file:///c:/Projects/web/workspace/views/work/task-detail.ejs)):**
  - When `hasSubmittedEvidence` is `false`, **`Approval Locked`** is displayed with a disabled `Approve Submission` button while **`Request Revision`** remains active.

---

## 3. Explicit `No Attachment Required` Policy (Proposed Schema Change — Not Applied)

Inspection of `workspace/models/Task.js` confirms **no** explicit PM-controlled submission-requirement field exists today. Per strict restrictions, **no migration was added silently**.

**Minimal Proposed Migration (Awaiting Owner Approval):**
- Add `submission_requirement` `ENUM('Evidence Required', 'No Attachment Required') NOT NULL DEFAULT 'Evidence Required'` (plus optional `no_attachment_authorized_by` / `no_attachment_authorized_at`) on `tasks`.
- Allow PM/Super Admin to authorize `No Attachment Required` only on non-deliverable tasks, while still requiring structured completion notes and reviewer confirmation.

---

## 4. Workflow Preserved & Historical Task `908` Recovery

- **`Request Revision`** continues working even when a task has `0` deliverables (feedback remains mandatory; same Task ID and Assignee preserved; Employee receives Email + In-App Notification).
- Team Lead final approval (`Approved`/`Completed`) remains blocked (`403`); self-approval remains blocked (`403`).
- **Task `908` was NOT modified via SQL, and `AuditLog #13056` remains intact.**
- **Recovery Procedure:** PM `896` opens `JDS-TSK-2026-0393`, sees **`Approval Locked`**, uses **`Request Revision`** with feedback asking `dhanu` (`188`) to upload a file or provide a valid PR/repository URL, then reviews and approves once valid evidence is persisted.

---

## 5. Verification Results (Zero Operational DB Writes)

Per the requirement not to run write-capable tests against the operational `jd_workspace` database:
- **Syntax Check:** `node --check workspace/controllers/taskController.js` — **PASSED** (exit `0`).
- **EJS Compile Check:** `task-detail.ejs` — **PASSED** (`EJS COMPILE OK`).
- **Zero-DB Unit Assertions (`isValidEvidenceHttpUrl` & `hasValidTaskSubmissionEvidence`):** **PASSED** (exit `0`), covering:
  - valid GitHub PR/HTTP URLs vs. `not-a-url`, `javascript:alert(1)`, `https://localhost/only`, empty/`null`
  - empty task with free-text `"No Attachment Required"` rejected (`false`)
  - other-task (`taskId: 999`) and other-project (`projectId: 999`) deliverables rejected (`false`)
  - malformed deliverable URL rejected (`false`)
  - valid same-task file deliverable (`fileName` + `storageKey`) accepted (`true`)
  - valid same-task URL deliverable & persisted `prUrl` accepted (`true`)
  - invalid persisted `submissionUrl` rejected (`false`)
- **Full 8-Suite End-to-End Integration Run:** **NOT RUN** in this session because existing suites write to `jd_workspace` (no isolated `jd_workspace_test` DB is configured yet).

---

## 6. Migration Impact & Manual UAT Checklist

- **Migration Impact:** Zero migrations created or executed.
- **Manual UAT Checklist:**
  - [ ] Restart local server, log in as PM `896`, open `JDS-TSK-2026-0393` (`id: 908`) → confirm `Approval Locked` appears and `Approve Submission` is disabled while `Request Revision` is enabled.
  - [ ] Attempt a direct `POST /workspace/work/tasks/908/status` with `status=Approved` → confirm **HTTP 400** and Task `908` stays `Under Review`.
  - [ ] Click **`Request Revision`** with mandatory feedback → confirm `dhanu` (`188`) receives notification and resubmits valid evidence → confirm PM can then approve.
