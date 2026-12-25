# JD WorkSpace — Development Status

**Branch:** `feature/jd-workspace-phase-2`  
**Database:** MySQL (`jd_workspace`) via Sequelize 6 + `mysql2` (independent from main-site MongoDB)

## Completed Phases

### Phase 1 — Infrastructure & Host Routing
- Isolated `workspace/app.js` sub-application
- Hostname routing for `workspace.jdsolutionss.com` + dev fallback `/workspace`
- Independent MySQL connection (`workspace/config/database.js`) & `/workspace/health`
- Separate security headers and static assets (`workspace/public`)

### Phase 2A — Authentication & RBAC
- Versioned migration `001_phase2a_auth_rbac` (`users`, `roles`, `user_roles`, `workspace_sessions`, `login_history`, `audit_logs`)
- Six roles: `super_admin`, `hr`, `project_manager`, `team_lead`, `mentor`, `intern`
- `crypto.scrypt` password hashing, `MySQLSessionStore`, CSRF protection, login rate limiting, audit logging
- Super Admin bootstrap (`bootstrapAdmin.js`)

### Phase 2B — Intern & Employee Onboarding, Recruitment & Profile
- Versioned migration `002_phase2b_intern_employee_onboarding` (`sequences`, `domains`, `batches`, `candidates`, `interns`, `employees`, `email_delivery_logs`, plus `users.phone`, `must_change_password`, `temp_password_expires_at`)
- Transaction-safe concurrent ID generation (`JDS-INT-YYYY-0001`, `JDS-EMP-YYYY-0001`, `JDS-B-YYYY-001`)
- Candidate pipeline (`/hr/candidates`) with status updates and one-click conversion to Intern
- Configurable IT & Mechanical domains + Batch management (`/hr/batches`)
- Intern management (`/hr/interns`) with mentor assignment, resend welcome email, and Intern-to-Employee conversion
- Employee onboarding (`/hr/employees`)
- Reusable SMTP mail service (`workspace/services/mailService.js`) with delivery logging
- User profile (`/profile`) and forced first-login password change (`/profile/change-password`)

### Phase 3 — Organization & Department Management
- Versioned migration `003_phase3_organization_departments` (`departments` table seeded with 5 initial departments, plus `department_id` on `employees` and `interns`)
- Flexible parent/sub-department hierarchy, department head assignment, and active/inactive status
- Department detail & report view (`/org/departments/:id`) with employee/intern assignment and audit logging

### Phase 4 — Project, Client & Team Management
- Versioned migration `004_phase4_projects_clients_teams` (`clients`, `teams`, `team_members`, `projects`, `project_members`, `project_milestones`, `project_comments`)
- Sequential codes (`JDS-CL-YYYY-001`, `JDS-TM-YYYY-001`, `JDS-PRJ-YYYY-001`)
- Client-sensitive data & budget restricted to `super_admin`, `hr`, and `project_manager`
- Project detail pages with milestones, progress tracking, member allocation, and comments
- Live project & team counts integrated into Dashboard

### Phase 5 — Kanban Task Management & Sprints
- Versioned migration `005_phase5_tasks_sprints` (`sprints`, `tasks`, `task_checklists`, `task_comments`)
- Kanban Board & List views (`/work/tasks`) with project/priority filters and overdue alerts
- Sprint planning & history (`/work/sprints`) with `JDS-SPR-YYYY-001` codes
- Task submission workflow (`Under Review`) with GitHub/PR/Demo URLs and reviewer-only approval (`403` enforced against intern self-approval)

### Phase 6 — Attendance, Leave & Daily Stand-up Reports
- Versioned migration `006_phase6_attendance_leave_reports` (`system_settings`, `holidays`, `attendance_logs`, `leave_requests`, `daily_reports`)
- Check-in / check-out with working hours, configurable 75% attendance threshold, holiday calendar, and HR corrections with audit logging
- Leave application & role-restricted approval workflow
- Daily stand-up reports (yesterday, today, blockers, hours) with Mentor/Lead feedback

### Phase 7 — Learning Hub, Assessments & Evaluation Rubrics
- Versioned migration `007_phase7_learning_evaluations` (`learning_resources`, `learning_progress`, `evaluation_rubrics`, `evaluations`)
- Learning Hub (`/learning`) with categorized courses/guidelines, mandatory onboarding flags, and per-user completion tracking
- Configurable evaluation rubric (default 25/25/15/10/10/10/5 = 100%) and weighted performance evaluations (`/performance`)

### Phase 8 — Private Document Management & Notifications
- Versioned migration `008_phase8_documents_notifications` (`documents`, `announcements`, `notifications`)
- Private file uploads stored outside `public/` in `workspace/uploads/documents/` (5 MB limit, extension allowlist, UUID storage keys, `X-Content-Type-Options: nosniff` downloads)
- Document versioning, HR/Admin verification, and owner/HR-only download authorization (`403` for unauthorized access)
- Targeted company announcements (`All`, `Interns`, `Employees`) with unread notification badges and mark-read actions

### Phase 9 — Performance Recognition, Certificates & PPO Tracking
- Versioned migration `009_phase9_recognition_certificates_ppo` (`recognitions`, `certificates`, `ppo_records`)
- Positive recognition badges & appreciation wall (`/career/recognition`)
- Internship completion eligibility checks, `JDS-CERT-YYYY-0001` issuance, printable certificate view, and public verification portal (`/verify/:code`) without private data exposure
- PPO recommendation, technical/HR interview tracking, and HR/Admin decision workflow (`/career/ppo`)

### Phase 10 — Advanced Reports, Analytics & Integration Readiness
- Live organization analytics (`/analytics`) with date, department, batch, and domain filters
- Safe CSV exports (`/analytics/export`) for `interns`, `employees`, `tasks`, `attendance`, and `certificates` with formula-injection protection and audit logging
- Disabled-by-default optional integrations status registry (`workspace/services/integrations.js`)

