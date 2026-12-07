const { Op } = require('sequelize');
const { Department, User, Role, Employee, Intern } = require('../models');
const { recordAuditEvent } = require('../services/auditService');

exports.listDepartments = async (req, res, next) => {
  try {
    const [departments, staffUsers, employeeCounts, internCounts] = await Promise.all([
      Department.findAll({
        include: [
          { model: User, as: 'head', attributes: ['id', 'fullName', 'username'] },
          { model: Department, as: 'parentDepartment', attributes: ['id', 'name', 'code'] },
        ],
        order: [['name', 'ASC']],
      }),
      User.findAll({
        where: { status: 'active' },
        include: [{
          model: Role,
          as: 'roles',
          where: { slug: { [Op.in]: ['super_admin', 'hr', 'project_manager', 'team_lead', 'mentor'] } },
          required: true,
          through: { attributes: [] },
        }],
        attributes: ['id', 'fullName', 'username'],
        order: [['fullName', 'ASC']],
      }),
      Employee.findAll({ attributes: ['departmentId'] }),
      Intern.findAll({ attributes: ['departmentId'] }),
    ]);

    const empCountMap = new Map();
    for (const e of employeeCounts) {
      if (e.departmentId) empCountMap.set(e.departmentId, (empCountMap.get(e.departmentId) || 0) + 1);
    }
    const internCountMap = new Map();
    for (const i of internCounts) {
      if (i.departmentId) internCountMap.set(i.departmentId, (internCountMap.get(i.departmentId) || 0) + 1);
    }

    const canManage = req.wsUser.roles.some((r) => r === 'super_admin' || r === 'hr');

    res.render('org/departments', {
      title: 'Departments & Organization',
      departments,
      staffUsers,
      empCountMap,
      internCountMap,
      canManage,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createDepartment = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const code = String(req.body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
  const name = String(req.body.name || '').trim().slice(0, 120);
  const description = String(req.body.description || '').trim().slice(0, 255) || null;
  const headUserId = req.body.headUserId ? Number(req.body.headUserId) : null;
  const parentDepartmentId = req.body.parentDepartmentId ? Number(req.body.parentDepartmentId) : null;

  if (!code || !name) {
    return res.redirect(`${basePath}/org/departments?error=Department+code+and+name+are+required.`);
  }

  try {
    const dept = await Department.create({
      code,
      name,
      description,
      headUserId,
      parentDepartmentId,
      isActive: true,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'DEPARTMENT_CREATED',
      targetType: 'department',
      targetId: dept.id,
      details: { code: dept.code, name: dept.name },
    });

    res.redirect(`${basePath}/org/departments?notice=${encodeURIComponent(`Department ${dept.name} created.`)}`);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${basePath}/org/departments?error=Department+code+or+name+already+exists.`);
    }
    next(error);
  }
};

exports.departmentDetail = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const department = await Department.findByPk(req.params.id, {
      include: [
        { model: User, as: 'head', attributes: ['id', 'fullName', 'email'] },
        { model: Department, as: 'parentDepartment', attributes: ['id', 'name', 'code'] },
        { model: Department, as: 'subDepartments', attributes: ['id', 'name', 'code', 'isActive'] },
        {
          model: Employee,
          as: 'employees',
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'email'] }],
        },
        {
          model: Intern,
          as: 'interns',
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'email'] }],
        },
      ],
    });

    if (!department) {
      return res.redirect(`${basePath}/org/departments?error=Department+not+found.`);
    }

    const canManage = req.wsUser.roles.some((r) => r === 'super_admin' || r === 'hr');
    let allDepartments = [];
    let staffUsers = [];
    let allEmployees = [];
    let allInterns = [];

    if (canManage) {
      [allDepartments, staffUsers, allEmployees, allInterns] = await Promise.all([
        Department.findAll({ where: { id: { [Op.ne]: department.id } }, order: [['name', 'ASC']] }),
        User.findAll({
          where: { status: 'active' },
          include: [{
            model: Role,
            as: 'roles',
            where: { slug: { [Op.in]: ['super_admin', 'hr', 'project_manager', 'team_lead', 'mentor'] } },
            required: true,
            through: { attributes: [] },
          }],
          attributes: ['id', 'fullName'],
          order: [['fullName', 'ASC']],
        }),
        Employee.findAll({ include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] }),
        Intern.findAll({ include: [{ model: User, as: 'user', attributes: ['id', 'fullName'] }] }),
      ]);
    }

    res.render('org/department-detail', {
      title: `${department.name} — Department Report`,
      department,
      allDepartments,
      staffUsers,
      allEmployees,
      allInterns,
      canManage,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.updateDepartment = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const dept = await Department.findByPk(req.params.id);
    if (!dept) return res.redirect(`${basePath}/org/departments?error=Department+not+found.`);

    const name = String(req.body.name || '').trim().slice(0, 120);
    const parentDepartmentId = req.body.parentDepartmentId ? Number(req.body.parentDepartmentId) : null;
    if (!name) return res.redirect(`${basePath}/org/departments/${dept.id}?error=Department+name+is+required.`);
    if (parentDepartmentId === dept.id) {
      return res.redirect(`${basePath}/org/departments/${dept.id}?error=A+department+cannot+be+its+own+parent.`);
    }

    await dept.update({
      name,
      description: String(req.body.description || '').trim().slice(0, 255) || null,
      headUserId: req.body.headUserId ? Number(req.body.headUserId) : null,
      parentDepartmentId,
      isActive: req.body.isActive === 'on',
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'DEPARTMENT_UPDATED',
      targetType: 'department',
      targetId: dept.id,
    });

    res.redirect(`${basePath}/org/departments/${dept.id}?notice=Department+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.assignEmployee = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const dept = await Department.findByPk(req.params.id);
    const employee = await Employee.findByPk(req.body.employeeId);
    if (!dept || !employee) {
      return res.redirect(`${basePath}/org/departments/${req.params.id}?error=Department+or+employee+not+found.`);
    }

    await employee.update({ departmentId: dept.id, departmentName: dept.name });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_DEPARTMENT_ASSIGNED',
      targetType: 'employee',
      targetId: employee.id,
      details: { departmentId: dept.id, departmentCode: dept.code },
    });

    res.redirect(`${basePath}/org/departments/${dept.id}?notice=Employee+assigned+to+${encodeURIComponent(dept.name)}.`);
  } catch (error) {
    next(error);
  }
};

exports.assignIntern = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const dept = await Department.findByPk(req.params.id);
    const intern = await Intern.findByPk(req.body.internId);
    if (!dept || !intern) {
      return res.redirect(`${basePath}/org/departments/${req.params.id}?error=Department+or+intern+not+found.`);
    }

    await intern.update({ departmentId: dept.id });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'INTERN_DEPARTMENT_ASSIGNED',
      targetType: 'intern',
      targetId: intern.id,
      details: { departmentId: dept.id, departmentCode: dept.code },
    });

    res.redirect(`${basePath}/org/departments/${dept.id}?notice=Intern+assigned+to+${encodeURIComponent(dept.name)}.`);
  } catch (error) {
    next(error);
  }
};
