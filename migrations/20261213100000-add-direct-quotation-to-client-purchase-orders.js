'use strict';

// Client purchase orders can now be made against an accepted DIRECT quotation too
// (Quotations page, direct_quotations), not only against a project's accepted quotation.
//   quotationSource      PROJECT (quotationId + projectId, as before) | DIRECT (directQuotationId)
//   directQuotationId    one PO per direct quotation (unique)
//   projectId, quotationId become nullable: a direct PO has neither.
//   client_purchase_order_items.directQuotationItemId: the direct quotation line it came from.

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('client_purchase_orders', 'quotationSource', {
      type: Sequelize.ENUM('PROJECT', 'DIRECT'),
      allowNull: false,
      defaultValue: 'PROJECT',
      after: 'clientId',
    });
    await queryInterface.addColumn('client_purchase_orders', 'directQuotationId', {
      type: Sequelize.INTEGER,
      allowNull: true,
      unique: true,
      references: { model: 'direct_quotations', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
      after: 'quotationId',
    });
    // MODIFY keeps the existing foreign keys (changeColumn with references would add a second one)
    await queryInterface.sequelize.query(
      'ALTER TABLE client_purchase_orders MODIFY projectId INT NULL, MODIFY quotationId INT NULL'
    );

    await queryInterface.addColumn('client_purchase_order_items', 'directQuotationItemId', {
      type: Sequelize.INTEGER,
      allowNull: true,
      after: 'estimationItemId',
    });
  },

  async down(queryInterface) {
    const [[{ count }]] = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS count FROM client_purchase_orders WHERE quotationSource = 'DIRECT'"
    );
    if (Number(count) > 0) {
      throw new Error(`${count} purchase order(s) of direct quotations exist; delete them before reverting.`);
    }
    await queryInterface.removeColumn('client_purchase_order_items', 'directQuotationItemId');
    await queryInterface.sequelize.query(
      'ALTER TABLE client_purchase_orders MODIFY projectId INT NOT NULL, MODIFY quotationId INT NOT NULL'
    );
    // the foreign key on directQuotationId must go before the column (its name is generated)
    const [keys] = await queryInterface.sequelize.query(
      `SELECT CONSTRAINT_NAME AS name FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'client_purchase_orders'
          AND COLUMN_NAME = 'directQuotationId' AND REFERENCED_TABLE_NAME IS NOT NULL`
    );
    for (const { name } of keys) {
      await queryInterface.removeConstraint('client_purchase_orders', name);
    }
    await queryInterface.removeColumn('client_purchase_orders', 'directQuotationId');
    await queryInterface.removeColumn('client_purchase_orders', 'quotationSource');
  },
};
