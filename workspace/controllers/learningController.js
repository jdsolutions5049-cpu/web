const {
  User,
  Domain,
  LearningResource,
  LearningProgress,
  EvaluationRubric,
  Evaluation,
} = require('../models');
const { recordAuditEvent } = require('../services/auditService');

const LEARNING_CATEGORIES = [
  'Programming',
  'Web & Full Stack',
  'Data & AI',
  'Mechanical CAD',
  'Coding Guidelines',
  'Project Guidelines',
  'Recorded Lectures',
  'Quizzes & Practice',
];

const RESOURCE_TYPES = ['Course', 'PDF Notes', 'Video Link', 'Documentation', 'Assignment', 'Quiz', 'Guideline'];
const hasAnyRole = (req, ...slugs) => slugs.some((s) => req.wsUser.roles.includes(s));

// ==================== LEARNING HUB ====================
exports.learningHub = async (req, res, next) => {
  try {
    const canManageResources = hasAnyRole(req, 'super_admin', 'hr', 'team_lead');
    const categoryFilter = LEARNING_CATEGORIES.includes(req.query.category) ? req.query.category : '';
    const where = categoryFilter ? { category: categoryFilter } : {};

    const [resources, myProgress, domains] = await Promise.all([
      LearningResource.findAll({
        where,
        include: [{ model: Domain, as: 'domain', attributes: ['id', 'name'] }],
        order: [['isMandatory', 'DESC'], ['createdAt', 'DESC']],
      }),
      LearningProgress.findAll({ where: { userId: req.wsUser.id } }),
      canManageResources ? Domain.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }) : [],
    ]);

    const progressMap = new Map(myProgress.map((p) => [p.resourceId, p.status]));
    const completedCount = myProgress.filter((p) => p.status === 'Completed').length;

    res.render('learning/hub', {
      title: 'Learning & Knowledge Hub',
      resources,
      progressMap,
      completedCount,
      domains,
      categories: LEARNING_CATEGORIES,
      resourceTypes: RESOURCE_TYPES,
      categoryFilter,
      canManageResources,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createResource = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const title = String(req.body.title || '').trim().slice(0, 180);
  if (!title) return res.redirect(`${basePath}/learning?error=Resource+title+is+required.`);

  try {
    const resource = await LearningResource.create({
      title,
      category: LEARNING_CATEGORIES.includes(req.body.category) ? req.body.category : 'Coding Guidelines',
      domainId: req.body.domainId ? Number(req.body.domainId) : null,
      resourceType: RESOURCE_TYPES.includes(req.body.resourceType) ? req.body.resourceType : 'Documentation',
      url: String(req.body.url || '').trim().slice(0, 500) || null,
      summary: String(req.body.summary || '').trim().slice(0, 2000) || null,
      isMandatory: req.body.isMandatory === 'on',
      createdBy: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'LEARNING_RESOURCE_CREATED',
      targetType: 'learning_resource',
      targetId: resource.id,
    });

    res.redirect(`${basePath}/learning?notice=Learning+resource+added.`);
  } catch (error) {
    next(error);
  }
};

exports.updateProgress = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const status = ['Not Started', 'In Progress', 'Completed'].includes(req.body.status) ? req.body.status : 'In Progress';
  const resourceId = Number(req.params.id);

  try {
    const [progress, created] = await LearningProgress.findOrCreate({
      where: { userId: req.wsUser.id, resourceId },
      defaults: {
        userId: req.wsUser.id,
        resourceId,
        status,
        completedAt: status === 'Completed' ? new Date() : null,
      },
    });
    if (!created) {
      await progress.update({ status, completedAt: status === 'Completed' ? new Date() : null });
    }
    res.redirect(`${basePath}/learning?notice=Learning+progress+updated.`);
  } catch (error) {
    next(error);
  }
};

