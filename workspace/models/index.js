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
const Client = require('./Client');
const Team = require('./Team');
const TeamMember = require('./TeamMember');
const Project = require('./Project');
const ProjectMember = require('./ProjectMember');
const ProjectMilestone = require('./ProjectMilestone');
const ProjectComment = require('./ProjectComment');
const Sprint = require('./Sprint');
const Task = require('./Task');
const TaskChecklist = require('./TaskChecklist');
const TaskComment = require('./TaskComment');
const SystemSetting = require('./SystemSetting');
const Holiday = require('./Holiday');
const AttendanceLog = require('./AttendanceLog');
const LeaveRequest = require('./LeaveRequest');
const DailyReport = require('./DailyReport');
const LearningResource = require('./LearningResource');
const LearningProgress = require('./LearningProgress');
const EvaluationRubric = require('./EvaluationRubric');
const Evaluation = require('./Evaluation');
const Document = require('./Document');
const Announcement = require('./Announcement');
const Notification = require('./Notification');
const Recognition = require('./Recognition');
const Certificate = require('./Certificate');
const PpoRecord = require('./PpoRecord');
const Shift = require('./Shift');
const UserShiftAssignment = require('./UserShiftAssignment');
const LeaveAttendanceConflict = require('./LeaveAttendanceConflict');
const TaskReassignment = require('./TaskReassignment');
const Meeting = require('./Meeting');
const MeetingParticipant = require('./MeetingParticipant');
const MeetingMinute = require('./MeetingMinute');
const MeetingDecision = require('./MeetingDecision');
const MeetingActionItem = require('./MeetingActionItem');
const AttendanceBreak = require('./AttendanceBreak');
const TaskTimeLog = require('./TaskTimeLog');
const ProjectDeliverable = require('./ProjectDeliverable');
const UserSkill = require('./UserSkill');
const EmployeeOnboardingItem = require('./EmployeeOnboardingItem');
const EmployeeExit = require('./EmployeeExit');
const KnowledgeArticle = require('./KnowledgeArticle');
const CompanyAsset = require('./CompanyAsset');
const ProjectRisk = require('./ProjectRisk');
const Designation = require('./Designation');
const ProjectOfficialDocument = require('./ProjectOfficialDocument');
const ApprovalRequest = require('./ApprovalRequest');
const ApprovalHistory = require('./ApprovalHistory');
const WorkSession = require('./WorkSession');
const MonitoringAgent = require('./MonitoringAgent');
const MonitoringScreenshot = require('./MonitoringScreenshot');
const SmtpConfig = require('./SmtpConfig');
const EmailTemplate = require('./EmailTemplate');
const EmailQueue = require('./EmailQueue');
const PasswordResetToken = require('./PasswordResetToken');
const ProjectDocumentGrant = require('./ProjectDocumentGrant');
const ProjectDocumentAccessLog = require('./ProjectDocumentAccessLog');
const ProjectConversation = require('./ProjectConversation');
const CandidateInterview = require('./CandidateInterview');
const InternLifecycleEvent = require('./InternLifecycleEvent');
const InternMentor = require('./InternMentor');
const TaskReferenceMaterial = require('./TaskReferenceMaterial');
const DailyScrumUpdate = require('./DailyScrumUpdate');
const TaskTicket = require('./TaskTicket');
const TaskTicketComment = require('./TaskTicketComment');
const ProjectConversationParticipant = require('./ProjectConversationParticipant');
const ProjectMessage = require('./ProjectMessage');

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

