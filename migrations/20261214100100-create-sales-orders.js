'use strict';

// Sales orders: our order acceptance against a client purchase order.
//   - One live sales order per PO (DRAFT / CONFIRMED / COMPLETED); a CANCELLED one frees the PO.
//   - Lines are copied from the PO when the sales order is created and never change afterwards.
//     The labour & installation part of a PO line is its own line (INSTALLATION, SAC 9954),
//     so the bill total equals the PO value.
//   - Only the header (bill type, payment term, addresses, remarks, terms) of a DRAFT can be edited.
//   soNumber  SO/00001/26-27  (running number per Indian financial year)
//   - projectId is empty for a PO of a direct quotation (directQuotationId instead of quotationId).
//   - billTypeId: master_dropdown_values (typeCode BILL_TYPE); billType keeps a copy of its name.

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const fk = (Sequelize, table, { allowNull = true, onDelete = 'SET NULL' } = {}) => ({
  type: Sequelize.INTEGER,
  allowNull,
  references: { model: table, key: 'id' },
  onUpdate: 'CASCADE',
  onDelete,
});
const timestamps = (Sequelize) => ({
  createdAt: { type: Sequelize.DATE, allowNull: false },
  updatedAt: { type: Sequelize.DATE, allowNull: false },
});

// This migration was first shipped as 20261213100000-create-sales-orders.js / 20261213100100-create-work-orders.js.
// A database that already ran those has the tables: then only what is missing is added (no duplicate indexes).
const tableExists = async (queryInterface, table) => {
  const tables = await queryInterface.showAllTables();
  return tables.map((row) => (typeof row === 'string' ? row : row.tableName || Object.values(row)[0])).map((name) => String(name).toLowerCase()).includes(table);
};
const addIndexOnce = async (queryInterface, table, fields, name) => {
  const indexes = await queryInterface.showIndex(table);
  if (!indexes.some((index) => index.name === name)) await queryInterface.addIndex(table, fields, { name });
};

/**
 * sales_orders made by the first version: projectId may now be empty (direct quotation PO),
 * add directQuotationId and billTypeId, widen billType, and link the old bill type names to the master.
 */
