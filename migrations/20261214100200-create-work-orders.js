'use strict';

// Work orders: installation work of a project, given to our own team or to another company,
// always against a CONFIRMED sales order of that project.
//   issuedToType
//     INTERNAL                   our installation team (no rates)
//     INSTALLATION_CONTRACTOR    another company installs; material is supplied by us
//     SUPPLY_INSTALL_CONTRACTOR  another company installs and supplies the lines marked materialBy = CONTRACTOR
//   - Lines are the sales order's material (ITEM) lines; a line's quantity on all live work orders
//     can't be more than its sales order quantity.
//   - Contractor rates are the rates agreed with the contractor (never the client's prices).
//   Status: DRAFT → ISSUED → IN_PROGRESS → COMPLETED → CLOSED, or CANCELLED (from DRAFT / ISSUED).
//   woNumber  WO/00001/26-27  (running number per Indian financial year)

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

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    if (!(await tableExists(queryInterface, 'work_orders'))) await queryInterface.createTable('work_orders', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      woNumber: { type: Sequelize.STRING(30), allowNull: false, unique: true },
      status: {
        type: Sequelize.ENUM('DRAFT', 'ISSUED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED'),
        allowNull: false,
        defaultValue: 'DRAFT',
      },
      issuedToType: {
        type: Sequelize.ENUM('INTERNAL', 'INSTALLATION_CONTRACTOR', 'SUPPLY_INSTALL_CONTRACTOR'),
        allowNull: false,
      },

      companyId: fk(Sequelize, 'companies'),
      clientId: fk(Sequelize, 'clients'),
      projectId: fk(Sequelize, 'projects', { allowNull: false, onDelete: 'RESTRICT' }),
      salesOrderId: fk(Sequelize, 'sales_orders', { allowNull: false, onDelete: 'RESTRICT' }),

      woDate: { type: Sequelize.DATEONLY, allowNull: false },
      startDate: { type: Sequelize.DATEONLY, allowNull: false },
      completionDate: { type: Sequelize.DATEONLY, allowNull: false },
      workLocation: { type: Sequelize.STRING(500), allowNull: false },
      siteContactName: { type: Sequelize.STRING(150), allowNull: true },
      siteContactPhone: { type: Sequelize.STRING(20), allowNull: true },
      scopeOfWork: { type: Sequelize.TEXT, allowNull: true },

      // INTERNAL
      teamName: { type: Sequelize.STRING(150), allowNull: true },
      supervisorName: { type: Sequelize.STRING(150), allowNull: true },
      supervisorPhone: { type: Sequelize.STRING(20), allowNull: true },

      // contractor
      contractorName: { type: Sequelize.STRING(255), allowNull: true },
      contractorAddress: { type: Sequelize.TEXT, allowNull: true },
      contactPerson: { type: Sequelize.STRING(150), allowNull: true },
      contractorPhone: { type: Sequelize.STRING(20), allowNull: true },
      contractorEmail: { type: Sequelize.STRING(150), allowNull: true },
      contractorGstin: { type: Sequelize.STRING(15), allowNull: true },
      contractorPan: { type: Sequelize.STRING(10), allowNull: true },
      gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      retentionPercent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
      paymentTerms: { type: Sequelize.TEXT, allowNull: true },
      penaltyClause: { type: Sequelize.TEXT, allowNull: true },

      terms: { type: Sequelize.TEXT, allowNull: true },

      subTotal: money(Sequelize),
      gstAmount: money(Sequelize),
      grandTotal: money(Sequelize),
      retentionAmount: money(Sequelize),

      progressNote: { type: Sequelize.STRING(500), allowNull: true },
      issuedAt: { type: Sequelize.DATE, allowNull: true },
      startedAt: { type: Sequelize.DATE, allowNull: true },
      completedAt: { type: Sequelize.DATE, allowNull: true },
      closedAt: { type: Sequelize.DATE, allowNull: true },
      cancelledAt: { type: Sequelize.DATE, allowNull: true },
      cancelReason: { type: Sequelize.STRING(500), allowNull: true },

      createdBy: fk(Sequelize, 'users'),
      updatedBy: fk(Sequelize, 'users'),
      ...timestamps(Sequelize),
    });
    await addIndexOnce(queryInterface, 'work_orders', ['projectId'], 'idx_work_orders_project');
    await addIndexOnce(queryInterface, 'work_orders', ['salesOrderId'], 'idx_work_orders_so');
    await addIndexOnce(queryInterface, 'work_orders', ['status'], 'idx_work_orders_status');

    if (!(await tableExists(queryInterface, 'work_order_items'))) await queryInterface.createTable('work_order_items', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
      salesOrderItemId: fk(Sequelize, 'sales_order_items', { allowNull: false, onDelete: 'RESTRICT' }),

      itemCode: { type: Sequelize.STRING(50), allowNull: true },
      description: { type: Sequelize.STRING(500), allowNull: false },
      hsnSac: { type: Sequelize.STRING(20), allowNull: true },
      unit: { type: Sequelize.STRING(50), allowNull: true },

      soQuantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      quantity: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      executedQty: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      materialBy: { type: Sequelize.ENUM('COMPANY', 'CONTRACTOR'), allowNull: false, defaultValue: 'COMPANY' },
      installRate: money(Sequelize),
      supplyRate: money(Sequelize),
      rate: money(Sequelize),
      amount: money(Sequelize),

      sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      ...timestamps(Sequelize),
    });
    await addIndexOnce(queryInterface, 'work_order_items', ['workOrderId', 'sortOrder'], 'idx_work_order_items_wo');
    await addIndexOnce(queryInterface, 'work_order_items', ['salesOrderItemId'], 'idx_work_order_items_so_item');
  },

  async down(queryInterface) {
    await queryInterface.dropTable('work_order_items');
    await queryInterface.dropTable('work_orders');
  },
};
