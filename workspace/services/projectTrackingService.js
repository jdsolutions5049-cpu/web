const { sequelize } = require('../config/database');
const { Project, Task, ProjectMilestone, ProjectDeliverable } = require('../models');
const { recordAuditEvent } = require('./auditService');

const COMPLETED_TASK_STATUSES = ['Approved', 'Completed'];

/**
 * Filter canonical Project tasks to eligible execution tasks:
 * - Excludes Cancelled tasks
 * - Excludes unassigned Backlog drafts
 */
const getEligibleProjectTasks = (tasks = []) => (tasks || []).filter((t) => {
  if (!t || t.status === 'Cancelled') return false;
  if (t.status === 'Backlog' && !t.assigneeUserId) return false;
  return true;
});

/**
 * Compute transparent task-based project execution breakdown and percentage.
 */
const computeTaskTrackingSummary = (tasks = [], today = new Date().toISOString().slice(0, 10)) => {
  const eligible = getEligibleProjectTasks(tasks);
  const totalTasks = eligible.length;
  const completedTasks = eligible.filter((t) => COMPLETED_TASK_STATUSES.includes(t.status)).length;
  const inProgressTasks = eligible.filter((t) => t.status === 'In Progress').length;
  const underReviewTasks = eligible.filter((t) => t.status === 'Under Review').length;
  const revisionTasks = eligible.filter((t) => t.status === 'Revision Required').length;
  const blockedTasks = eligible.filter((t) => t.status === 'Blocked').length;
  const overdueTasks = eligible.filter(
    (t) => t.dueDate && t.dueDate < today && !COMPLETED_TASK_STATUSES.includes(t.status)
  ).length;
  const backlogDraftTasks = (tasks || []).filter((t) => t && t.status === 'Backlog' && !t.assigneeUserId).length;

  const percent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
  return {
    hasWork: totalTasks > 0,
    percent,
    label: totalTasks > 0 ? `${percent}%` : 'Not Started',
    completedTasks,
    totalTasks,
    inProgressTasks,
    underReviewTasks,
    revisionTasks,
    blockedTasks,
    overdueTasks,
    backlogDraftTasks,
  };
};

/**
 * Derive lifecycle status from canonical tasks, milestones, and deliverables
 * while preserving explicit On Hold and Closed/Cancelled states.
 */
const deriveLifecycleStatus = (currentStatus, summary, milestones = [], deliverables = [], { forceResume = false } = {}) => {
  if (currentStatus === 'Closed') return 'Closed';
  if (currentStatus === 'On Hold' && !forceResume) return 'On Hold';

  if (summary.totalTasks === 0) {
    return 'Planning';
  }

  const allMilestonesDone = (milestones || []).every((m) => m.status === 'Completed');
  const hasPendingDeliverables = (deliverables || []).some(
    (d) => ['Submitted', 'Under Review', 'Revision Required'].includes(d.status)
  );

  if (summary.completedTasks === summary.totalTasks && allMilestonesDone && !hasPendingDeliverables) {
    return 'Completed';
  }

  return 'In Progress';
};

/**
 * Atomically recalculate and persist project.progressPercent and project.status
 * from canonical database records, recording AuditLog only on genuine status change.
 */
const recalculateProjectTracking = async (projectId, {
  req = null,
  actorUserId = null,
  reason = 'Task execution update',
  transaction = null,
  forceResume = false,
} = {}) => {
  if (!projectId) return null;

  const runWork = async (tx) => {
    const project = await Project.findByPk(projectId, { lock: tx.LOCK.UPDATE, transaction: tx });
    if (!project) return null;

    const [tasks, milestones, deliverables] = await Promise.all([
      Task.findAll({ where: { projectId: project.id }, transaction }),
      ProjectMilestone.findAll({ where: { projectId: project.id }, transaction }),
      ProjectDeliverable.findAll({ where: { projectId: project.id }, transaction }),
    ]);

    const summary = computeTaskTrackingSummary(tasks);
    const prevStatus = project.status;
    const prevProgress = Number(project.progressPercent || 0);
    const nextStatus = deriveLifecycleStatus(prevStatus, summary, milestones, deliverables, { forceResume });
    const nextProgress = summary.percent;

    if (nextStatus !== prevStatus || nextProgress !== prevProgress) {
      await project.update({ status: nextStatus, progressPercent: nextProgress }, { transaction: tx });
    }

    if (nextStatus !== prevStatus) {
      await recordAuditEvent({
        req,
        actorUserId: actorUserId ?? req?.wsUser?.id ?? null,
        action: 'PROJECT_AUTO_STATUS_UPDATED',
        module: 'projects',
        targetType: 'project',
        targetId: project.id,
        previousValue: { status: prevStatus, progressPercent: prevProgress },
        newValue: { status: nextStatus, progressPercent: nextProgress },
        reason: String(reason || 'Automatic project tracking recalculation').slice(0, 255),
        transaction: tx,
      });
    }

    return { project, summary, prevStatus, nextStatus, prevProgress, nextProgress };
  };

  if (transaction) {
    return runWork(transaction);
  }
  return sequelize.transaction(runWork);
};

module.exports = {
  getEligibleProjectTasks,
  computeTaskTrackingSummary,
  deriveLifecycleStatus,
  recalculateProjectTracking,
};
