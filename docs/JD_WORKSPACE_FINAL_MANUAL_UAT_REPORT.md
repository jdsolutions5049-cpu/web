# JD WorkSpace — Final Manual Browser UAT Report

**Date:** 24 December 2026  
**Browser:** Google Chrome `159.0.8154.113` (connected directly to running CDP endpoint `http://127.0.0.1:9222`, profile `%TEMP%\jd-workspace-uat-chrome`)  
**Environment:** Isolated `jd_workspace_test` (MySQL `8.0.39`, `EMAIL_DELIVERY_MODE=test`)  
**Server URL (stopped after UAT):** `http://127.0.0.1:3100/workspace/login`  
**Operational DB (`jd_workspace`):** **UNTOUCHED** (`HAS_024: false`, `HAS_025: false`)  
**Live Browser UAT Result:** **21 / 21 PASS** | **0 Console / Runtime Errors**

> [!NOTE]
> The built-in `chrome_devtools` MCP wrapper could not override the default profile `DevToolsActivePort` path, so live browser UAT was executed directly against the already-running Chrome 159 instance on `http://127.0.0.1:9222` using Node.js 24 native WebSocket CDP (`run_cdp_uat.js` + `recheck_uat_3.js`). No second Chrome instance was launched, and no default Chrome profile was touched.

---

## 1. Automated Verification Summary (Separate from Browser UAT)

| Suite | Result | Notes |
| --- | --- | --- |
| Migrations `001`–`025` on `jd_workspace_test` | **PASS** | `task_reference_materials` and `daily_scrum_updates` (with `project_id` in unique key) verified. |
| `node workspace/tests/run_isolated_tests.js` (8 suites) | **PASS** | `milestone1`–`milestone4`, `regression`, `super_admin_phase1`, `hr_ecosystem`, `pm_ecosystem` all exit `0`. |
| `node workspace/tests/security_and_features.test.js` | **PASS** | 22/22 assertions PASS. |
| Operational DB safety check | **PASS** | `jd_workspace` untouched (`HAS_024: false`, `HAS_025: false`). |

---

## 2. Live Chrome Browser UAT Results (All 21 Workflows — All 5 Dashboards)

