const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  User,
  Employee,
  Project,
  Task,
  UserSkill,
  EmployeeOnboardingItem,
  EmployeeExit,
  KnowledgeArticle,
  CompanyAsset,
  ProjectRisk,
} = require('../models');
const { recordAuditEvent } = require('../services/auditService');
const { getPmAuthorizedProjectAndMemberIds } = require('../services/projectScopeService');

const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

// ==================== SKILL MATRIX & ADVISORY RESOURCE FINDER ====================
exports.skillsPage = async (req, res, next) => {
  try {
    const canVerify = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const [mySkills, allSkills] = await Promise.all([
      UserSkill.findAll({ where: { userId: req.wsUser.id }, order: [['skillName', 'ASC']] }),
      canVerify
        ? UserSkill.findAll({
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'username'] }],
          order: [['verificationStatus', 'ASC'], ['skillName', 'ASC']],
          limit: 100,
        })
        : [],
    ]);
    res.render('ops/skills', {
      title: 'Skill Matrix',
      mySkills,
      allSkills,
      canVerify,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.addSkill = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const skillName = String(req.body.skillName || '').trim().slice(0, 100);
  const category = String(req.body.category || 'Technical').trim().slice(0, 60);
  const proficiency = ['Beginner', 'Intermediate', 'Advanced', 'Expert'].includes(req.body.proficiency) ? req.body.proficiency : 'Intermediate';
  const experienceMonths = Math.max(0, Math.min(600, Number(req.body.experienceMonths) || 0));
  const evidenceUrl = String(req.body.evidenceUrl || '').trim().slice(0, 500) || null;
  if (!skillName) return res.redirect(`${basePath}/ops/skills?error=Skill+name+is+required.`);

  try {
    await UserSkill.create({
      userId: req.wsUser.id,
      skillName,
      category,
      proficiency,
      experienceMonths,
      evidenceUrl,
      verificationStatus: 'Pending',
    });
    res.redirect(`${basePath}/ops/skills?notice=Skill+added+to+matrix.`);
  } catch (error) {
    next(error);
  }
};

exports.verifySkill = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const skill = await UserSkill.findByPk(req.params.id);
    if (!skill) return res.redirect(`${basePath}/ops/skills?error=Skill+not+found.`);
    await skill.update({ verificationStatus: 'Verified', verifiedBy: req.wsUser.id, verifiedAt: new Date() });
    res.redirect(`${basePath}/ops/skills?notice=Skill+verified.`);
  } catch (error) {
    next(error);
  }
};

exports.resourceFinderPage = async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    const proficiency = ['Beginner', 'Intermediate', 'Advanced', 'Expert'].includes(req.query.proficiency) ? req.query.proficiency : '';
    const skillWhere = {};
    if (q) skillWhere.skillName = { [Op.like]: `%${q}%` };
    if (proficiency) skillWhere.proficiency = proficiency;

    const skills = await UserSkill.findAll({
      where: skillWhere,
      include: [{ model: User, as: 'user', where: { status: 'active' }, attributes: ['id', 'fullName', 'username'] }],
      order: [['verificationStatus', 'DESC'], ['experienceMonths', 'DESC']],
      limit: 100,
    });

    const userIds = Array.from(new Set(skills.map((s) => s.userId)));
    const openTasks = userIds.length
      ? await Task.findAll({
        where: { assigneeUserId: { [Op.in]: userIds }, status: { [Op.notIn]: ['Approved', 'Completed'] } },
        attributes: ['assigneeUserId'],
      })
      : [];
    const workloadMap = new Map();
    openTasks.forEach((t) => workloadMap.set(t.assigneeUserId, (workloadMap.get(t.assigneeUserId) || 0) + 1));

    const results = skills.map((s) => ({
      skill: s,
      user: s.user,
      openTaskCount: workloadMap.get(s.userId) || 0,
    }));

    res.render('ops/resource-finder', {
      title: 'Advisory Resource Finder',
      q,
      proficiency,
      results,
    });
  } catch (error) {
    next(error);
  }
};

