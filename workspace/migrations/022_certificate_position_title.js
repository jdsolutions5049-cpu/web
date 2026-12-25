const { DataTypes } = require('sequelize');

const up = async (queryInterface) => {
  const cols = await queryInterface.describeTable('certificates');
  if (!cols.position_title) {
    await queryInterface.addColumn('certificates', 'position_title', {
      type: DataTypes.STRING(120),
      allowNull: true,
    });
  }
};

const down = async (queryInterface) => {
  const cols = await queryInterface.describeTable('certificates');
  if (cols.position_title) {
    await queryInterface.removeColumn('certificates', 'position_title');
  }
};

module.exports = { name: '022_certificate_position_title', up, down };
