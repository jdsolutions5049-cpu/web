const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { Designation, Employee, Intern } = require('../models');

const resolveCanonicalDesignation = async ({ designationId = null, positionTitle = null, fallbackTitle = null, transaction = null } = {}) => {
  if (designationId) {
    const des = await Designation.findByPk(Number(designationId), { transaction });
    if (des) {
      return { designationId: des.id, positionTitle: des.name };
    }
  }
  const clean = String(positionTitle || '').trim().slice(0, 120);
  if (clean) {
    const matched = await Designation.findOne({
      where: sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), clean.toLowerCase()),
      transaction,
    });
    if (matched) {
      return { designationId: matched.id, positionTitle: matched.name };
    }
    return { designationId: null, positionTitle: clean };
  }
  const fallback = String(fallbackTitle || '').trim().slice(0, 120) || null;
  return { designationId: null, positionTitle: fallback };
};

const syncDepartmentRename = async ({ departmentId, departmentName, transaction }) => {
  if (!departmentId || !departmentName) return;
  await Employee.update(
    { departmentName },
    { where: { departmentId: Number(departmentId) }, transaction }
  );
};

const syncDesignationRename = async ({ designationId, designationName, transaction }) => {
  if (!designationId || !designationName) return;
  await Promise.all([
    Employee.update(
      { positionTitle: designationName, designation: designationName },
      { where: { designationId: Number(designationId) }, transaction }
    ),
    Intern.update(
      { positionTitle: designationName },
      { where: { designationId: Number(designationId) }, transaction }
    ),
  ]);
};

const createCanonicalDesignation = async ({ name, departmentId = null, description = null, actorUserId = null, transaction = null }) => {
  const cleanName = String(name || '').trim().slice(0, 120);
  if (!cleanName) {
    const err = new Error('Position / Designation name is required.');
    err.status = 400;
    throw err;
  }
  const existing = await Designation.findOne({
    where: sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), cleanName.toLowerCase()),
    transaction,
  });
  if (existing) {
    const err = new Error(`Position "${cleanName}" already exists.`);
    err.status = 409;
    throw err;
  }
  return Designation.create({
    name: cleanName,
    departmentId: departmentId ? Number(departmentId) : null,
    description: String(description || '').trim().slice(0, 255) || null,
    isActive: true,
    createdBy: actorUserId,
  }, { transaction });
};

const updateCanonicalDesignation = async ({ designationId, name, departmentId, description, isActive, transaction }) => {
  const des = await Designation.findByPk(Number(designationId), { transaction });
  if (!des) return null;
  const cleanName = String(name || des.name).trim().slice(0, 120);
  if (cleanName.toLowerCase() !== des.name.toLowerCase()) {
    const conflict = await Designation.findOne({
      where: {
        id: { [Op.ne]: des.id },
        [Op.and]: [sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), cleanName.toLowerCase())],
      },
      transaction,
    });
    if (conflict) {
      const err = new Error(`Position "${cleanName}" already exists.`);
      err.status = 409;
      throw err;
    }
  }
  const prev = { name: des.name, departmentId: des.departmentId, description: des.description, isActive: des.isActive };
  await des.update({
    name: cleanName,
    departmentId: departmentId !== undefined ? (departmentId ? Number(departmentId) : null) : des.departmentId,
    description: description !== undefined ? (String(description || '').trim().slice(0, 255) || null) : des.description,
    isActive: isActive !== undefined ? Boolean(isActive) : des.isActive,
  }, { transaction });

  if (cleanName !== prev.name) {
    await syncDesignationRename({ designationId: des.id, designationName: cleanName, transaction });
  }
  return { designation: des, prev };
};

module.exports = {
  resolveCanonicalDesignation,
  syncDepartmentRename,
  syncDesignationRename,
  createCanonicalDesignation,
  updateCanonicalDesignation,
};