// Phase 4: Teams, Clients, Projects
Team.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Team.belongsTo(User, { foreignKey: 'projectManagerId', as: 'projectManager' });
Team.belongsTo(User, { foreignKey: 'teamLeadId', as: 'teamLead' });
Team.belongsTo(User, { foreignKey: 'mentorId', as: 'mentor' });
Team.belongsToMany(User, { through: TeamMember, foreignKey: 'teamId', otherKey: 'userId', as: 'members' });
User.belongsToMany(Team, { through: TeamMember, foreignKey: 'userId', otherKey: 'teamId', as: 'teams' });
Team.hasMany(TeamMember, { foreignKey: 'teamId', as: 'teamMemberships' });
TeamMember.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
TeamMember.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Client.hasMany(Project, { foreignKey: 'clientId', as: 'projects' });
Project.belongsTo(Client, { foreignKey: 'clientId', as: 'client' });
Project.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
Project.belongsTo(User, { foreignKey: 'projectManagerId', as: 'projectManager' });
Project.belongsTo(User, { foreignKey: 'teamLeadId', as: 'teamLead' });
Project.belongsToMany(User, { through: ProjectMember, foreignKey: 'projectId', otherKey: 'userId', as: 'members' });
User.belongsToMany(Project, { through: ProjectMember, foreignKey: 'userId', otherKey: 'projectId', as: 'projects' });
Project.hasMany(ProjectMember, { foreignKey: 'projectId', as: 'projectMemberships' });
ProjectMember.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectMember.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Project.hasMany(ProjectMilestone, { foreignKey: 'projectId', as: 'milestones' });
ProjectMilestone.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasMany(ProjectComment, { foreignKey: 'projectId', as: 'comments' });
ProjectComment.belongsTo(User, { foreignKey: 'authorUserId', as: 'author' });

// Phase 5: Sprints & Tasks
Project.hasMany(Sprint, { foreignKey: 'projectId', as: 'sprints' });
Sprint.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Sprint.hasMany(Task, { foreignKey: 'sprintId', as: 'tasks' });
Task.belongsTo(Sprint, { foreignKey: 'sprintId', as: 'sprint' });

Project.hasMany(Task, { foreignKey: 'projectId', as: 'tasks' });
Task.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Task.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
Task.belongsTo(User, { foreignKey: 'assigneeUserId', as: 'assignee' });
Task.belongsTo(User, { foreignKey: 'reviewerUserId', as: 'reviewer' });
Task.belongsTo(User, { foreignKey: 'approvedBy', as: 'approver' });
Task.hasMany(TaskChecklist, { foreignKey: 'taskId', as: 'checklists' });
TaskChecklist.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
Task.hasMany(TaskComment, { foreignKey: 'taskId', as: 'comments' });
TaskComment.belongsTo(User, { foreignKey: 'authorUserId', as: 'author' });

// Phase 6: Attendance, Leave, Holidays, Daily Reports
User.hasMany(AttendanceLog, { foreignKey: 'userId', as: 'attendanceLogs' });
AttendanceLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });
AttendanceLog.belongsTo(User, { foreignKey: 'correctedBy', as: 'corrector' });

User.hasMany(LeaveRequest, { foreignKey: 'userId', as: 'leaveRequests' });
LeaveRequest.belongsTo(User, { foreignKey: 'userId', as: 'user' });
LeaveRequest.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });

User.hasMany(DailyReport, { foreignKey: 'userId', as: 'dailyReports' });
DailyReport.belongsTo(User, { foreignKey: 'userId', as: 'user' });
DailyReport.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
DailyReport.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });

// Phase 7: Learning & Evaluations
LearningResource.belongsTo(Domain, { foreignKey: 'domainId', as: 'domain' });
LearningResource.hasMany(LearningProgress, { foreignKey: 'resourceId', as: 'progressRecords' });
LearningProgress.belongsTo(LearningResource, { foreignKey: 'resourceId', as: 'resource' });
LearningProgress.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Evaluation.belongsTo(User, { foreignKey: 'evaluateeUserId', as: 'evaluatee' });
Evaluation.belongsTo(User, { foreignKey: 'evaluatorUserId', as: 'evaluator' });
Evaluation.belongsTo(EvaluationRubric, { foreignKey: 'rubricId', as: 'rubric' });

// Phase 8: Documents, Announcements, Notifications
Document.belongsTo(User, { foreignKey: 'ownerUserId', as: 'owner' });
Document.belongsTo(User, { foreignKey: 'uploadedBy', as: 'uploader' });
Document.belongsTo(User, { foreignKey: 'verifiedBy', as: 'verifier' });
Announcement.belongsTo(User, { foreignKey: 'createdBy', as: 'author' });
Notification.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Phase 9: Recognition, Certificates, PPO
Recognition.belongsTo(User, { foreignKey: 'recipientUserId', as: 'recipient' });
Recognition.belongsTo(User, { foreignKey: 'awardedBy', as: 'awarder' });

