'use strict';

// Work orders end at ISSUED (Draft → Submitted → Issued; changes after that are amendments).
//   - Removed: location schedule, material issue / return, measurements, contractor bills, documents,
//     and the accepted / started / completed / closed / short-closed steps (their tables and columns).
//     Work orders that had moved past ISSUED are set back to ISSUED.
//   - Contractors are shared by every company (companyId cleared); payment terms (days) is optional.

const money = (Sequelize) => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
const qty = (Sequelize) => ({ type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 });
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

const OLD_STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED', 'SHORT_CLOSED'];
const NEW_STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED', 'CANCELLED'];
// child tables first (foreign keys)
const DROPPED_TABLES = [
  'work_order_documents',
  'work_order_bill_items',
  'work_order_bills',
  'work_order_measurements',
  'work_order_material_entries',
  'work_order_locations',
];

const droppedColumns = (Sequelize) => ({
  acceptedAt: { type: Sequelize.DATEONLY, allowNull: true },
  acceptedByName: { type: Sequelize.STRING(150), allowNull: true },
  actualCompletionDate: { type: Sequelize.DATEONLY, allowNull: true },
  completionRemarks: { type: Sequelize.TEXT, allowNull: true },
  shortClosedAt: { type: Sequelize.DATE, allowNull: true },
  shortCloseReason: { type: Sequelize.STRING(500), allowNull: true },
  progressNote: { type: Sequelize.STRING(500), allowNull: true },
  startedAt: { type: Sequelize.DATE, allowNull: true },
  completedAt: { type: Sequelize.DATE, allowNull: true },
  closedAt: { type: Sequelize.DATE, allowNull: true },
});

