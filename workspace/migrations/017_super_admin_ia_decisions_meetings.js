const { DataTypes } = require('sequelize');

const up = async (queryInterface, sequelize) => {
  // 1. Projects: external links JSON
  const projCols = await queryInterface.describeTable('projects');
  if (!projCols.external_links_json) {
    await queryInterface.addColumn('projects', 'external_links_json', { type: DataTypes.JSON, allowNull: true });
  }

  // 2. Decision Register (meeting_decisions): standalone + meeting/approval/project/department linked
  await sequelize.query('ALTER TABLE meeting_decisions MODIFY COLUMN meeting_id BIGINT UNSIGNED NULL');
  await sequelize.query(
    `ALTER TABLE meeting_decisions MODIFY COLUMN status ENUM('Active', 'Superseded', 'Withdrawn', 'Revoked') NOT NULL DEFAULT 'Active'`
  );
  const decCols = await queryInterface.describeTable('meeting_decisions');
  if (!decCols.statement) await queryInterface.addColumn('meeting_decisions', 'statement', { type: DataTypes.TEXT, allowNull: true });
  if (!decCols.context_problem) await queryInterface.addColumn('meeting_decisions', 'context_problem', { type: DataTypes.TEXT, allowNull: true });
  if (!decCols.options_considered) await queryInterface.addColumn('meeting_decisions', 'options_considered', { type: DataTypes.TEXT, allowNull: true });
  if (!decCols.rationale) await queryInterface.addColumn('meeting_decisions', 'rationale', { type: DataTypes.TEXT, allowNull: true });
  if (!decCols.scope_type) {
    await queryInterface.addColumn('meeting_decisions', 'scope_type', {
      type: DataTypes.ENUM('company', 'department', 'project'),
      allowNull: false,
      defaultValue: 'company',
    });
  }
  if (!decCols.department_id) await queryInterface.addColumn('meeting_decisions', 'department_id', { type: DataTypes.INTEGER.UNSIGNED, allowNull: true });
  if (!decCols.project_id) await queryInterface.addColumn('meeting_decisions', 'project_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  if (!decCols.approval_request_id) await queryInterface.addColumn('meeting_decisions', 'approval_request_id', { type: DataTypes.BIGINT.UNSIGNED, allowNull: true });
  if (!decCols.decision_at) await queryInterface.addColumn('meeting_decisions', 'decision_at', { type: DataTypes.DATE, allowNull: true });
  if (!decCols.effective_date) await queryInterface.addColumn('meeting_decisions', 'effective_date', { type: DataTypes.DATEONLY, allowNull: true });
  if (!decCols.affected_people) await queryInterface.addColumn('meeting_decisions', 'affected_people', { type: DataTypes.STRING(500), allowNull: true });
  if (!decCols.reference_links) await queryInterface.addColumn('meeting_decisions', 'reference_links', { type: DataTypes.TEXT, allowNull: true });
  if (!decCols.follow_up_actions) await queryInterface.addColumn('meeting_decisions', 'follow_up_actions', { type: DataTypes.TEXT, allowNull: true });

  // 3. Meetings: meeting type, purpose, timezone, location type, expanded status lifecycle
  await sequelize.query(
    `ALTER TABLE meetings MODIFY COLUMN status ENUM('Draft', 'Scheduled', 'In Progress', 'Awaiting Minutes', 'Rescheduled', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Scheduled'`
  );
  const meetCols = await queryInterface.describeTable('meetings');
  if (!meetCols.meeting_type) await queryInterface.addColumn('meetings', 'meeting_type', { type: DataTypes.STRING(60), allowNull: false, defaultValue: 'Team Meeting' });
  if (!meetCols.purpose) await queryInterface.addColumn('meetings', 'purpose', { type: DataTypes.TEXT, allowNull: true });
  if (!meetCols.timezone) await queryInterface.addColumn('meetings', 'timezone', { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Kolkata' });
  if (!meetCols.location_type) await queryInterface.addColumn('meetings', 'location_type', { type: DataTypes.STRING(40), allowNull: false, defaultValue: 'Google Meet' });
};

module.exports = {
  name: '017_super_admin_ia_decisions_meetings',
  up,
};
