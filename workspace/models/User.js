const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const User = sequelize.define('User', {
  id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
  username: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  email: { type: DataTypes.STRING(254), allowNull: false, unique: true },
  fullName: { type: DataTypes.STRING(120), allowNull: false, field: 'full_name' },
  passwordHash: { type: DataTypes.STRING(255), allowNull: false, field: 'password_hash' },
  status: { type: DataTypes.ENUM('active', 'inactive', 'pending', 'blocked'), allowNull: false, defaultValue: 'active' },
  previousStatus: { type: DataTypes.ENUM('active', 'inactive', 'pending'), allowNull: true, field: 'previous_status' },
  blockedReason: { type: DataTypes.STRING(255), allowNull: true, field: 'blocked_reason' },
  blockedAt: { type: DataTypes.DATE, allowNull: true, field: 'blocked_at' },
  blockedBy: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true, field: 'blocked_by' },
  phone: { type: DataTypes.STRING(32), allowNull: true },
  mustChangePassword: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: 'must_change_password' },
  tempPasswordExpiresAt: { type: DataTypes.DATE, allowNull: true, field: 'temp_password_expires_at' },
  invitationSentAt: { type: DataTypes.DATE, allowNull: true, field: 'invitation_sent_at' },
  lastLoginAt: { type: DataTypes.DATE, allowNull: true, field: 'last_login_at' },
}, {
  tableName: 'users',
  underscored: true,
  timestamps: true,
  defaultScope: {
    attributes: { exclude: ['passwordHash'] },
  },
  scopes: {
    withPasswordHash: {
      attributes: { include: ['passwordHash'] },
    },
  },
});

module.exports = User;
