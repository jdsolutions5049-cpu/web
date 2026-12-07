const { sequelize } = require('../config/database');
const { User, Role, UserRole } = require('../models');
const { hashPassword } = require('./passwordService');
const { recordAuditEvent } = require('./auditService');

const bootstrapSuperAdmin = async () => {
  const superAdminRole = await Role.findOne({ where: { slug: 'super_admin' } });
  if (!superAdminRole) {
    console.warn('JD WorkSpace bootstrap skipped: super_admin role not found (run migrations first).');
    return { created: false, reason: 'missing_role' };
  }

  const existingSuperAdmin = await User.findOne({
    include: [{
      model: Role,
      as: 'roles',
      where: { slug: 'super_admin' },
      required: true,
    }],
  });

  if (existingSuperAdmin) {
    return { created: false, reason: 'already_exists' };
  }

  const fullName = String(process.env.WORKSPACE_ADMIN_NAME || '').trim();
  const email = String(process.env.WORKSPACE_ADMIN_EMAIL || '').trim().toLowerCase();
  const username = String(process.env.WORKSPACE_ADMIN_USERNAME || '').trim().toLowerCase();
  const password = String(process.env.WORKSPACE_ADMIN_PASSWORD || '');

  if (!fullName || !email || !username || !password) {
    console.warn('JD WorkSpace Super Admin bootstrap skipped: WORKSPACE_ADMIN_* variables are incomplete.');
    return { created: false, reason: 'missing_env' };
  }

  if (password.length < 12) {
    console.warn('JD WorkSpace Super Admin bootstrap skipped: WORKSPACE_ADMIN_PASSWORD must be at least 12 characters.');
    return { created: false, reason: 'weak_password' };
  }

  const passwordHash = await hashPassword(password);

  const createdUser = await sequelize.transaction(async (transaction) => {
    const user = await User.create({
      fullName,
      email,
      username,
      passwordHash,
      status: 'active',
    }, { transaction });

    await UserRole.create({
      userId: user.id,
      roleId: superAdminRole.id,
      assignedBy: null,
    }, { transaction });

    return user;
  });

  await recordAuditEvent({
    actorUserId: createdUser.id,
    action: 'BOOTSTRAP_SUPER_ADMIN',
    targetType: 'user',
    targetId: createdUser.id,
    details: { username: createdUser.username, role: 'super_admin' },
  });

  console.log(`JD WorkSpace initial Super Admin created (${createdUser.username}).`);
  return { created: true, userId: createdUser.id };
};

module.exports = { bootstrapSuperAdmin };