Screenshots saved in `C:\Users\ab038\.gemini\antigravity\brain\e2ad3fa9-33d4-4aa0-9424-b59b24e13b96\scratch\uat_screenshots\`.

| # | Role | Page / Workflow | Expected Behavior | Actual Observed Behavior | Status | Evidence / Screenshot |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Super Admin | Dashboard & Projects list | Renders without errors; shows `UAT-PRJ-ALPHA` and `UAT-PRJ-DOC`. | HTTP 200; both `UAT-PRJ-ALPHA` and `UAT-PRJ-DOC` visible. | **PASS** | `01_sa_dashboard.png`, `01_sa_projects.png` |
| 2 | Super Admin | `/workspace/work/messages` | Global project & conversation governance visibility. | HTTP 200; `Project Messages` rendered with project switcher. | **PASS** | `02_sa_messages.png` |
| 3 | Super Admin | Task `177` reference material | `UAT Architecture Spec PDF` visible and downloadable. | HTTP 200; ref title visible; download link `/workspace/work/reference-materials/9/download` rendered. | **PASS** | `03_sa_task177_ref.png` |
| 4 | Super Admin | Task `180` review & approval | Reviewer controls visible (no assignee submit form); approval works via UI. | HTTP 200; reviewer form `true`; assignee submit form `false`; approved via UI (`true`). | **PASS** | `04_sa_task180_review.png`, `04_sa_task180_after_approve.png` |
| 5 | HR | `/workspace/hr/interns` tabs | Active, Pending, Completed, and Converted tabs show matching UAT interns & `TASK PROGRESS` column. | All 4 tabs HTTP 200 with matching UAT intern and `TASK PROGRESS` column (`hasCol: true` on all 4; visually confirmed in screenshot). Initial script failed only on case-sensitive `innerText` check because CSS renders `TASK PROGRESS` uppercase. | **PASS** | `05_hr_interns_tabs.png` |
| 6 | HR | Task `177` direct URL | Access denied (403 page). | HTTP 403; `Access Denied` page displayed cleanly. | **PASS** | `06_hr_task177_denied.png` |
| 7 | Project Manager | Dashboard & Projects | Shows assigned `UAT-PRJ-ALPHA` and `UAT-PRJ-DOC`. | HTTP 200; both projects visible. | **PASS** | `07_pm_projects.png` |
| 8 | Project Manager | `/workspace/work/messages?projectId=106` | Peer dropdown includes assigned project members. | HTTP 200; peers: `UAT Team Lead (@uat_tl)`, `UAT Employee One (@uat_emp)`, `UAT Intern Alpha (@uat_int_a)`, `UAT Intern Beta (@uat_int_b)`. | **PASS** | `08_pm_messages.png` |
| 9 | Project Manager | `/workspace/work/scrum` | Shows both Team A and Team B updates (`SECRET_TEAM_B_SCRUM_UPDATE`). | HTTP 200; both Team A and Team B updates visible. | **PASS** | `09_pm_scrum.png` |
| 10 | Project Manager | Task `177` reference upload & form | Reference upload form visible; no `No Attachment Required` bypass. | HTTP 200; reference upload form present; bypass text absent. | **PASS** | `10_pm_task177_ref.png` |
| 11 | Project Manager | Task `178` documentation task | Documentation task details & review view render cleanly. | HTTP 200; `Draft Release Notes Document` rendered cleanly. | **PASS** | `11_pm_task178_doc.png` |
| 12 | Employee / Team Lead | Dashboard & `/workspace/work/my-team` | Conditional `My Team` link; read-only tasks, sprints, and Daily Scrum (no approve/revision/Under Review Queue). | HTTP 200; `My Team` link present; read-only tasks, sprints, Daily Scrum visible; no `Under Review Queue` or `Request Revision`. | **PASS** | `12_tl_my_team.png` |
| 13 | Employee / Team Lead | Task `177` (other member) | No edit/reassign/approve/revision controls. | HTTP 200; status/review form `false`; reassign form `false`. | **PASS** | `13_tl_task177_readonly.png` |
| 14 | Employee / Team Lead | Task `179` (own task) | Normal Employee status & submission controls available. | Task started in `To Do` showing `Start Task` button; clicking `Start Task` transitioned it to `In Progress` and displayed the Submission Workspace form (`hasSubAfterStart: true`). | **PASS** | `14_tl_task179_own.png`, `14_tl_task179_in_progress.png` |
| 15 | Employee / Team Lead | `/workspace/work/messages?projectId=106` | Peer dropdown excludes Team B (`uat_int_b`, `uat_emp`). | HTTP 200; peers: `UAT Project Manager (@uat_pm)`, `UAT Intern Alpha (@uat_int_a)` only. | **PASS** | `15_tl_messages.png` |
| 16 | Employee / Team Lead | `/workspace/work/scrum` | Shows Team A update; hides `SECRET_TEAM_B_SCRUM_UPDATE`. | HTTP 200; Team A visible `true`; Team B hidden `true`. | **PASS** | `16_tl_scrum.png` |
| 17 | Intern | Dashboard & sidebar | Renders cleanly; no Documents/Certificates/Mentor Dashboard links. | No `My Documents`, `My Certificates`, or `Assigned Interns` sidebar entries. | **PASS** | `17_intern_dashboard.png` |
| 18 | Intern | Task `177` reference & submission | `UAT Architecture Spec PDF` visible; no `No Attachment Required`; empty/notes-only submit rejected. | Ref visible `true`; no bypass `true`; notes-only submission returned HTTP `400` (`Submission Evidence Required`). | **PASS** | `18_intern_task177_ref.png`, `18_intern_task177_empty_blocked.png` |
| 19 | Intern | Task `178` doc submission | File upload input rendered for documentation task. | HTTP 200; file upload input present (`true`). | **PASS** | `19_intern_task178_doc.png` |
| 20 | Intern | `/workspace/work/scrum` | Own update visible & editable; `SECRET_TEAM_B_SCRUM_UPDATE` hidden. | HTTP 200; selecting `projectId=106` (`UAT-PRJ-ALPHA`) & `teamId=66` (`UAT Team Alpha`) saved edited text (`edited via Chrome`) with Team B hidden (`true`). | **PASS** | `20_intern_scrum_edited.png` |
| 21 | Intern | `/workspace/work/messages?projectId=106` | Peer dropdown excludes `UAT Intern Beta`. | HTTP 200; peers: `UAT Project Manager (@uat_pm)`, `UAT Team Lead (@uat_tl)` only. | **PASS** | `21_intern_messages.png` |

---

## 3. Observations & Minor Non-Blocking Items

1. **Daily Scrum UX note (Workflow #20):** Submitting `/workspace/work/scrum` without picking `projectId` (bypassing HTML5 `required` attribute via raw `form.submit()`) rightly returns HTTP `403` (`You are not authorized to submit a Daily Scrum update for this project.`). Normal browser users are guided by `required` on the Project dropdown.
2. **Pre-existing non-blocking warnings:** Sequelize `Unknown attributes (roleInTeam)` / `isPrimary` defaults warnings, Moment `DATEONLY` `2026-12%` deprecation warning, and EJS 3 `scope` option deprecation warning.
3. **Pending Owner Approval:** Migrations `024` and `025` have **not** been applied to operational `jd_workspace`.

---

## 4. State Preservation Confirmation

- Temporary isolated UAT server on port `3100`: **Stopped cleanly**.
- Operational `jd_workspace`: **NOT modified** (`HAS_024: false`, `HAS_025: false`).
- Operational records (`dhanu`, Task `908`, `m2_*`, orphan teams, `674` failed `email_queue` rows): **NOT modified**.
- Git working tree: **No commit, push, reset, clean, or discard performed**.
