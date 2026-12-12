'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('inventory_items', 'modelNumber', {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: 'name',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('inventory_items', 'modelNumber');
  },
};