Certificate.belongsTo(Intern, { foreignKey: 'internId', as: 'intern' });
Certificate.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Certificate.belongsTo(User, { foreignKey: 'issuedBy', as: 'issuer' });

PpoRecord.belongsTo(Intern, { foreignKey: 'internId', as: 'intern' });
PpoRecord.belongsTo(User, { foreignKey: 'userId', as: 'user' });
PpoRecord.belongsTo(User, { foreignKey: 'recommendedBy', as: 'recommender' });
PpoRecord.belongsTo(User, { foreignKey: 'decidedBy', as: 'decider' });

// Milestone 1: Shifts, Leave Conflicts, Task Reassignments
UserShiftAssignment.belongsTo(User, { foreignKey: 'userId', as: 'user' });
UserShiftAssignment.belongsTo(Shift, { foreignKey: 'shiftId', as: 'shift' });
UserShiftAssignment.belongsTo(Shift, { foreignKey: 'previousShiftId', as: 'previousShift' });
UserShiftAssignment.belongsTo(User, { foreignKey: 'changedBy', as: 'changer' });

LeaveAttendanceConflict.belongsTo(LeaveRequest, { foreignKey: 'leaveRequestId', as: 'leaveRequest' });
LeaveAttendanceConflict.belongsTo(User, { foreignKey: 'userId', as: 'user' });
LeaveAttendanceConflict.belongsTo(AttendanceLog, { foreignKey: 'existingAttendanceId', as: 'existingAttendance' });

TaskReassignment.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
TaskReassignment.belongsTo(User, { foreignKey: 'fromUserId', as: 'fromUser' });
TaskReassignment.belongsTo(User, { foreignKey: 'toUserId', as: 'toUser' });
TaskReassignment.belongsTo(User, { foreignKey: 'reassignedBy', as: 'actor' });
TaskReassignment.belongsTo(LeaveRequest, { foreignKey: 'leaveRequestId', as: 'leaveRequest' });

// Milestone 2: Meetings, Minutes, Decisions, Action Items & Notification Sender
Notification.belongsTo(User, { foreignKey: 'senderUserId', as: 'sender' });
Notification.belongsTo(User, { foreignKey: 'deletedBy', as: 'deletedByUser' });

Meeting.belongsTo(User, { foreignKey: 'organizerUserId', as: 'organizer' });
Meeting.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Meeting.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Meeting.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });

Meeting.hasMany(MeetingParticipant, { foreignKey: 'meetingId', as: 'participants' });
MeetingParticipant.belongsTo(Meeting, { foreignKey: 'meetingId', as: 'meeting' });
MeetingParticipant.belongsTo(User, { foreignKey: 'userId', as: 'user' });

Meeting.hasMany(MeetingMinute, { foreignKey: 'meetingId', as: 'minutes' });
MeetingMinute.belongsTo(Meeting, { foreignKey: 'meetingId', as: 'meeting' });
MeetingMinute.belongsTo(User, { foreignKey: 'createdBy', as: 'author' });
MeetingMinute.belongsTo(User, { foreignKey: 'finalizedBy', as: 'finalizer' });

Meeting.hasMany(MeetingDecision, { foreignKey: 'meetingId', as: 'decisions' });
MeetingDecision.belongsTo(Meeting, { foreignKey: 'meetingId', as: 'meeting' });
MeetingDecision.belongsTo(User, { foreignKey: 'ownerUserId', as: 'owner' });
MeetingDecision.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
MeetingDecision.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
MeetingDecision.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
MeetingDecision.belongsTo(ApprovalRequest, { foreignKey: 'approvalRequestId', as: 'approvalRequest' });
MeetingDecision.belongsTo(MeetingDecision, { foreignKey: 'supersededByDecisionId', as: 'supersededBy' });

Meeting.hasMany(MeetingActionItem, { foreignKey: 'meetingId', as: 'actionItems' });
MeetingActionItem.belongsTo(Meeting, { foreignKey: 'meetingId', as: 'meeting' });
MeetingActionItem.belongsTo(User, { foreignKey: 'assigneeUserId', as: 'assignee' });
MeetingActionItem.belongsTo(Task, { foreignKey: 'linkedTaskId', as: 'linkedTask' });
MeetingActionItem.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });

