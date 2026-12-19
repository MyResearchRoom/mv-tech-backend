'use strict';

// Client purchase orders: the client's PO against the project's accepted quotation.
//   - One PO per accepted quotation (quotationId unique).
//   - Rates, GST and labour are copied from the quotation (negotiation is done there);
//     only the quantities can differ (more or less than quoted).
//   - The client's PO date is recorded, with the client's PO document (optional).
//     (clientPoNumber is removed by 20261210110000-remove-client-po-number-... and added back,
//      optional, by 20261210120000-add-client-po-number-...)
//   poCode  CPO-2026-0001  (our reference)

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const userFk = (Sequelize) => ({
  type: Sequelize.INTEGER,
  allowNull: true,
  references: { model: 'users', key: 'id' },
  onUpdate: 'CASCADE',
  onDelete: 'SET NULL',
});
const timestamps = (Sequelize) => ({
  createdAt: { type: Sequelize.DATE, allowNull: false },
  updatedAt: { type: Sequelize.DATE, allowNull: false },
});

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('client_purchase_orders', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      poCode: { type: Sequelize.STRING(30), allowNull: false, unique: true },

      companyId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'companies', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      clientId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'clients', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      projectId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'projects', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      quotationId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        unique: true,
        references: { model: 'quotations', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },

      // from the client's document
      clientPoNumber: { type: Sequelize.STRING(100), allowNull: false },
      clientPoDate: { type: Sequelize.DATEONLY, allowNull: false },
      receivedOn: { type: Sequelize.DATEONLY, allowNull: true },
      deliveryLocation: { type: Sequelize.STRING(500), allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },

      // amounts (calculated on the server from the lines)
      subTotal: money(Sequelize),
      gstTotal: money(Sequelize),
      labourTotal: money(Sequelize),
      discountAmount: money(Sequelize),
      grandTotal: money(Sequelize),
      quotationTotal: money(Sequelize), // accepted quotation grand total, for the difference

      // client's PO document (PDF / image)
      documentName: { type: Sequelize.STRING(255), allowNull: true },
      documentContentType: { type: Sequelize.STRING(100), allowNull: true },
      document: { type: Sequelize.BLOB('long'), allowNull: true },

      createdBy: userFk(Sequelize),
      updatedBy: userFk(Sequelize),
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('client_purchase_orders', ['clientId'], { name: 'idx_client_po_client' });
    await queryInterface.addIndex('client_purchase_orders', ['projectId'], { name: 'idx_client_po_project' });
    await queryInterface.addIndex('client_purchase_orders', ['clientId', 'clientPoNumber'], {
      unique: true,
      name: 'uq_client_po_client_number',
    });

    await queryInterface.createTable('client_purchase_order_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      purchaseOrderId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'client_purchase_orders', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      // the quotation line it came from (estimationItemId for a quotation saved without its own lines)
      quotationItemId: { type: Sequelize.INTEGER, allowNull: true },
      estimationItemId: { type: Sequelize.INTEGER, allowNull: true },
      lineType: { type: Sequelize.ENUM('ITEM', 'OTHER_CHARGE'), allowNull: false },
      masterListId: { type: Sequelize.INTEGER, allowNull: true },

      itemCode: { type: Sequelize.STRING(50), allowNull: true },
      name: { type: Sequelize.STRING(255), allowNull: false },
      brand: { type: Sequelize.STRING(150), allowNull: true },
      modelNumber: { type: Sequelize.STRING(100), allowNull: true },
      hsnCode: { type: Sequelize.STRING(20), allowNull: true },
      unit: { type: Sequelize.STRING(50), allowNull: true },

      quotedQuantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      unitPrice: money(Sequelize),
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      taxableAmount: money(Sequelize),
      gstAmount: money(Sequelize),
      labourInstallationCharge: money(Sequelize),
      labourInstallationAmount: money(Sequelize),
      labourInstallationGstPercent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      labourInstallationGstAmount: money(Sequelize),
      totalPrice: money(Sequelize),

      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('client_purchase_order_items', ['purchaseOrderId', 'sortOrder'], {
      name: 'idx_client_po_items_po',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('client_purchase_order_items');
    await queryInterface.dropTable('client_purchase_orders');
  },
};
