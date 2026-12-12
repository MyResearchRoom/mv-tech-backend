'use strict';

// Records the client's own PO number (from their PO document) again, next to our poCode.
// Optional: POs saved while the column was gone have none. Unique per client when given
// (MySQL allows several NULLs in a unique index).

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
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

  async down(queryInterface) {
    await queryInterface.removeIndex('client_purchase_orders', 'uq_client_po_client_number');
    await queryInterface.removeColumn('client_purchase_orders', 'clientPoNumber');
  },
};
