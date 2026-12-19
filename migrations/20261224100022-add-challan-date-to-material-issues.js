'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('material_issues');
    if (!columns.challan_date) {
      await queryInterface.addColumn('material_issues', 'challan_date', {
        type: Sequelize.DATEONLY,
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('material_issues');
    if (columns.challan_date) {
      await queryInterface.removeColumn('material_issues', 'challan_date');
    }
  },
};
