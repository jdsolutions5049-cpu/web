const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { User, Shift, UserShiftAssignment } = require('../models');
const { recordAuditEvent } = require('../services/auditService');

const ALL_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const dayBefore = (isoDate) => {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

exports.shiftsPage = async (req, res, next) => {
  try {
    const userQ = String(req.query.userQ || '').trim();
    const userWhere = { status: { [Op.in]: ['active', 'pending'] } };
    if (userQ) {
      userWhere[Op.or] = [
        { fullName: { [Op.like]: `%${userQ}%` } },
        { username: { [Op.like]: `%${userQ}%` } },
        { email: { [Op.like]: `%${userQ}%` } },
      ];
    }

    const [shifts, activeShifts, users, assignments] = await Promise.all([
      Shift.findAll({ order: [['name', 'ASC']] }),
      Shift.findAll({ where: { isActive: true }, order: [['name', 'ASC']] }),
      User.findAll({ where: userWhere, attributes: ['id', 'fullName', 'username', 'status'], order: [['fullName', 'ASC']], limit: 100 }),
      UserShiftAssignment.findAll({
        include: [
          { model: User, as: 'user', attributes: ['id', 'fullName', 'username'] },
          { model: Shift, as: 'shift', attributes: ['id', 'name', 'startTime', 'endTime'] },
          { model: Shift, as: 'previousShift', attributes: ['id', 'name'] },
          { model: User, as: 'changer', attributes: ['id', 'fullName'] },
        ],
        order: [['effectiveDate', 'DESC'], ['id', 'DESC']],
        limit: 100,
      }),
    ]);

    res.render('hr/shifts', {
      title: 'Shift Management & Assignments',
      shifts,
      activeShifts,
      users,
      assignments,
      weekdays: ALL_WEEKDAYS,
      userQ,
      notice: req.query.notice ? String(req.query.notice) : null,
      error: req.query.error ? String(req.query.error) : null,
    });
  } catch (error) {
    next(error);
  }
};

exports.createShift = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const name = String(req.body.name || '').trim().slice(0, 100);
  const startTime = String(req.body.startTime || '').trim();
  const endTime = String(req.body.endTime || '').trim();
  const graceMinutes = Math.max(0, Math.min(180, Number(req.body.graceMinutes) || 0));
  const rawDays = req.body.workingDays;
  const workingDays = (Array.isArray(rawDays) ? rawDays : (rawDays ? [rawDays] : []))
    .filter((d) => ALL_WEEKDAYS.includes(d));

  if (!name || !/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || !workingDays.length) {
    return res.redirect(`${basePath}/hr/shifts?error=Shift+name,+valid+HH:MM+start/end+times,+and+at+least+one+working+day+are+required.`);
  }

  try {
    const shift = await Shift.create({
      name,
      startTime,
      endTime,
      graceMinutes,
      workingDays,
      breakPolicyNote: String(req.body.breakPolicyNote || '').trim().slice(0, 255) || null,
      isActive: true,
      createdBy: req.wsUser.id,
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'SHIFT_CREATED',
      targetType: 'shift',
      targetId: shift.id,
      details: { name, startTime, endTime },
    });

    res.redirect(`${basePath}/hr/shifts?notice=${encodeURIComponent(`Shift "${shift.name}" created.`)}`);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      return res.redirect(`${basePath}/hr/shifts?error=A+shift+with+this+name+already+exists.`);
    }
    next(error);
  }
};

exports.toggleShift = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  try {
    const shift = await Shift.findByPk(req.params.id);
    if (!shift) return res.redirect(`${basePath}/hr/shifts?error=Shift+not+found.`);
    await shift.update({ isActive: !shift.isActive });
    res.redirect(`${basePath}/hr/shifts?notice=Shift+status+updated.`);
  } catch (error) {
    next(error);
  }
};

exports.assignUserShift = async (req, res, next) => {
  const basePath = req.baseUrl || '';
  const userId = Number(req.body.userId);
  const shiftId = Number(req.body.shiftId);
  const effectiveDate = String(req.body.effectiveDate || '').trim();
  const reason = String(req.body.reason || '').trim().slice(0, 255);

  if (!userId || !shiftId || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !reason) {
    return res.redirect(`${basePath}/hr/shifts?error=User,+shift,+effective+date,+and+reason+are+required.`);
  }

  try {
    await sequelize.transaction(async (transaction) => {
      const [user, shift] = await Promise.all([
        User.findByPk(userId, { transaction }),
        Shift.findOne({ where: { id: shiftId, isActive: true }, transaction }),
      ]);
      if (!user || !shift) {
        const err = new Error('Selected user or active shift was not found.');
        err.status = 404;
        throw err;
      }

      const existingAssignments = await UserShiftAssignment.findAll({
        where: { userId },
        order: [['effectiveDate', 'DESC'], ['id', 'DESC']],
        lock: transaction.LOCK.UPDATE,
        transaction,
      });

      const overlapping = existingAssignments.find((a) => a.effectiveDate >= effectiveDate);
      if (overlapping) {
        const err = new Error(`An assignment already exists on or after ${effectiveDate} (${overlapping.effectiveDate}). Choose a later effective date.`);
        err.status = 409;
        throw err;
      }

      const currentActive = existingAssignments.find((a) => a.endDate === null);
      if (currentActive) {
        await currentActive.update({ endDate: dayBefore(effectiveDate) }, { transaction });
      }

      await UserShiftAssignment.create({
        userId,
        shiftId,
        previousShiftId: currentActive ? currentActive.shiftId : null,
        effectiveDate,
        endDate: null,
        changedBy: req.wsUser.id,
        reason,
        createdAt: new Date(),
      }, { transaction });
    });

    await recordAuditEvent({
      req,
      actorUserId: req.wsUser.id,
      action: 'USER_SHIFT_ASSIGNED',
      targetType: 'user',
      targetId: userId,
      details: { shiftId, effectiveDate, reason },
    });

    res.redirect(`${basePath}/hr/shifts?notice=Individual+shift+assigned+and+history+recorded.`);
  } catch (error) {
    if (error.status === 404 || error.status === 409) {
      return res.redirect(`${basePath}/hr/shifts?error=${encodeURIComponent(error.message)}`);
    }
    next(error);
  }
};

exports.myShiftPage = async (req, res, next) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const assignments = await UserShiftAssignment.findAll({
      where: { userId: req.wsUser.id },
      include: [
        { model: Shift, as: 'shift' },
        { model: Shift, as: 'previousShift', attributes: ['id', 'name'] },
        { model: User, as: 'changer', attributes: ['id', 'fullName'] },
      ],
      order: [['effectiveDate', 'DESC'], ['id', 'DESC']],
    });

    const currentShift = assignments.find((a) => a.effectiveDate <= today && (!a.endDate || a.endDate >= today)) || null;

    res.render('hr/my-shift', {
      title: 'My Assigned Shift',
      currentShift,
      assignments,
    });
  } catch (error) {
    next(error);
  }
};
