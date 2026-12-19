'use strict';

const TABLE_NAME = 'inventory_settings';
const COLUMN_NAME = 'auto_reserve_project_stock';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const tableDescription = await queryInterface.describeTable(TABLE_NAME);
    if (!tableDescription[COLUMN_NAME]) {
      await queryInterface.addColumn(TABLE_NAME, COLUMN_NAME, {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      });
    }
  },

  async down(queryInterface) {
    const tableDescription = await queryInterface.describeTable(TABLE_NAME);
    if (tableDescription[COLUMN_NAME]) {
      await queryInterface.removeColumn(TABLE_NAME, COLUMN_NAME);
    }
  },
};
