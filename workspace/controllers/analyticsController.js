const { Op } = require('sequelize');
const {
  User,
  Department,
  Domain,
  Batch,
  Intern,
  Employee,
  Project,
  Task,
  AttendanceLog,
  LeaveRequest,
  DailyReport,
  Evaluation,
  Certificate,
  PpoRecord,
} = require('../models');
const { getIntegrationStatus } = require('../services/integrations');
const { recordAuditEvent } = require('../services/auditService');
const { getPmAuthorizedProjectAndMemberIds } = require('../services/projectScopeService');

const csvCell = (value) => {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

const toCsv = (headers, rows) => {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return lines.join('\r\n');
};

exports.analyticsPage = async (req, res, next) => {
  try {
    const isGlobalAnalytics = ['super_admin', 'hr'].some((r) => req.wsUser.roles.includes(r));
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    const batchId = req.query.batchId ? Number(req.query.batchId) : null;
    const domainId = req.query.domainId ? Number(req.query.domainId) : null;

    const dateRangeWhere = (field) => {
      if (startDate && endDate) return { [field]: { [Op.between]: [startDate, endDate] } };
      if (startDate) return { [field]: { [Op.gte]: startDate } };
      if (endDate) return { [field]: { [Op.lte]: endDate } };
      return {};
    };

    const today = new Date().toISOString().slice(0, 10);

    if (!isGlobalAnalytics) {
      const { projectIds, memberIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      const projFilter = projectIds.length ? { id: { [Op.in]: projectIds } } : { id: -1 };
      const taskProjFilter = projectIds.length ? { projectId: { [Op.in]: projectIds } } : { projectId: -1 };
      const memberAttFilter = { userId: { [Op.in]: memberIds }, ...dateRangeWhere('attendanceDate') };
      const memberRepFilter = { userId: { [Op.in]: memberIds }, ...dateRangeWhere('reportDate') };

      const [totalProjects, completedProjects, totalTasks, pendingReviews, overdueTasks, attendanceCount, dailyReportsCount] = await Promise.all([
        Project.count({ where: projFilter }),
        Project.count({ where: { ...projFilter, status: 'Completed' } }),
        Task.count({ where: taskProjFilter }),
        Task.count({ where: { ...taskProjFilter, status: 'Under Review' } }),
        Task.count({ where: { ...taskProjFilter, dueDate: { [Op.lt]: today }, status: { [Op.notIn]: ['Approved', 'Completed', 'Cancelled'] } } }),
        AttendanceLog.count({ where: memberAttFilter }),
        DailyReport.count({ where: memberRepFilter }),
      ]);

      return res.render('analytics/index', {
        title: 'Project Analytics',
        isGlobalAnalytics: false,
        stats: {
          totalInterns: null,
          totalEmployees: null,
          activeBatches: null,
          totalDepartments: null,
          totalProjects,
          completedProjects,
          totalTasks,
          pendingReviews,
          overdueTasks,
          attendanceCount,
          pendingLeaves: null,
          dailyReportsCount,
          avgEvaluationScore: null,
          certificatesIssued: null,
          ppoOffered: null,
        },
        filters: { startDate, endDate, departmentId, batchId, domainId },
        departments: [],
        batches: [],
        domains: [],
      });
    }

    const internWhere = {};
    if (departmentId) internWhere.departmentId = departmentId;
    if (batchId) internWhere.batchId = batchId;
    if (domainId) internWhere.domainId = domainId;

    const empWhere = {};
    if (departmentId) empWhere.departmentId = departmentId;

    const [
      totalInterns,
      totalEmployees,
      activeBatches,
      totalDepartments,
      totalProjects,
      completedProjects,
      totalTasks,
      pendingReviews,
      overdueTasks,
      attendanceCount,
      pendingLeaves,
      dailyReportsCount,
      evals,
      certificatesIssued,
      ppoOffered,
      departments,
      batches,
      domains,
    ] = await Promise.all([
      Intern.count({ where: internWhere }),
      Employee.count({ where: empWhere }),
      Batch.count({ where: { status: 'active' } }),
      Department.count({ where: { isActive: true } }),
      Project.count(),
      Project.count({ where: { status: 'Completed' } }),
      Task.count(),
      Task.count({ where: { status: 'Under Review' } }),
      Task.count({ where: { dueDate: { [Op.lt]: today }, status: { [Op.notIn]: ['Approved', 'Completed', 'Cancelled'] } } }),
      AttendanceLog.count({ where: dateRangeWhere('attendanceDate') }),
      LeaveRequest.count({ where: { status: 'Pending' } }),
      DailyReport.count({ where: dateRangeWhere('reportDate') }),
      Evaluation.findAll({ attributes: ['weightedTotal'] }),
      Certificate.count({ where: { status: 'Issued' } }),
      PpoRecord.count({ where: { decision: ['Offered', 'Accepted'] } }),
      Department.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      Batch.findAll({ order: [['startDate', 'DESC']] }),
      Domain.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
    ]);

    const avgEvaluationScore = evals.length
      ? Number((evals.reduce((sum, e) => sum + Number(e.weightedTotal), 0) / evals.length).toFixed(2))
      : 0;

    const [allEmployees, allInterns] = await Promise.all([
      Employee.findAll({
        where: empWhere,
        include: [
          { model: Department, as: 'department', attributes: ['id', 'name'], required: false },
          { model: User, as: 'user', attributes: ['status'], required: false },
        ],
      }),
      Intern.findAll({
        where: internWhere,
        include: [
          { model: Department, as: 'department', attributes: ['id', 'name'], required: false },
          { model: User, as: 'user', attributes: ['status'], required: false },
        ],
      }),
    ]);

    const deptCounts = new Map();
    const positionCounts = new Map();
    const statusCounts = { active: 0, pending: 0, inactive: 0 };

    for (const emp of allEmployees) {
      const dName = emp.department ? emp.department.name : (emp.departmentName || 'Unassigned');
      const dEntry = deptCounts.get(dName) || { department: dName, employees: 0, interns: 0 };
      dEntry.employees += 1;
      deptCounts.set(dName, dEntry);

      const pos = emp.positionTitle || emp.designation || 'Unassigned';
      positionCounts.set(pos, (positionCounts.get(pos) || 0) + 1);

      const st = emp.user ? emp.user.status : 'pending';
      if (st === 'active') statusCounts.active += 1;
      else if (st === 'pending') statusCounts.pending += 1;
      else statusCounts.inactive += 1;
    }

    for (const intr of allInterns) {
      const dName = intr.department ? intr.department.name : 'Unassigned';
      const dEntry = deptCounts.get(dName) || { department: dName, employees: 0, interns: 0 };
      dEntry.interns += 1;
      deptCounts.set(dName, dEntry);

      const st = intr.user ? intr.user.status : 'pending';
      if (st === 'active') statusCounts.active += 1;
      else if (st === 'pending') statusCounts.pending += 1;
      else statusCounts.inactive += 1;
    }

    res.render('analytics/index', {
      title: 'Reports & Analytics',
      isGlobalAnalytics: true,
      stats: {
        totalInterns,
        totalEmployees,
        activeBatches,
        totalDepartments,
        totalProjects,
        completedProjects,
        totalTasks,
        pendingReviews,
        overdueTasks,
        attendanceCount,
        pendingLeaves,
        dailyReportsCount,
        avgEvaluationScore,
        certificatesIssued,
        ppoOffered,
      },
      hrBreakdown: {
        byDepartment: Array.from(deptCounts.values()),
        byPosition: Array.from(positionCounts.entries()).map(([position, count]) => ({ position, count })),
        byAccountStatus: statusCounts,
      },
      filters: { startDate, endDate, departmentId, batchId, domainId },
      departments,
      batches,
      domains,
      integrations: getIntegrationStatus(),
    });
  } catch (error) {
    next(error);
  }
};

exports.exportCsv = async (req, res, next) => {
  const dataset = String(req.query.dataset || '').trim();
  const basePath = req.baseUrl || '';
  const isGlobalAnalytics = ['super_admin', 'hr'].some((r) => req.wsUser.roles.includes(r));

  try {
    if (!isGlobalAnalytics && ['interns', 'employees', 'certificates'].includes(dataset)) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        statusCode: 403,
        message: 'Company-wide HR, employee, intern, and certificate exports are restricted to HR and Super Admin.',
      });
    }
    const pmScope = !isGlobalAnalytics ? await getPmAuthorizedProjectAndMemberIds(req.wsUser.id) : null;
    let csvContent = '';
    let filename = `jds-${dataset || 'report'}.csv`;

    if (dataset === 'interns') {
      const rows = await Intern.findAll({
        include: [
          { model: User, as: 'user', attributes: ['fullName', 'email', 'username'] },
          { model: Domain, as: 'domain', attributes: ['name'] },
          { model: Batch, as: 'batch', attributes: ['batchCode', 'name'] },
        ],
        order: [['createdAt', 'DESC']],
      });
      csvContent = toCsv(
        ['Intern ID', 'Full Name', 'Email', 'Domain', 'Batch', 'Mode', 'Joining Date', 'Status'],
        rows.map((i) => [
          i.internCode,
          i.user?.fullName || '',
          i.user?.email || '',
          i.domain?.name || '',
          i.batch ? `${i.batch.batchCode} ${i.batch.name}` : '',
          i.mode,
          i.joiningDate,
          i.completionStatus,
        ])
      );
    } else if (dataset === 'employees') {
      const rows = await Employee.findAll({
        include: [{ model: User, as: 'user', attributes: ['fullName', 'email'] }],
        order: [['createdAt', 'DESC']],
      });
      csvContent = toCsv(
        ['Employee ID', 'Full Name', 'Email', 'Department', 'Designation', 'Type', 'Joining Date', 'Status'],
        rows.map((e) => [
          e.employeeCode,
          e.user?.fullName || '',
          e.user?.email || '',
          e.departmentName || '',
          e.designation,
          e.employmentType,
          e.joiningDate,
          e.employmentStatus,
        ])
      );
    } else if (dataset === 'tasks') {
      const taskWhere = pmScope
        ? (pmScope.projectIds.length ? { projectId: { [Op.in]: pmScope.projectIds } } : { projectId: -1 })
        : {};
      const rows = await Task.findAll({
        where: taskWhere,
        include: [
          { model: Project, as: 'project', attributes: ['projectCode', 'name'] },
          { model: User, as: 'assignee', attributes: ['fullName'] },
        ],
        order: [['createdAt', 'DESC']],
      });
      csvContent = toCsv(
        ['Task Code', 'Title', 'Project', 'Assignee', 'Priority', 'Status', 'Due Date'],
        rows.map((t) => [
          t.taskCode,
          t.title,
          t.project ? `${t.project.projectCode} ${t.project.name}` : '',
          t.assignee?.fullName || 'Unassigned',
          t.priority,
          t.status,
          t.dueDate || '',
        ])
      );
    } else if (dataset === 'attendance') {
      const attWhere = pmScope ? { userId: { [Op.in]: pmScope.memberIds } } : {};
      const rows = await AttendanceLog.findAll({
        where: attWhere,
        include: [{ model: User, as: 'user', attributes: ['fullName', 'username'] }],
        order: [['attendanceDate', 'DESC']],
        limit: 2000,
      });
      csvContent = toCsv(
        ['Date', 'User', 'Mode', 'Status', 'Hours'],
        rows.map((a) => [
          a.attendanceDate,
          a.user?.fullName || '',
          a.mode,
          a.status,
          a.workingHours || '',
        ])
      );
    } else if (dataset === 'certificates') {
      const rows = await Certificate.findAll({ order: [['issueDate', 'DESC']] });
      csvContent = toCsv(
        ['Certificate Number', 'Verification Code', 'Intern Name', 'Domain', 'Start Date', 'End Date', 'Issue Date', 'Status'],
        rows.map((c) => [
          c.certificateNumber,
          c.verificationCode,
          c.internName,
          c.domainName,
          c.startDate,
          c.endDate,
          c.issueDate,
          c.status,
        ])
      );
    } else {
      return res.redirect(`${basePath}/analytics`);
    }

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'ANALYTICS_CSV_EXPORTED',
      targetType: 'report',
      details: { dataset },
    });

    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(csvContent);
  } catch (error) {
    next(error);
  }
};
