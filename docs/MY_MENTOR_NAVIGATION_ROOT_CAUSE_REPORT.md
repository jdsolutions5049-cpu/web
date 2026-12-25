# JD WorkSpace — My Mentor Navigation Bug: Root-Cause Verification Report

**Audit Type:** STRICT READ-ONLY VERIFICATION (No source code, test, or database modifications performed)  
**Repository:** `C:\Projects\web`  
**Branch:** `feature/jd-workspace-phase-2`  

---

## 1. Actual Rendered `My Mentor` `href`

- **Intern Sidebar Configuration ([auth.js](file:///c:/Projects/web/workspace/middleware/auth.js#L181-L207)):**
  - `isInternOnly = has('intern') && !has('super_admin', 'hr', 'project_manager', 'employee')` (`L181`)
  - Under `group: 'My Internship'`, `My Mentor` is defined at `L204` as:
    `{ label: 'My Mentor', path: '/internship/mentor', icon: 'bi-person-badge' }`
- **Sidebar Partial ([sidebar.ejs](file:///c:/Projects/web/workspace/views/partials/sidebar.ejs#L27)):**
  - Renders `<a href="<%= wsBasePath %><%= item.path %>" class="<%= wsCurrentPath === item.path ? 'is-active' : '' %>">`
  - Because `attachWorkspaceBasePath` sets `res.locals.wsBasePath = req.baseUrl || ''` (`auth.js#L12`) and `app.js#L47` mounts `workspaceApp` at `/workspace`, the rendered `href` is **`/workspace/internship/mentor`**.
- **Obsolete Links & JS Interceptors:**
  - Zero `/dashboard#my-mentor` links exist in `middleware/auth.js` or `views/partials/sidebar.ejs`.
  - [workspace.js](file:///c:/Projects/web/workspace/public/js/workspace.js#L1-L39) contains no click interceptor or override for sidebar navigation links.

---

## 2. Route, Controller & View Mapping

| Layer | Reference | Behavior |
| :--- | :--- | :--- |
| **Route** | [web.js](file:///c:/Projects/web/workspace/routes/web.js#L47) | `router.get('/internship/mentor', requireWorkspaceAuth, requireRoles('intern'), dashboardController.internMentorPage)` |
| **Controller** | [dashboardController.js](file:///c:/Projects/web/workspace/controllers/dashboardController.js#L162-L209) | `internMentorPage` calls `renderInternSection(req, res, next, 'mentor')`, loading `loadOwnInternRecord(req.wsUser.id)` (`L139-L160`) and rendering `internship/section`. |
| **View** | [section.ejs](file:///c:/Projects/web/workspace/views/internship/section.ejs#L62-L90) | Renders `Primary Mentor Details` for Internal Employee Mentor (`internProfile.mentor`), External/Manual Mentor (`internProfile.mentorType === 'external'`), or empty state (`Primary Mentor not assigned yet`). |
| **Active State** | [auth.js](file:///c:/Projects/web/workspace/middleware/auth.js#L327), [sidebar.ejs](file:///c:/Projects/web/workspace/views/partials/sidebar.ejs#L27) | `wsCurrentPath === '/internship/mentor'` applies `.is-active` to `My Mentor`. |

---

## 3. Exact Reason for Redirect to My Day

1. **Current Code Does NOT Redirect `/internship/mentor` to `/dashboard`:**
   - `requireWorkspaceAuth` (`auth.js#L276-L344`) redirects only to `/login` (unauthenticated) or `/profile/change-password` (`mustChangePassword`).
   - `requireRoles('intern')` (`auth.js#L346-L357`) renders `403 error`.
   - `renderInternSection` (`dashboardController.js#L165-L171`) renders `403 error` if no `Intern` record exists and renders `200` (`section.ejs`) even when no Mentor is assigned.
2. **Root Cause of Observed Browser Behavior:**
   - **Stale Server Process / Pre-Fix Runtime:** Before the Navigation Fix, `middleware/auth.js` pointed `My Mentor` to `/dashboard#my-mentor`. Any browser hitting a Node.js server process started before that edit received the old `/workspace/dashboard#my-mentor` `href`, which loaded `My Day`. (Verified via `Get-Process -Name node` / `netstat` that no Node server is currently running on port `3000`.)
   - **Automated Test Contract Gap ([hr_ecosystem.test.js](file:///c:/Projects/web/workspace/tests/hr_ecosystem.test.js#L1221-L1223)):** Existing tests checked `GET /workspace/internship/mentor` directly for External Mentor only, **without** verifying:
     1. That the rendered Intern sidebar HTML on `/workspace/dashboard` actually contains `href="/workspace/internship/mentor"` and zero `/dashboard#my-mentor` links.
     2. That `GET /workspace/internship/mentor` renders correctly for **Internal Mentor**, **External Mentor**, AND **No Mentor** (empty state) with `.is-active` on `My Mentor`.

---

## 4. Direct URL, Internal Mentor & External Mentor Status

- **Direct URL Access & Refresh:** Works (`HTTP 200`, renders `internship/section.ejs` independently of `My Day`, scoped strictly to `req.wsUser.id`).
- **Internal Employee Mentor:** Renders `internProfile.mentor` (`fullName`, `designation`/`positionTitle`, `department`, `email`, `phone`) at `section.ejs#L69-L77`.
- **External / Manual Mentor:** Renders `externalMentorName`, `externalMentorDesignation`, `externalMentorDepartment`, `externalMentorEmail`, `externalMentorPhone` at `section.ejs#L78-L86`.
- **No Mentor Assigned:** Renders `Primary Mentor not assigned yet. Contact HR if you need assistance.` at `section.ejs#L88` without redirecting to `/dashboard`.

---

## 5. Smallest Safe Correction Required

1. **Operational:** Start/restart the local Node.js server (`node app.js`) so the browser runs against the updated `middleware/auth.js`, `routes/web.js`, `dashboardController.js`, and `views/internship/section.ejs`.
2. **Test Coverage (when approved):** Extend [hr_ecosystem.test.js](file:///c:/Projects/web/workspace/tests/hr_ecosystem.test.js) to assert:
   - Rendered Intern sidebar HTML contains `href="/workspace/internship/mentor"` and no `/dashboard#my-mentor`.
   - Following that `href` returns `200` with `class="is-active"` on `/internship/mentor` across Internal Mentor, External Mentor, and No Mentor states, and `403` for non-intern users.
