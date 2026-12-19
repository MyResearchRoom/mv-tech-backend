'use strict';

// Work order: full standard flow (Projects → Work Orders).
//   - contractors: contractor master (like suppliers), picked on a contractor work order
//   - work_orders: two types only (INTERNAL, INSTALLATION_CONTRACTOR), approval / acceptance /
//     completion / short-close fields, item-rate or lump-sum, TDS, advance, DLP, revision number
//     Status: DRAFT → SUBMITTED → ISSUED (approved) → ACCEPTED → IN_PROGRESS → COMPLETED → CLOSED,
//             or CANCELLED (before work starts) / SHORT_CLOSED (stopped part-way)
//   - work_order_items: allowed wastage %, issue rate (recovery), labour budget rate (internal)
//   - work_order_locations: where each line is installed (floor / unit / room)
//   - work_order_material_entries: free-issue material given to / returned by the team or contractor
//   - work_order_measurements: joint measurement of installed quantity (per location)
//   - work_order_bills (+ items): contractor RA / final bills with deductions
//   - work_order_amendments: R1, R2 … with the previous values
//   - work_order_documents: signed copy, drawings, photos, completion certificate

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

const OLD_STATUSES = ['DRAFT', 'ISSUED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED'];
const NEW_STATUSES = ['DRAFT', 'SUBMITTED', 'ISSUED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED', 'SHORT_CLOSED'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    /* ---------------- contractors ---------------- */
    await queryInterface.createTable('contractors', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      companyId: fk(Sequelize, 'companies'),
      contractorCode: { type: Sequelize.STRING(20), allowNull: false, unique: true },
      name: { type: Sequelize.STRING(200), allowNull: false },
      contactPerson: { type: Sequelize.STRING(150), allowNull: true },
      phone: { type: Sequelize.STRING(20), allowNull: true },
      email: { type: Sequelize.STRING(150), allowNull: true },
      gstin: { type: Sequelize.STRING(15), allowNull: true },
      stateCode: { type: Sequelize.STRING(5), allowNull: true },
      pan: { type: Sequelize.STRING(10), allowNull: true },
      addressLine1: { type: Sequelize.STRING(255), allowNull: true },
      addressLine2: { type: Sequelize.STRING(255), allowNull: true },
      city: { type: Sequelize.STRING(100), allowNull: true },
      state: { type: Sequelize.STRING(100), allowNull: true },
      pincode: { type: Sequelize.STRING(10), allowNull: true },
      workType: { type: Sequelize.STRING(150), allowNull: true },
      labourLicenceNo: { type: Sequelize.STRING(100), allowNull: true },
      pfNo: { type: Sequelize.STRING(50), allowNull: true },
      esicNo: { type: Sequelize.STRING(50), allowNull: true },
      insuranceValidTill: { type: Sequelize.DATEONLY, allowNull: true },
      paymentTermsDays: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 30 },
      status: { type: Sequelize.ENUM('ACTIVE', 'INACTIVE'), allowNull: false, defaultValue: 'ACTIVE' },
      remarks: { type: Sequelize.STRING(500), allowNull: true },
      createdBy: fk(Sequelize, 'users'),
      updatedBy: fk(Sequelize, 'users'),
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('contractors', ['companyId', 'status'], { name: 'idx_contractors_company_status' });
    await queryInterface.addIndex('contractors', ['name'], { name: 'idx_contractors_name' });

    /* ---------------- work_orders ---------------- */
    // two types only: a supply & installation work order becomes an installation contractor one
    await queryInterface.sequelize.query(
      "UPDATE work_orders SET issuedToType = 'INSTALLATION_CONTRACTOR' WHERE issuedToType = 'SUPPLY_INSTALL_CONTRACTOR'"
    );
    await queryInterface.changeColumn('work_orders', 'issuedToType', {
      type: Sequelize.ENUM('INTERNAL', 'INSTALLATION_CONTRACTOR'),
      allowNull: false,
    });
    await queryInterface.changeColumn('work_orders', 'status', {
      type: Sequelize.ENUM(...NEW_STATUSES),
      allowNull: false,
      defaultValue: 'DRAFT',
    });

    const addWo = (name, spec) => queryInterface.addColumn('work_orders', name, spec);
    await addWo('contractorId', fk(Sequelize, 'contractors'));
    await addWo('rateType', { type: Sequelize.ENUM('ITEM_RATE', 'LUMP_SUM'), allowNull: false, defaultValue: 'ITEM_RATE' });
    await addWo('lumpSumAmount', money(Sequelize));
    await addWo('tdsPercent', { type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 });
    await addWo('advanceAmount', money(Sequelize));
    await addWo('dlpMonths', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 12 });
    await addWo('labourBudget', money(Sequelize));
    await addWo('revisionNo', { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 });
    await addWo('submittedAt', { type: Sequelize.DATE, allowNull: true });
    await addWo('approvedAt', { type: Sequelize.DATE, allowNull: true });
    await addWo('approvedBy', fk(Sequelize, 'users'));
    await addWo('rejectReason', { type: Sequelize.STRING(500), allowNull: true });
    await addWo('acceptedAt', { type: Sequelize.DATEONLY, allowNull: true });
    await addWo('acceptedByName', { type: Sequelize.STRING(150), allowNull: true });
    await addWo('actualCompletionDate', { type: Sequelize.DATEONLY, allowNull: true });
    await addWo('completionRemarks', { type: Sequelize.TEXT, allowNull: true });
    await addWo('shortClosedAt', { type: Sequelize.DATE, allowNull: true });
    await addWo('shortCloseReason', { type: Sequelize.STRING(500), allowNull: true });
    await queryInterface.addIndex('work_orders', ['contractorId'], { name: 'idx_work_orders_contractor' });

    /* ---------------- work_order_items ---------------- */
    await queryInterface.addColumn('work_order_items', 'wastagePercent', {
      type: Sequelize.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 0,
    });
    await queryInterface.addColumn('work_order_items', 'issueRate', money(Sequelize));
    await queryInterface.addColumn('work_order_items', 'labourBudgetRate', money(Sequelize));

    /* ---------------- locations ---------------- */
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

    /* ---------------- material issue / return ---------------- */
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

    /* ---------------- measurements ---------------- */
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

    /* ---------------- bills ---------------- */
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

    /* ---------------- amendments ---------------- */
    await queryInterface.createTable('work_order_amendments', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      workOrderId: fk(Sequelize, 'work_orders', { allowNull: false, onDelete: 'CASCADE' }),
      revisionNo: { type: Sequelize.INTEGER, allowNull: false },
      amendDate: { type: Sequelize.DATEONLY, allowNull: false },
      reason: { type: Sequelize.STRING(500), allowNull: false },
      summary: { type: Sequelize.TEXT, allowNull: true },
      snapshot: { type: Sequelize.JSON, allowNull: true },
      createdBy: fk(Sequelize, 'users'),
      ...timestamps(Sequelize),
    });
    await queryInterface.addIndex('work_order_amendments', ['workOrderId', 'revisionNo'], { name: 'idx_wo_amendments_wo' });

    /* ---------------- documents ---------------- */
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
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('work_order_documents');
    await queryInterface.dropTable('work_order_amendments');
    await queryInterface.dropTable('work_order_bill_items');
    await queryInterface.dropTable('work_order_bills');
    await queryInterface.dropTable('work_order_measurements');
    await queryInterface.dropTable('work_order_material_entries');
    await queryInterface.dropTable('work_order_locations');

    for (const column of ['wastagePercent', 'issueRate', 'labourBudgetRate']) {
      await queryInterface.removeColumn('work_order_items', column);
    }

    // removeColumn drops the column's foreign key and its index (MySQL query interface)
    for (const column of [
      'contractorId', 'rateType', 'lumpSumAmount', 'tdsPercent', 'advanceAmount', 'dlpMonths', 'labourBudget',
      'revisionNo', 'submittedAt', 'approvedAt', 'approvedBy', 'rejectReason', 'acceptedAt', 'acceptedByName',
      'actualCompletionDate', 'completionRemarks', 'shortClosedAt', 'shortCloseReason',
    ]) {
      await queryInterface.removeColumn('work_orders', column);
    }
    // statuses the old list doesn't have
    await queryInterface.sequelize.query("UPDATE work_orders SET status = 'DRAFT' WHERE status = 'SUBMITTED'");
    await queryInterface.sequelize.query("UPDATE work_orders SET status = 'ISSUED' WHERE status = 'ACCEPTED'");
    await queryInterface.sequelize.query("UPDATE work_orders SET status = 'CLOSED' WHERE status = 'SHORT_CLOSED'");
    await queryInterface.changeColumn('work_orders', 'status', {
      type: Sequelize.ENUM(...OLD_STATUSES),
      allowNull: false,
      defaultValue: 'DRAFT',
    });
    await queryInterface.changeColumn('work_orders', 'issuedToType', {
      type: Sequelize.ENUM('INTERNAL', 'INSTALLATION_CONTRACTOR', 'SUPPLY_INSTALL_CONTRACTOR'),
      allowNull: false,
    });

    await queryInterface.dropTable('contractors');
  },
};