// Milestone 3: Breaks, Time Logs & Project Deliverables
AttendanceLog.hasMany(AttendanceBreak, { foreignKey: 'attendanceId', as: 'breaks' });
AttendanceBreak.belongsTo(AttendanceLog, { foreignKey: 'attendanceId', as: 'attendance' });
AttendanceBreak.belongsTo(User, { foreignKey: 'userId', as: 'user' });

TaskTimeLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });
TaskTimeLog.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
TaskTimeLog.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
TaskTimeLog.belongsTo(User, { foreignKey: 'approvedBy', as: 'approver' });

ProjectDeliverable.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectDeliverable.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
ProjectDeliverable.belongsTo(User, { foreignKey: 'submittedBy', as: 'submitter' });
ProjectDeliverable.belongsTo(User, { foreignKey: 'reviewedBy', as: 'reviewer' });

// Milestone 4: Skills, Onboarding, Exits, Knowledge Base, Assets & Project Risks
UserSkill.belongsTo(User, { foreignKey: 'userId', as: 'user' });
UserSkill.belongsTo(User, { foreignKey: 'verifiedBy', as: 'verifier' });

EmployeeOnboardingItem.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' });
EmployeeOnboardingItem.belongsTo(User, { foreignKey: 'userId', as: 'user' });

EmployeeExit.belongsTo(Employee, { foreignKey: 'employeeId', as: 'employee' });
EmployeeExit.belongsTo(User, { foreignKey: 'userId', as: 'user' });

KnowledgeArticle.belongsTo(User, { foreignKey: 'createdBy', as: 'author' });
CompanyAsset.belongsTo(User, { foreignKey: 'assignedUserId', as: 'assignee' });

ProjectRisk.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectRisk.belongsTo(User, { foreignKey: 'ownerUserId', as: 'owner' });

// Phase 1 Super Admin Control Room & SMTP
Designation.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
ProjectOfficialDocument.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectOfficialDocument.belongsTo(User, { foreignKey: 'uploadedBy', as: 'uploader' });

ApprovalRequest.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ApprovalRequest.belongsTo(User, { foreignKey: 'requestedBy', as: 'requester' });
ApprovalRequest.belongsTo(User, { foreignKey: 'decidedBy', as: 'decider' });
ApprovalHistory.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });

WorkSession.belongsTo(User, { foreignKey: 'userId', as: 'user' });
WorkSession.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
WorkSession.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
MonitoringAgent.belongsTo(User, { foreignKey: 'userId', as: 'user' });
MonitoringScreenshot.belongsTo(User, { foreignKey: 'userId', as: 'user' });
EmailQueue.belongsTo(User, { foreignKey: 'recipientUserId', as: 'recipient' });
PasswordResetToken.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// PM & Team Lead Ecosystem
Team.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasMany(Team, { foreignKey: 'projectId', as: 'projectTeams' });
Task.belongsTo(User, { foreignKey: 'teamLeadUserId', as: 'teamLead' });
ProjectOfficialDocument.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
ProjectOfficialDocument.hasMany(ProjectDocumentGrant, { foreignKey: 'documentId', as: 'grants' });
ProjectDocumentGrant.belongsTo(ProjectOfficialDocument, { foreignKey: 'documentId', as: 'document' });
ProjectDocumentGrant.belongsTo(User, { foreignKey: 'userId', as: 'user' });
ProjectDocumentGrant.belongsTo(User, { foreignKey: 'grantedBy', as: 'grantor' });
ProjectDocumentAccessLog.belongsTo(ProjectOfficialDocument, { foreignKey: 'documentId', as: 'document' });
ProjectDocumentAccessLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });

ProjectConversation.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectConversation.belongsTo(Team, { foreignKey: 'teamId', as: 'team' });
ProjectConversation.belongsTo(User, { foreignKey: 'createdBy', as: 'creator' });
ProjectConversation.hasMany(ProjectConversationParticipant, { foreignKey: 'conversationId', as: 'participants' });
ProjectConversation.hasMany(ProjectMessage, { foreignKey: 'conversationId', as: 'messages' });
ProjectConversationParticipant.belongsTo(ProjectConversation, { foreignKey: 'conversationId', as: 'conversation' });
ProjectConversationParticipant.belongsTo(User, { foreignKey: 'userId', as: 'user' });
ProjectMessage.belongsTo(ProjectConversation, { foreignKey: 'conversationId', as: 'conversation' });
ProjectMessage.belongsTo(User, { foreignKey: 'senderUserId', as: 'sender' });
ProjectMessage.belongsTo(ProjectOfficialDocument, { foreignKey: 'attachmentDocId', as: 'attachmentDoc' });