### Phase 11 — Final Security Audit, Regression Suite & Deployment Prep
- Consolidated automated regression suite (`workspace/tests/regression.test.js`) passing all infrastructure, auth, RBAC, and main-website assertions
- Updated `.env.example` with safe placeholders for all Phase 1–10 variables
- Created MilesWeb production deployment & rollback guide (`workspace/DEPLOYMENT.md`)

### Milestone 1 — Governance, Shifts, Leave Policy, Dynamic Domains & Private Resumes
- Versioned migration `010_milestone1_governance_shifts_leave` (`employee` base role `hierarchy_level: 15`, `users.status` `blocked` + `previous_status`/`blocked_*`, `interns`/`employees` `approval_status` + legacy backfill, `candidates` `resume_*`/`interview_*`, `shifts`, `user_shift_assignments`, `leave_requests` `Recorded` + routing/reversal, `attendance_logs` `source_leave_request_id`/`is_voided`/`reversed_*`, `leave_attendance_conflicts`, `task_reassignments`)
- Mandatory Super Admin approval queue (`/admin/approvals`) for HR-onboarded Interns and Employees, with rejection resubmission and zero plaintext password exposure
- Multi-role `employee` base role RBAC (`employee` + optional `hr`, `project_manager`, `team_lead`, `mentor`) and `403` guard preventing HR from granting `super_admin`
- Super Admin Global Search (`/admin/search`) and 360° User Detail (`/admin/users/:id`) with non-destructive Block/Reactivate, session revocation, and password reset initiation
- Unified HR Shift Management (`/hr/shifts`, `/hr/shifts/my`) for Employees and Interns with shift-driven late attendance checks
- Confirmed Leave Approval Policy (`Intern/Employee/Mentor/TL/PM -> HR`, `HR -> Super Admin`, `Super Admin -> Recorded`), `403` for PM/TL, non-destructive `is_voided` leave reversal, `leave_attendance_conflicts` detection, and transactional `task_reassignments`
- Inline dynamic Domain creation with duplicate prevention and active/inactive toggle, plus private 5 MB PDF/DOC/DOCX resume upload with magic-byte signature verification and HR/SA-only download
- Automated Milestone 1 acceptance suite (`workspace/tests/milestone1.test.js`) and Phase 1–11 regression suite (`workspace/tests/regression.test.js`) passing
- Corrective Migration `011_milestone1_attendance_integrity` (`active_user_date` generated column + `uniq_attendance_active_user_date` unique index, `leave_attendance_conflicts.conflict_type` + nullable `existing_attendance_id`), transactional `LOCK.UPDATE` serialization in `checkIn`/`correctAttendance`/`decideLeave`, and per-date shift resolution during leave approval

## Pending Phases
- **Milestone 2 — Seven Role Dashboards & Collaboration** (Completed, Migration `012_milestone2_meetings_notifications`, `workspace/tests/milestone2.test.js` passing): 7 distinct role dashboards, Universal My Day, grouped role-aware sidebar, scoped Meetings + RSVP + isolated meeting attendance, versioned immutable Minutes, Decision Register with superseding, idempotent Action Item → Task conversion, and scoped Direct Notification Center with deduplication.
- **Milestone 3 — Workforce, Remote Work & Deliverables** (Completed, Migration `013_milestone3_workforce_deliverables`, `workspace/tests/milestone3.test.js` passing): Office/WFH/Hybrid/Flexible attendance modes, multiple breaks + HR open-break correction + missed-checkout detection + net working hours, Team Availability Board, Task Time Logs with approved-record lock, and 25 MB streaming Project Deliverables to private storage with magic-byte validation and no auto-ZIP extraction.
- **Milestone 4 — Skills & Company Operations** (Completed, Migration `014_milestone4_skills_operations`, `workspace/tests/milestone4.test.js` passing): Skill Matrix with verification, Advisory Resource Finder, Employee Onboarding Checklist & Acknowledgement, Employee Exit Management with transactional deactivation & session revocation, Knowledge Base, Asset Management, and Project Risks & Issues.
- **Staging & MilesWeb Production Readiness**: Completed locally; ready for staging deployment and final owner production authorization.

### Phase 1 (Role-by-Role) — Super Admin Control Room & Central SMTP Automation
- Versioned migration `015_super_admin_control_room_smtp` (69 tables total): `audit_logs` IST/module/diff/correlation columns, `designations`, `projects` priority/recovery/explanation/status expansion, `project_official_documents`, `approval_requests` + `approval_history`, `notifications` multi-links & sender-only edit history, `work_sessions` + `monitoring_agents` + `monitoring_screenshots`, `smtp_configs` + `email_templates` (16 templates) + `email_queue`.
- Super Admin Control Room (`/dashboard` for `super_admin`), Workforce Directory 360° (`/admin/workforce`), Live Workforce Monitor with 30s auto-refresh & honest Desktop Agent status (`/admin/live-monitor`), Project Control Center with health rules & Official Project Documents (`/admin/projects`), Approval & Decision Center with Direct Edit & Approve / Edit & Send Back (`/admin/approvals`), HR Accountability Center (`/admin/hr-accountability`), Notification Control Center with 7-role matrix & sender-only edit (`/admin/notifications`), PDF & XLSX Reports (`/admin/reports`), IST Audit Trail (`/admin/audit-logs`), Company Settings & Designations (`/admin/settings`, no Shift UI), and Central SMTP Automation Center (`/admin/smtp`).
- Automated acceptance suite `workspace/tests/super_admin_phase1.test.js` and all Milestones 1–4 + Phase 11 regression suites passing.