/** The removed tables, for `down` (same as 20261215100000-work-order-execution.js). */
const recreateTables = async (queryInterface, Sequelize) => {
  await queryInterface.createTable('work_order_locations', {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
    workOrderItemId: fk(Sequelize, 'work_order_items', { allowNull: false, onDelete: 'CASCADE' }),
    floorLabel: { type: Sequelize.STRING(50), allowNull: false },
    unitNo: { type: Sequelize.STRING(50), allowNull: true },
    roomName: { type: Sequelize.STRING(100), allowNull: true },
    quantity: qty(Sequelize),
    sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    ...timestamps(Sequelize),
  });
  await queryInterface.addIndex('work_order_locations', ['workOrderItemId', 'sortOrder'], { name: 'idx_wo_locations_item' });

  await queryInterface.createTable('work_order_material_entries', {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
    workOrderItemId: fk(Sequelize, 'work_order_items', { allowNull: false, onDelete: 'CASCADE' }),
    entryType: { type: Sequelize.ENUM('ISSUE', 'RETURN'), allowNull: false },
    entryDate: { type: Sequelize.DATEONLY, allowNull: false },
    quantity: qty(Sequelize),
    challanNo: { type: Sequelize.STRING(50), allowNull: true },
    personName: { type: Sequelize.STRING(150), allowNull: true },
    remarks: { type: Sequelize.STRING(500), allowNull: true },
    createdBy: fk(Sequelize, 'users'),
    ...timestamps(Sequelize),
  });
  await queryInterface.addIndex('work_order_material_entries', ['workOrderId', 'entryDate'], { name: 'idx_wo_material_wo' });

  await queryInterface.createTable('work_order_measurements', {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
    workOrderItemId: fk(Sequelize, 'work_order_items', { allowNull: false, onDelete: 'CASCADE' }),
    workOrderLocationId: fk(Sequelize, 'work_order_locations'),
    measureDate: { type: Sequelize.DATEONLY, allowNull: false },
    quantity: qty(Sequelize),
    measuredBy: { type: Sequelize.STRING(150), allowNull: true },
    agreedBy: { type: Sequelize.STRING(150), allowNull: true },
    remarks: { type: Sequelize.STRING(500), allowNull: true },
    createdBy: fk(Sequelize, 'users'),
    ...timestamps(Sequelize),
  });
  await queryInterface.addIndex('work_order_measurements', ['workOrderId', 'measureDate'], { name: 'idx_wo_measurements_wo' });

  await queryInterface.createTable('work_order_bills', {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
    billNo: { type: Sequelize.STRING(50), allowNull: false, unique: true },
    billKind: { type: Sequelize.ENUM('RA', 'FINAL'), allowNull: false },
    billDate: { type: Sequelize.DATEONLY, allowNull: false },
    periodFrom: { type: Sequelize.DATEONLY, allowNull: true },
    periodTo: { type: Sequelize.DATEONLY, allowNull: true },
    status: { type: Sequelize.ENUM('DRAFT', 'APPROVED', 'PAID', 'CANCELLED'), allowNull: false, defaultValue: 'DRAFT' },
    progressPercent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    grossToDate: money(Sequelize),
    previousGross: money(Sequelize),
    grossAmount: money(Sequelize),
    gstRate: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    gstAmount: money(Sequelize),
    retentionPercent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    retentionAmount: money(Sequelize),
    tdsPercent: { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
    tdsAmount: money(Sequelize),
    advanceRecovery: money(Sequelize),
    materialRecovery: money(Sequelize),
    penaltyAmount: money(Sequelize),
    otherDeduction: money(Sequelize),
    otherDeductionNote: { type: Sequelize.STRING(255), allowNull: true },
    netPayable: money(Sequelize),
    paidAmount: money(Sequelize),
    paidDate: { type: Sequelize.DATEONLY, allowNull: true },
    paymentRef: { type: Sequelize.STRING(100), allowNull: true },
    remarks: { type: Sequelize.TEXT, allowNull: true },
    approvedBy: fk(Sequelize, 'users'),
    approvedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: fk(Sequelize, 'users'),
    updatedBy: fk(Sequelize, 'users'),
    ...timestamps(Sequelize),
  });
  await queryInterface.addIndex('work_order_bills', ['workOrderId', 'status'], { name: 'idx_wo_bills_wo' });

  await queryInterface.createTable('work_order_bill_items', {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    billId: fk(Sequelize, 'work_order_bills', { allowNull: false, onDelete: 'CASCADE' }),
    workOrderItemId: fk(Sequelize, 'work_order_items', { allowNull: false, onDelete: 'CASCADE' }),
    description: { type: Sequelize.STRING(500), allowNull: false },
    unit: { type: Sequelize.STRING(50), allowNull: true },
    measuredToDate: qty(Sequelize),
    previousQty: qty(Sequelize),
    thisQty: qty(Sequelize),
    rate: money(Sequelize),
    amount: money(Sequelize),
    sortOrder: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    ...timestamps(Sequelize),
  });
  await queryInterface.addIndex('work_order_bill_items', ['billId', 'sortOrder'], { name: 'idx_wo_bill_items_bill' });

  await queryInterface.createTable('work_order_documents', {
    id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
    workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
    docType: {
      type: Sequelize.ENUM('SIGNED_WO', 'DRAWING', 'PHOTO', 'COMPLETION_CERTIFICATE', 'OTHER'),
      allowNull: false,
      defaultValue: 'OTHER',
    },
    title: { type: Sequelize.STRING(255), allowNull: true },
    fileName: { type: Sequelize.STRING(255), allowNull: false },
    contentType: { type: Sequelize.STRING(100), allowNull: true },
    fileSize: { type: Sequelize.INTEGER, allowNull: true },
    file: { type: Sequelize.BLOB('long'), allowNull: false },
    uploadedBy: fk(Sequelize, 'users'),
    ...timestamps(Sequelize),
  });
  await queryInterface.addIndex('work_order_documents', ['workOrderId'], { name: 'idx_wo_documents_wo' });
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    /* contractors: shared by every company; payment terms optional */
    await queryInterface.sequelize.query('UPDATE `contractors` SET `companyId` = NULL');
    await queryInterface.changeColumn('contractors', 'paymentTermsDays', { type: Sequelize.INTEGER, allowNull: true });

    /* removed tables (dropTable is DROP TABLE IF EXISTS) */
    for (const table of DROPPED_TABLES) await queryInterface.dropTable(table);

    /* work orders: the flow ends at ISSUED */
    await queryInterface.sequelize.query(
      "UPDATE `work_orders` SET `status` = 'ISSUED' WHERE `status` IN ('ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'SHORT_CLOSED')"
    );
    await queryInterface.changeColumn('work_orders', 'status', {
      type: Sequelize.ENUM(...NEW_STATUSES),
      allowNull: false,
      defaultValue: 'DRAFT',
    });
    const columns = await queryInterface.describeTable('work_orders');
    for (const column of Object.keys(droppedColumns(Sequelize))) {
      if (columns[column]) await queryInterface.removeColumn('work_orders', column);
    }
  },

  async down(queryInterface, Sequelize) {
    const columns = await queryInterface.describeTable('work_orders');
    for (const [column, spec] of Object.entries(droppedColumns(Sequelize))) {
      if (!columns[column]) await queryInterface.addColumn('work_orders', column, spec);
    }
    await queryInterface.changeColumn('work_orders', 'status', {
      type: Sequelize.ENUM(...OLD_STATUSES),
      allowNull: false,
      defaultValue: 'DRAFT',
    });
    await recreateTables(queryInterface, Sequelize);

    await queryInterface.sequelize.query('UPDATE `contractors` SET `paymentTermsDays` = 30 WHERE `paymentTermsDays` IS NULL');
    await queryInterface.changeColumn('contractors', 'paymentTermsDays', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 });
    // companyId of contractors stays empty (they were shared)
  },
};
