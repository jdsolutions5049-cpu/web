# JD WorkSpace — Manual Browser UAT Checklist

**Target URL:** `http://localhost:3000/workspace/login`  
**Note:** Automated integration tests have passed, but **human browser UAT has not yet been performed**. Use this checklist to record actual browser results.

| Test ID | Role | Module | Preconditions | Test Steps | Expected Result | Actual Result | Pass / Fail | Evidence / Notes |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| **UAT-SA-01** | Super Admin | Control Room & Projects | Permanent SA active | Log in → open `/workspace/admin/projects` → create project & assign PM | Project created; PM receives notification/email; SA lands on Control Room | | | |
| **UAT-SA-02** | Super Admin | Approval Center & PM Task | PM submits own task | Open `/workspace/admin/approvals` → review PM task → approve | PM task approved; SA cannot self-approve own task | | | |
| **UAT-HR-01** | HR | Interns & Mentors (Opt A/B) | Active Employee & Intern | Open `/workspace/hr/interns` → assign active Employee (no `mentor` role) → reassign to External Mentor | Option A/B form toggles cleanly; `Task Progress` shows real %; emails queued | | | |
| **UAT-HR-02** | HR | Assets & Exit Block | Employee holds unreturned asset | Attempt to finalize Employee Exit on `/workspace/ops/lifecycle` | Finalization blocked until asset is returned | | | |
| **UAT-PM-01** | Project Manager | Teams & Task Lifecycle | PM assigned to project | Create Team → appoint Employee as Team Lead → assign Task to Intern | Intern receives email + In-App notification; TL sees `My Team` | | | |
| **UAT-E2E-01** | Cross-Role (PM/TL/Intern) | Global Task Revision Flow | Task assigned to Intern | 1. Intern submits GitHub PR + PDF on `/work/tasks/:id`<br>2. TL requests `Revision Required` with feedback<br>3. Intern resubmits<br>4. PM approves | Same Task ID preserved; PM notified on TL revision; `v2` history kept; TL blocked from `Approved`; PM final approval updates `My Progress` | | | |
| **UAT-EMP-01** | Employee | My Day & Check In/Out | Active Employee | Log in → verify 2-column `My Day`, Task Board, `My Progress` → click `Check In` then `Check Out` | Dedicated Employee sidebar (no `PPO`/`Certificates`); `Check Out` closes session; `Checked Out` shown | | | |
| **UAT-EMP-02** | Employee | Profile vs Settings & TL | Employee w/ & w/o TL | Open `/workspace/profile` and `/workspace/settings` → test password change & mandatory notifications | Zero overlap between Profile and Settings; `My Team` hides immediately when TL removed | | | |
| **UAT-INT-01** | Intern | My Day & Dedicated Pages | Active Intern | Click `Internship Details`, `Internship Timeline`, `My Mentor`, `My Profile`, `Settings` | Each opens its own page (`200`, `.is-active`), zero redirect to My Day, no `My Skills`/`Documents`/`Certificates` | | | |
| **UAT-SEC-01** | Legacy Mentor | Discontinued Mentor Login | Mentor-only user | Attempt sign-in at `/workspace/login` with Mentor-only account | Login rejected (`403`) with discontinued-account notice; no Mentor Dashboard | | | |
| **UAT-SMTP-01** | Super Admin / HR | Live SMTP Delivery | Valid SMTP config & test mailbox | Trigger password reset or task assignment to authorized test mailbox | Email delivered to test mailbox with IST timestamp and working task link | | | |