Project.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Employee.belongsTo(Designation, { foreignKey: 'designationId', as: 'designationRef' });
Intern.belongsTo(Designation, { foreignKey: 'designationId', as: 'designationRef' });
Candidate.belongsTo(Department, { foreignKey: 'departmentId', as: 'department' });
Candidate.hasMany(CandidateInterview, { foreignKey: 'candidateId', as: 'interviews' });
CandidateInterview.belongsTo(Candidate, { foreignKey: 'candidateId', as: 'candidate' });
CandidateInterview.belongsTo(User, { foreignKey: 'interviewerUserId', as: 'interviewer' });
Intern.hasMany(InternLifecycleEvent, { foreignKey: 'internId', as: 'lifecycleEvents' });
InternLifecycleEvent.belongsTo(Intern, { foreignKey: 'internId', as: 'intern' });
InternLifecycleEvent.belongsTo(User, { foreignKey: 'previousMentorId', as: 'previousMentor' });
InternLifecycleEvent.belongsTo(User, { foreignKey: 'newMentorId', as: 'newMentor' });
InternLifecycleEvent.belongsTo(User, { foreignKey: 'actorUserId', as: 'actor' });
Intern.hasMany(InternMentor, { foreignKey: 'internId', as: 'mentorHistory' });
InternMentor.belongsTo(Intern, { foreignKey: 'internId', as: 'intern' });
InternMentor.belongsTo(User, { foreignKey: 'mentorUserId', as: 'mentorUser' });
TaskTicket.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
TaskTicket.belongsTo(Task, { foreignKey: 'taskId', as: 'task' });
TaskTicket.belongsTo(User, { foreignKey: 'raisedByUserId', as: 'raiser' });
TaskTicket.belongsTo(User, { foreignKey: 'assignedPmUserId', as: 'assignedPm' });
TaskTicket.hasMany(TaskTicketComment, { foreignKey: 'ticketId', as: 'comments' });
TaskTicketComment.belongsTo(TaskTicket, { foreignKey: 'ticketId', as: 'ticket' });
TaskTicketComment.belongsTo(User, { foreignKey: 'authorUserId', as: 'author' });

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
  Client,
  Team,
  TeamMember,
  Project,
  ProjectMember,
  ProjectMilestone,
  ProjectComment,
  Sprint,
  Task,
  TaskChecklist,
  TaskComment,
  SystemSetting,
  Holiday,
  AttendanceLog,
  LeaveRequest,
  DailyReport,
  LearningResource,
  LearningProgress,
  EvaluationRubric,
  Evaluation,
  Document,
  Announcement,
  Notification,
  Recognition,
  Certificate,
  PpoRecord,
  Shift,
  UserShiftAssignment,
  LeaveAttendanceConflict,
  TaskReassignment,
  Meeting,
  MeetingParticipant,
  MeetingMinute,
  MeetingDecision,
  MeetingActionItem,
  AttendanceBreak,
  TaskTimeLog,
  ProjectDeliverable,
  UserSkill,
  EmployeeOnboardingItem,
  EmployeeExit,
  KnowledgeArticle,
  CompanyAsset,
  ProjectRisk,
  Designation,
  ProjectOfficialDocument,
  ApprovalRequest,
  ApprovalHistory,
  WorkSession,
  MonitoringAgent,
  MonitoringScreenshot,
  SmtpConfig,
  EmailTemplate,
  EmailQueue,
  PasswordResetToken,
  ProjectDocumentGrant,
  ProjectDocumentAccessLog,
  ProjectConversation,
  ProjectConversationParticipant,
  ProjectMessage,
  CandidateInterview,
  InternLifecycleEvent,
  InternMentor,
  TaskReferenceMaterial,
  DailyScrumUpdate,
  TaskTicket,
  TaskTicketComment,
};
