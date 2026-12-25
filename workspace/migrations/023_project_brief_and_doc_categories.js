const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const projCols = await queryInterface.describeTable('projects');
  if (!projCols.scope_exclusions) {
    await queryInterface.addColumn('projects', 'scope_exclusions', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!projCols.functional_requirements) {
    await queryInterface.addColumn('projects', 'functional_requirements', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!projCols.non_functional_requirements) {
    await queryInterface.addColumn('projects', 'non_functional_requirements', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!projCols.expected_deliverables) {
    await queryInterface.addColumn('projects', 'expected_deliverables', { type: DataTypes.TEXT, allowNull: true });
  }
  if (!projCols.acceptance_criteria) {
    await queryInterface.addColumn('projects', 'acceptance_criteria', { type: DataTypes.TEXT, allowNull: true });
  }

  const docCols = await queryInterface.describeTable('project_official_documents');
  if (!docCols.document_category) {
    await queryInterface.addColumn('project_official_documents', 'document_category', {
      type: DataTypes.ENUM(
        'Project Brief',
        'SRS',
        'BRD',
        'Technical Architecture',
        'API Documentation',
        'Database Schema',
        'UI/UX Designs',
        'Reference Materials',
        'Other Project Documents'
      ),
      allowNull: false,
      defaultValue: 'Other Project Documents',
    });
  }
};

const down = async (queryInterface) => {
  const projCols = await queryInterface.describeTable('projects');
  for (const col of ['scope_exclusions', 'functional_requirements', 'non_functional_requirements', 'expected_deliverables', 'acceptance_criteria']) {
    if (projCols[col]) await queryInterface.removeColumn('projects', col);
  }
  const docCols = await queryInterface.describeTable('project_official_documents');
  if (docCols.document_category) {
    await queryInterface.removeColumn('project_official_documents', 'document_category');
  }
};

module.exports = { name: '023_project_brief_and_doc_categories', up, down };
