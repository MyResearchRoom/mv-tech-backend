'use strict';


/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.removeIndex('client_purchase_orders', 'uq_client_po_client_number');
    await queryInterface.removeColumn('client_purchase_orders', 'clientPoNumber');
  },

  async down(queryInterface, Sequelize) {
    // back as optional: POs saved meanwhile have no client PO number
    await queryInterface.addColumn('client_purchase_orders', 'clientPoNumber', {
      type: Sequelize.STRING(100),
      allowNull: true,
      after: 'quotationId',
    });
    await queryInterface.addIndex('client_purchase_orders', ['clientId', 'clientPoNumber'], {
      unique: true,
      name: 'uq_client_po_client_number',
    });
  },
};
