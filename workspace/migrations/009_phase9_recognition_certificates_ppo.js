const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const existingTables = await queryInterface.showAllTables();
  const tableSet = new Set(existingTables.map((t) => String(t).toLowerCase()));

  if (!tableSet.has('recognitions')) {
    await queryInterface.createTable('recognitions', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      recipient_user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      awarded_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      badge_type: {
        type: DataTypes.ENUM(
          'Monthly Top Performer',
          'Best Team',
          'Project Recognition',
          'Consistency Recognition',
          'Innovation Recognition',
          'Appreciation'
        ),
        allowNull: false,
        defaultValue: 'Appreciation',
      },
      period_label: { type: DataTypes.STRING(60), allowNull: false },
      message: { type: DataTypes.TEXT, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('recognitions', ['recipient_user_id'], { name: 'idx_recognitions_recipient' });
  }

  if (!tableSet.has('certificates')) {
    await queryInterface.createTable('certificates', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      certificate_number: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      verification_code: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      intern_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      intern_name: { type: DataTypes.STRING(120), allowNull: false },
      domain_name: { type: DataTypes.STRING(120), allowNull: false },
      start_date: { type: DataTypes.DATEONLY, allowNull: false },
      end_date: { type: DataTypes.DATEONLY, allowNull: false },
      issue_date: { type: DataTypes.DATEONLY, allowNull: false },
      signatory_name: { type: DataTypes.STRING(120), allowNull: false },
      signatory_title: { type: DataTypes.STRING(120), allowNull: false },
      status: { type: DataTypes.ENUM('Issued', 'Revoked'), allowNull: false, defaultValue: 'Issued' },
      issued_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('certificates', ['intern_id'], { name: 'idx_certificates_intern_id' });
  }

  if (!tableSet.has('ppo_records')) {
    await queryInterface.createTable('ppo_records', {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      intern_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      user_id: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      recommended_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      eligibility_notes: { type: DataTypes.TEXT, allowNull: true },
      technical_interview_status: { type: DataTypes.ENUM('Pending', 'Cleared', 'Not Cleared'), allowNull: false, defaultValue: 'Pending' },
      hr_interview_status: { type: DataTypes.ENUM('Pending', 'Cleared', 'Not Cleared'), allowNull: false, defaultValue: 'Pending' },
      decision: {
        type: DataTypes.ENUM('Recommended', 'Under Review', 'Offered', 'Accepted', 'Declined', 'Not Offered'),
        allowNull: false,
        defaultValue: 'Recommended',
      },
      offered_designation: { type: DataTypes.STRING(120), allowNull: true },
      joining_date: { type: DataTypes.DATEONLY, allowNull: true },
      decision_notes: { type: DataTypes.TEXT, allowNull: true },
      decided_by: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
      decided_at: { type: DataTypes.DATE, allowNull: true },
      created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
      updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    }, { charset: 'utf8mb4', collate: 'utf8mb4_unicode_ci' });
    await queryInterface.addIndex('ppo_records', ['intern_id'], { name: 'idx_ppo_intern_id' });
  }
};

module.exports = {
  name: '009_phase9_recognition_certificates_ppo',
  up,
};
