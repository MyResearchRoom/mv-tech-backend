'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('purchase_orders');
    if (!columns.quotation_document_content_type) {
      await queryInterface.addColumn('purchase_orders', 'quotation_document_content_type', {
        type: Sequelize.STRING(100),
        allowNull: true,
      });
    }
  },

  async down(queryInterface) {
    const columns = await queryInterface.describeTable('purchase_orders');
    if (columns.quotation_document_content_type) {
      await queryInterface.removeColumn('purchase_orders', 'quotation_document_content_type');
    }
  },
};