// ==================== PERFORMANCE & EVALUATIONS ====================
exports.performancePage = async (req, res, next) => {
  try {
    const canEvaluate = hasAnyRole(req, 'super_admin', 'hr', 'project_manager', 'team_lead');
    const canConfigureRubric = hasAnyRole(req, 'super_admin', 'hr');

    const rubric = await EvaluationRubric.findOne({ where: { isActive: true }, order: [['id', 'ASC']] });
    const where = canEvaluate ? {} : { evaluateeUserId: req.wsUser.id };

    const [evaluations, users] = await Promise.all([
      Evaluation.findAll({
        where,
        include: [
          { model: User, as: 'evaluatee', attributes: ['id', 'fullName', 'username'] },
          { model: User, as: 'evaluator', attributes: ['id', 'fullName'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 100,
      }),
      canEvaluate
        ? User.findAll({ where: { status: 'active' }, attributes: ['id', 'fullName', 'username'], order: [['fullName', 'ASC']] })
        : [],
    ]);

    res.render('learning/performance', {
      title: 'Assessments & Performance',
      rubric,
      evaluations,
      users,
      canEvaluate,
      canConfigureRubric,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.updateRubric = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const weights = {
    taskCompletionWeight: Number(req.body.taskCompletionWeight) || 0,
    technicalSkillsWeight: Number(req.body.technicalSkillsWeight) || 0,
    codeQualityWeight: Number(req.body.codeQualityWeight) || 0,
    problemSolvingWeight: Number(req.body.problemSolvingWeight) || 0,
    communicationWeight: Number(req.body.communicationWeight) || 0,
    teamworkWeight: Number(req.body.teamworkWeight) || 0,
    attendanceWeight: Number(req.body.attendanceWeight) || 0,
  };

  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (total !== 100) {
    return res.redirect(`${basePath}/performance?error=Rubric+weights+must+sum+to+exactly+100%25.`);
  }

  try {
    const rubric = await EvaluationRubric.findOne({ where: { isActive: true }, order: [['id', 'ASC']] });
    if (rubric) {
      await rubric.update({ ...weights, updatedBy: req.wsUser.id });
    }
    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EVALUATION_RUBRIC_UPDATED',
      targetType: 'evaluation_rubric',
      targetId: rubric?.id,
      details: weights,
    });
    res.redirect(`${basePath}/performance?notice=Evaluation+rubric+weights+saved.`);
  } catch (error) {
    next(error);
  }
};

exports.createEvaluation = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const evaluateeUserId = Number(req.body.evaluateeUserId);
  const reviewPeriod = String(req.body.reviewPeriod || '').trim().slice(0, 60);
  const clamp = (v) => Math.max(0, Math.min(100, Number(v) || 0));

  if (!evaluateeUserId || !reviewPeriod) {
    return res.redirect(`${basePath}/performance?error=Evaluatee+and+review+period+are+required.`);
  }

  try {
    const rubric = await EvaluationRubric.findOne({ where: { isActive: true }, order: [['id', 'ASC']] });
    if (!rubric) return res.redirect(`${basePath}/performance?error=No+active+evaluation+rubric+found.`);

    const scores = {
      taskCompletionScore: clamp(req.body.taskCompletionScore),
      technicalSkillsScore: clamp(req.body.technicalSkillsScore),
      codeQualityScore: clamp(req.body.codeQualityScore),
      problemSolvingScore: clamp(req.body.problemSolvingScore),
      communicationScore: clamp(req.body.communicationScore),
      teamworkScore: clamp(req.body.teamworkScore),
      attendanceScore: clamp(req.body.attendanceScore),
    };

    const weightedTotal = Number((
      (scores.taskCompletionScore * rubric.taskCompletionWeight
        + scores.technicalSkillsScore * rubric.technicalSkillsWeight
        + scores.codeQualityScore * rubric.codeQualityWeight
        + scores.problemSolvingScore * rubric.problemSolvingWeight
        + scores.communicationScore * rubric.communicationWeight
        + scores.teamworkScore * rubric.teamworkWeight
        + scores.attendanceScore * rubric.attendanceWeight) / 100
    ).toFixed(2));

    const evaluation = await Evaluation.create({
      evaluateeUserId,
      evaluatorUserId: req.wsUser.id,
      rubricId: rubric.id,
      reviewPeriod,
      ...scores,
      weightedTotal,
      strengths: String(req.body.strengths || '').trim().slice(0, 2000) || null,
      improvementPlan: String(req.body.improvementPlan || '').trim().slice(0, 2000) || null,
      feedback: String(req.body.feedback || '').trim().slice(0, 2000) || null,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'EVALUATION_SUBMITTED',
      targetType: 'evaluation',
      targetId: evaluation.id,
      details: { evaluateeUserId, weightedTotal },
    });

    res.redirect(`${basePath}/performance?notice=Evaluation+submitted+(Score:+${weightedTotal}%25).`);
  } catch (error) {
    next(error);
  }
};
