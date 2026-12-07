const User = require('./User');
const Role = require('./Role');
const UserRole = require('./UserRole');
const LoginHistory = require('./LoginHistory');
const AuditLog = require('./AuditLog');
const Domain = require('./Domain');
const Batch = require('./Batch');
const Candidate = require('./Candidate');
const Intern = require('./Intern');
const Employee = require('./Employee');
const EmailDeliveryLog = require('./EmailDeliveryLog');
const Department = require('./Department');

User.belongsToMany(Role, {
  through: UserRole,
  foreignKey: 'userId',
  otherKey: 'roleId',
  as: 'roles',
});

Role.belongsToMany(User, {
  through: UserRole,
  foreignKey: 'roleId',
  otherKey: 'userId',
  as: 'users',
});

User.hasMany(LoginHistory, { foreignKey: 'userId', as: 'loginHistory' });
LoginHistory.belongsTo(User, { foreignKey: 'userId', as: 'user' });

User.hasMany(AuditLog, { foreignKey: 'actorUserId', as: 'auditLogs' });
AuditLog.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });

Domain.hasMany(Batch, { foreignKey: 'domainId', as: 'batches' });
Batch.belongsTo(Domain, { foreignKey: 'domainId', as: 'domain' });
Batch.belongsTo(User, { foreignKey: 'hrUserId', as: 'hrOwner' });

Candidate.belongsTo(Domain, { foreignKey: 'domainId', as: 'domain' });
Candidate.belongsTo(User, { foreignKey: 'convertedUserId', as: 'convertedUser' });

User.hasOne(Intern, { foreignKey: 'userId', as: 'internProfile' });
Intern.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Intern.belongsTo(Candidate, { foreignKey: 'candidateId', as: 'candidate' });
Intern.belongsTo(Batch, { foreignKey: 'batchId', as: 'batch' });
Intern.belongsTo(Domain, { foreignKey: 'domainId', as: 'domain' });
Intern.belongsTo(User, { foreignKey: 'mentorUserId', as: 'mentor' });

User.hasOne(Employee, { foreignKey: 'userId', as: 'employeeProfile' });
Employee.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Employee.belongsTo(Candidate, { foreignKey: 'candidateId', as: 'candidate' });
Employee.belongsTo(User, { foreignKey: 'reportingManagerId', as: 'reportingManager' });

Department.belongsTo(User, { foreignKey: 'headUserId', as: 'head' });
Department.belongsTo(Department, { foreignKey: 'parentDepartmentId', as: 'parentDepartment' });
Department.hasMany(Department, { foreignKey: 'parentDepartmentId', as: 'subDepartments' });
Department.hasMany(Employee, { foreignKey: 'departmentId', as: 'employees' });
Employee.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Department.hasMany(Intern, { foreignKey: 'departmentId', as: 'interns' });
Intern.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });

module.exports = {
  User,
  Role,
  UserRole,
  LoginHistory,
  AuditLog,
  Domain,
  Batch,
  Candidate,
  Intern,
  Employee,
  EmailDeliveryLog,
  Department,
};