const upgradeSalesOrders = async (queryInterface, Sequelize) => {
  const columns = await queryInterface.describeTable('sales_orders');
  // keeps the foreign key; only the NULL rule changes
  await queryInterface.sequelize.query('ALTER TABLE `sales_orders` MODIFY `projectId` INT NULL');
  if (!columns.directQuotationId) {
    await queryInterface.addColumn('sales_orders', 'directQuotationId', fk(Sequelize, 'direct_quotations'));
  }
  if (!columns.billTypeId) {
    await queryInterface.addColumn('sales_orders', 'billTypeId', fk(Sequelize, 'master_dropdown_values'));
  }
  await queryInterface.sequelize.query('ALTER TABLE `sales_orders` MODIFY `billType` VARCHAR(150) NULL');
  await queryInterface.sequelize.query(
    "UPDATE `sales_orders` so JOIN `master_dropdown_values` m ON m.typeCode = 'BILL_TYPE' AND LOWER(m.name) = LOWER(so.billType) " +
      'SET so.billTypeId = m.id, so.billType = m.name WHERE so.billTypeId IS NULL'
  );
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    if (await tableExists(queryInterface, 'sales_orders')) {
      await upgradeSalesOrders(queryInterface, Sequelize);
    } else await queryInterface.createTable('sales_orders', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      soNumber: { type: Sequelize.STRING(30), allowNull: false, unique: true },
      status: {
        type: Sequelize.ENUM('DRAFT', 'CONFIRMED', 'COMPLETED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },

      companyId: fk(Sequelize, 'companies'),
      clientId: fk(Sequelize, 'clients', { allowNull: false, onDelete: 'RESTRICT' }),
      projectId: fk(Sequelize, 'projects', { onDelete: 'RESTRICT' }),
      purchaseOrderId: fk(Sequelize, 'client_purchase_orders', { allowNull: false, onDelete: 'RESTRICT' }),
      quotationId: fk(Sequelize, 'quotations'),
      directQuotationId: fk(Sequelize, 'direct_quotations'),

      soDate: { type: Sequelize.DATEONLY, allowNull: false },
      billTypeId: fk(Sequelize, 'master_dropdown_values'),
      billType: { type: Sequelize.STRING(150), allowNull: true },
      paymentTerm: { type: Sequelize.STRING(255), allowNull: true },
      grLrNo: { type: Sequelize.STRING(100), allowNull: true },
      destination: { type: Sequelize.STRING(150), allowNull: true },

      billingName: { type: Sequelize.STRING(255), allowNull: false },
      billingAddress: { type: Sequelize.TEXT, allowNull: false },
      billingGstin: { type: Sequelize.STRING(15), allowNull: true },
      contactPerson: { type: Sequelize.STRING(150), allowNull: true },
      shippingName: { type: Sequelize.STRING(255), allowNull: true },
      shippingAddress: { type: Sequelize.TEXT, allowNull: false },

      remarks: { type: Sequelize.TEXT, allowNull: true },
      termsAndConditions: { type: Sequelize.TEXT, allowNull: true },

      // true: CGST + SGST/UTGST, false: IGST (decided from the GST state codes when created)
      intraState: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      subTotal: money(Sequelize),
      gstTotal: money(Sequelize),
      cgst: money(Sequelize),
      sgst: money(Sequelize),
      igst: money(Sequelize),
      discountAmount: money(Sequelize),
      grandTotal: money(Sequelize),
      poValue: money(Sequelize), // the PO's grand total when the sales order was made

      confirmedAt: { type: Sequelize.DATE, allowNull: true },
      confirmedBy: fk(Sequelize, 'users'),
      completedAt: { type: Sequelize.DATE, allowNull: true },
      cancelledAt: { type: Sequelize.DATE, allowNull: true },
      cancelledBy: fk(Sequelize, 'users'),
      cancelReason: { type: Sequelize.STRING(500), allowNull: true },

      createdBy: fk(Sequelize, 'users'),
      updatedBy: fk(Sequelize, 'users'),
      ...timestamps(Sequelize),
    });
    await addIndexOnce(queryInterface, 'sales_orders', ['clientId'], 'idx_sales_orders_client');
    await addIndexOnce(queryInterface, 'sales_orders', ['projectId'], 'idx_sales_orders_project');
    await addIndexOnce(queryInterface, 'sales_orders', ['purchaseOrderId'], 'idx_sales_orders_po');
    await addIndexOnce(queryInterface, 'sales_orders', ['status'], 'idx_sales_orders_status');

    if (!(await tableExists(queryInterface, 'sales_order_items'))) await queryInterface.createTable('sales_order_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      salesOrderId: fk(Sequelize, 'sales_orders', { allowNull: false, onDelete: 'CASCADE' }),
      // the PO line it came from (reference only: PO lines are re-created when a PO is edited)
      purchaseOrderItemId: { type: Sequelize.INTEGER, allowNull: true },
      lineType: { type: Sequelize.ENUM('ITEM', 'INSTALLATION', 'OTHER_CHARGE'), allowNull: false },
      masterListId: { type: Sequelize.INTEGER, allowNull: true },

      itemCode: { type: Sequelize.STRING(50), allowNull: true },
      description: { type: Sequelize.STRING(500), allowNull: false },
      hsnSac: { type: Sequelize.STRING(20), allowNull: true },
      unit: { type: Sequelize.STRING(50), allowNull: true },

      quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      rate: money(Sequelize),
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      amount: money(Sequelize),
      gstAmount: money(Sequelize),

      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps(Sequelize),
    });
    await addIndexOnce(queryInterface, 'sales_order_items', ['salesOrderId', 'sortOrder'], 'idx_sales_order_items_so');
  },

  async down(queryInterface) {
    await queryInterface.dropTable('sales_order_items');
    await queryInterface.dropTable('sales_orders');
  },
};