// ==================== EMPLOYEE ONBOARDING CHECKLIST & EXIT ====================
exports.onboardingExitPage = async (req, res, next) => {
  try {
    const isHrOrAdmin = hasAnyRole(req, 'super_admin', 'hr');
    const [myItems, allItems, employees, exits] = await Promise.all([
      EmployeeOnboardingItem.findAll({ where: { userId: req.wsUser.id }, order: [['id', 'ASC']] }),
      isHrOrAdmin
        ? EmployeeOnboardingItem.findAll({
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName'] },
            { model: Employee, as: 'employee', attributes: ['id', 'employeeCode'] },
          ],
          order: [['id', 'DESC']],
          limit: 80,
        })
        : [],
      isHrOrAdmin
        ? Employee.findAll({
          include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'status'] }],
          order: [['id', 'DESC']],
          limit: 80,
        })
        : [],
      isHrOrAdmin
        ? EmployeeExit.findAll({
          include: [
            { model: User, as: 'user', attributes: ['id', 'fullName', 'status'] },
            { model: Employee, as: 'employee', attributes: ['id', 'employeeCode', 'employmentStatus'] },
          ],
          order: [['id', 'DESC']],
          limit: 50,
        })
        : [],
    ]);

    res.render('ops/lifecycle', {
      title: 'Employee Onboarding & Exit',
      isHrOrAdmin,
      myItems,
      allItems,
      employees,
      exits,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.addOnboardingItem = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const employeeId = Number(req.body.employeeId);
  const title = String(req.body.title || '').trim().slice(0, 180);
  const category = ['Department & Manager', 'Access & Accounts', 'Documents', 'Orientation'].includes(req.body.category)
    ? req.body.category
    : 'Orientation';
  if (!employeeId || !title) return res.redirect(`${basePath}/ops/lifecycle?error=Employee+and+checklist+title+required.`);

  try {
    const emp = await Employee.findByPk(employeeId);
    if (!emp) return res.redirect(`${basePath}/ops/lifecycle?error=Employee+not+found.`);
    await EmployeeOnboardingItem.create({ employeeId: emp.id, userId: emp.userId, category, title });
    res.redirect(`${basePath}/ops/lifecycle?notice=Onboarding+checklist+item+added.`);
  } catch (error) {
    next(error);
  }
};

exports.acknowledgeOnboardingItem = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const item = await EmployeeOnboardingItem.findByPk(req.params.id);
    if (!item) return res.redirect(`${basePath}/ops/lifecycle?error=Item+not+found.`);
    if (item.userId !== req.wsUser.id && !hasAnyRole(req, 'super_admin', 'hr')) {
      return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Cannot acknowledge another employee checklist.' });
    }
    const updateData = {};
    if (item.userId === req.wsUser.id) {
      updateData.acknowledgedByEmployee = true;
      updateData.acknowledgedAt = new Date();
    }
    if (hasAnyRole(req, 'super_admin', 'hr') && req.body.markCompleted === '1') {
      updateData.isCompleted = true;
      updateData.completedBy = req.wsUser.id;
      updateData.completedAt = new Date();
    }
    await item.update(updateData);
    res.redirect(`${basePath}/ops/lifecycle?notice=Checklist+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.initiateExit = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const employeeId = Number(req.body.employeeId);
  const lastWorkingDate = String(req.body.lastWorkingDate || '').trim();
  const exitReason = String(req.body.exitReason || '').trim().slice(0, 255);
  if (!employeeId || !lastWorkingDate || !exitReason) {
    return res.redirect(`${basePath}/ops/lifecycle?error=Employee,+last+working+date,+and+reason+are+required.`);
  }

  try {
    const emp = await Employee.findByPk(employeeId);
    if (!emp) return res.redirect(`${basePath}/ops/lifecycle?error=Employee+not+found.`);
    await EmployeeExit.create({
      employeeId: emp.id,
      userId: emp.userId,
      lastWorkingDate,
      exitReason,
      status: 'Clearance Pending',
      initiatedBy: req.wsUser.id,
    });
    res.redirect(`${basePath}/ops/lifecycle?notice=Employee+exit+initiated.`);
  } catch (error) {
    next(error);
  }
};

exports.finalizeExit = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    await sequelize.transaction(async (transaction) => {
      const exitRec = await EmployeeExit.findByPk(req.params.id, { lock: transaction.LOCK.UPDATE, transaction });
      if (!exitRec) {
        const err = new Error('Exit record not found.');
        err.status = 404;
        throw err;
      }
      const outstandingAssets = await CompanyAsset.findAll({
        where: { assignedUserId: exitRec.userId, status: 'Assigned' },
        attributes: ['id', 'assetTag', 'equipmentName'],
        transaction,
      });
      if (outstandingAssets.length) {
        const summary = outstandingAssets.map((a) => `${a.assetTag} (${a.equipmentName})`).join(', ');
        const err = new Error(`Exit clearance blocked: unreturned assigned asset(s): ${summary}.`);
        err.status = 409;
        throw err;
      }
      await exitRec.update({
        handoverCompleted: true,
        tasksCleared: true,
        assetsCleared: true,
        hrCleared: true,
        status: 'Finalized',
        finalizedBy: req.wsUser.id,
        finalizedAt: new Date(),
      }, { transaction });
      await Employee.update({ employmentStatus: 'resigned' }, { where: { id: exitRec.employeeId }, transaction });
      await User.update({ status: 'inactive' }, { where: { id: exitRec.userId }, transaction });
      await sequelize.query('DELETE FROM workspace_sessions WHERE user_id = :id', {
        replacements: { id: exitRec.userId },
        transaction,
      });
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EMPLOYEE_EXIT_FINALIZED',
      targetType: 'employee_exit',
      targetId: req.params.id,
    });
    res.redirect(`${basePath}/ops/lifecycle?notice=Employee+exit+finalized,+account+deactivated,+and+sessions+revoked.`);
  } catch (error) {
    if (error.status === 404 || error.status === 409) {
      return res.redirect(`${basePath}/ops/lifecycle?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

// ==================== KNOWLEDGE BASE ====================
exports.knowledgeBasePage = async (req, res, next) => {
  try {
    const canPublish = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const q = String(req.query.q || '').trim();
    const category = ['Policies', 'SOPs', 'WFH Guidelines', 'Technical Standards', 'Employee Handbook', 'Intern Guidelines'].includes(req.query.category)
      ? req.query.category
      : '';
    const where = { isPublished: true };
    if (category) where.category = category;
    if (q) where[Op.or] = [{ title: { [Op.like]: `%${q}%` } }, { content: { [Op.like]: `%${q}%` } }];

    const articles = await KnowledgeArticle.findAll({
      where,
      include: [{ model: User, as: 'author', attributes: ['id', 'fullName'] }],
      order: [['createdAt', 'DESC']],
      limit: 60,
    });

    res.render('ops/knowledge', {
      title: 'Knowledge Base & SOPs',
      articles,
      canPublish,
      q,
      category,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createKnowledgeArticle = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 180);
  const category = ['Policies', 'SOPs', 'WFH Guidelines', 'Technical Standards', 'Employee Handbook', 'Intern Guidelines'].includes(req.body.category)
    ? req.body.category
    : 'SOPs';
  const content = String(req.body.content || '').trim();
  if (!title || !content) return res.redirect(`${basePath}/ops/knowledge?error=Title+and+content+are+required.`);

  try {
    await KnowledgeArticle.create({ title, category, content, isPublished: true, createdBy: req.wsUser.id });
    res.redirect(`${basePath}/ops/knowledge?notice=Knowledge+article+published.`);
  } catch (error) {
    next(error);
  }
};

// ==================== ASSET MANAGEMENT ====================
exports.assetsPage = async (req, res, next) => {
  try {
    const isAdminOrHr = hasAnyRole(req, 'super_admin', 'hr');
    const where = isAdminOrHr ? {} : { assignedUserId: req.wsUser.id };
    const [assets, users] = await Promise.all([
      CompanyAsset.findAll({
        where,
        include: [{ model: User, as: 'assignee', attributes: ['id', 'fullName', 'username'] }],
        order: [['id', 'DESC']],
        limit: 100,
      }),
      isAdminOrHr ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] }) : [],
    ]);

    res.render('ops/assets', {
      title: 'Asset Management',
      assets,
      users,
      isAdminOrHr,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createAsset = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const assetTag = String(req.body.assetTag || '').trim().slice(0, 60);
  const equipmentName = String(req.body.equipmentName || '').trim().slice(0, 150);
  const category = String(req.body.category || 'Laptop').trim().slice(0, 60);
  const assignedUserId = req.body.assignedUserId ? Number(req.body.assignedUserId) : null;
  if (!assetTag || !equipmentName) return res.redirect(`${basePath}/ops/assets?error=Asset+tag+and+equipment+name+are+required.`);

  try {
    await CompanyAsset.create({
      assetTag,
      equipmentName,
      category,
      assignedUserId,
      status: assignedUserId ? 'Assigned' : 'Available',
      issuedAt: assignedUserId ? new Date() : null,
      notes: String(req.body.notes || '').trim().slice(0, 255) || null,
    });
    res.redirect(`${basePath}/ops/assets?notice=Asset+registered.`);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${basePath}/ops/assets?error=Asset+tag+already+exists.`);
    }
    next(error);
  }
};

exports.returnAsset = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const asset = await CompanyAsset.findByPk(req.params.id);
    if (!asset) return res.redirect(`${basePath}/ops/assets?error=Asset+not+found.`);
    await asset.update({ status: 'Returned', assignedUserId: null, returnedAt: new Date() });
    res.redirect(`${basePath}/ops/assets?notice=Asset+marked+Returned.`);
  } catch (error) {
    next(error);
  }
};

// ==================== PROJECT RISKS & ISSUES ====================
exports.risksPage = async (req, res, next) => {
  try {
    const canManage = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const isGlobal = hasAnyRole(req, 'super_admin', 'hr');
    let riskWhere = {};
    let projectWhere = {};
    let userWhere = { status: 'active' };
    if (!isGlobal) {
      const { projectIds, memberIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      riskWhere = { projectId: { [Op.in]: projectIds.length ? projectIds : [-1] } };
      projectWhere = { id: { [Op.in]: projectIds.length ? projectIds : [-1] } };
      userWhere = { status: 'active', id: { [Op.in]: memberIds.length ? memberIds : [req.wsUser.id] } };
    }
    const [risks, projects, users] = await Promise.all([
      ProjectRisk.findAll({
        where: riskWhere,
        include: [
          { model: Project, as: 'project', attributes: ['id', 'projectCode', 'name'], required: !isGlobal },
          { model: User, as: 'owner', attributes: ['id', 'fullName'] },
        ],
        order: [['id', 'DESC']],
        limit: 80,
      }),
      Project.findAll({ where: projectWhere, order: [['name', 'ASC']], limit: 80 }),
      User.findAll({ where: userWhere, attributes: ['id', 'fullName'], order: [['fullName', 'ASC']], limit: 100 }),
    ]);

    res.render('ops/risks', {
      title: 'Project Risks & Issues',
      risks,
      projects,
      users,
      canManage,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createRisk = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const projectId = Number(req.body.projectId);
  const title = String(req.body.title || '').trim().slice(0, 180);
  if (!projectId || !title) return res.redirect(`${basePath}/ops/risks?error=Project+and+title+are+required.`);

  try {
    if (!hasAnyRole(req, 'super_admin', 'hr')) {
      const { projectIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      if (!projectIds.includes(projectId)) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'You can only log risks/issues for your assigned projects.' });
      }
    }
    const risk = await ProjectRisk.create({
      projectId,
      itemType: req.body.itemType === 'Issue' ? 'Issue' : 'Risk',
      title,
      severity: ['Low', 'Medium', 'High', 'Critical'].includes(req.body.severity) ? req.body.severity : 'Medium',
      mitigationPlan: String(req.body.mitigationPlan || '').trim() || null,
      ownerUserId: req.body.ownerUserId ? Number(req.body.ownerUserId) : req.wsUser.id,
      dueDate: req.body.dueDate || null,
      status: 'Open',
      createdBy: req.wsUser.id,
    });
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'PROJECT_RISK_CREATED',
      module: 'projects',
      targetType: 'project_risk',
      targetId: risk.id,
      newValue: {
        projectId,
        itemType: risk.itemType,
        title: risk.title,
        severity: risk.severity,
        ownerUserId: risk.ownerUserId,
        dueDate: risk.dueDate,
        status: risk.status,
      },
    }).catch(() => {});
    res.redirect(`${basePath}/ops/risks?notice=Project+risk/issue+logged.`);
  } catch (error) {
    next(error);
  }
};

exports.updateRiskStatus = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const status = ['Open', 'Mitigating', 'Resolved', 'Closed'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.redirect(`${basePath}/ops/risks?error=Invalid+status.`);
  try {
    const risk = await ProjectRisk.findByPk(req.params.id);
    if (!risk) return res.redirect(`${basePath}/ops/risks?error=Risk+not+found.`);
    if (!hasAnyRole(req, 'super_admin', 'hr')) {
      const { projectIds } = await getPmAuthorizedProjectAndMemberIds(req.wsUser.id);
      if (!risk.projectId || !projectIds.includes(risk.projectId)) {
        return res.status(403).render('error', { title: 'Access Denied', statusCode: 403, message: 'Not authorized to update risks outside your assigned projects.' });
      }
    }
    await risk.update({ status });
    res.redirect(`${basePath}/ops/risks?notice=Status+updated.`);
  } catch (error) {
    next(error);
  }
};
