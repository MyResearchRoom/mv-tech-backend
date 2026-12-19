'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('purchase_orders');
    if (!columns.quotation_document) {
      await queryInterface.addColumn('purchase_orders', 'quotation_docment', {
        type: Sequelize.BLOB('long'),
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('purchase_orders');
    if (columns.quotation_document) {
      await queryInterface.removeColumn('purchase_orders', 'quotation_document');
    }
  },
};
