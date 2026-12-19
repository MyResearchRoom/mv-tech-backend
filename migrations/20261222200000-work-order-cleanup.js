'use strict';

// Work order = the client's installation work order only. Removed:
//   work_order_amendments   the amendment flow (R1, R2 …) is no longer used
//   work_orders             old internal team / contractor columns, contractor terms (retention, TDS, lump sum,
//                           advance, DLP, labour budget, penalty), revisionNo, startDate, workLocation,
//                           site contact, terms, header gstRate.
//                           Contractors are given work through contractor_work_orders now.
//   work_order_items        executedQty, materialBy, installRate, supplyRate, wastagePercent, issueRate,
//                           labourBudgetRate.
// Take a database backup first: the values in these columns are deleted.

const WO_COLUMNS = [
  'issuedToType',
  'startDate',
  'workLocation',
  'siteContactName',
  'siteContactPhone',
  'teamName',
  'supervisorName',
  'supervisorPhone',
  'contractorId',
  'contractorName',
  'contractorAddress',
  'contactPerson',
  'contractorPhone',
  'contractorEmail',
  'contractorGstin',
  'contractorPan',
  'gstRate',
  'retentionPercent',
  'retentionAmount',
  'penaltyClause',
  'terms',
  'rateType',
  'lumpSumAmount',
  'tdsPercent',
  'advanceAmount',
  'dlpMonths',
  'labourBudget',
  'revisionNo',
];
const ITEM_COLUMNS = ['executedQty', 'materialBy', 'installRate', 'supplyRate', 'wastagePercent', 'issueRate', 'labourBudgetRate'];

const tableExists = async (queryInterface, table) => {
  const tables = await queryInterface.showAllTables();
  return tables.map((row) => (typeof row === 'string' ? row : row.tableName || Object.values(row)[0])).includes(table);
};

// MySQL: a column with a foreign key can only be dropped after its constraint
const dropForeignKeys = async (queryInterface, table, column) => {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT CONSTRAINT_NAME AS name FROM information_schema.KEY_COLUMN_USAGE
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column AND REFERENCED_TABLE_NAME IS NOT NULL`,
    { replacements: { table, column } }
  );
  for (const row of rows) await queryInterface.sequelize.query(`ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${row.name}\``);
};

const removePresent = async (queryInterface, table, names) => {
  const existing = await queryInterface.describeTable(table);
  for (const name of names) {
    if (!existing[name]) continue;
    await dropForeignKeys(queryInterface, table, name);
    await queryInterface.removeColumn(table, name);
  }
};
const addMissing = async (queryInterface, table, columns) => {
  const existing = await queryInterface.describeTable(table);
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing[name]) await queryInterface.addColumn(table, name, definition);
  }
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    if (await tableExists(queryInterface, 'work_order_amendments')) await queryInterface.dropTable('work_order_amendments');

    const indexes = await queryInterface.showIndex('work_orders');
    if (indexes.some((index) => index.name === 'idx_work_orders_contractor')) {
      await dropForeignKeys(queryInterface, 'work_orders', 'contractorId');
      await queryInterface.removeIndex('work_orders', 'idx_work_orders_contractor');
    }
    await removePresent(queryInterface, 'work_orders', WO_COLUMNS);
    await removePresent(queryInterface, 'work_order_items', ITEM_COLUMNS);
  },

  // puts the columns back empty (the deleted values can't be restored) and an empty amendments table
  async down(queryInterface, Sequelize) {
    const money = () => ({ type: Sequelize.DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
    const percent = () => ({ type: Sequelize.DECIMAL(5, 2), allowNull: false, defaultValue: 0 });
    const text = (length) => ({ type: length ? Sequelize.STRING(length) : Sequelize.TEXT, allowNull: true });

    await addMissing(queryInterface, 'work_orders', {
      issuedToType: { type: Sequelize.ENUM('INTERNAL', 'INSTALLATION_CONTRACTOR'), allowNull: true },
      startDate: { type: Sequelize.DATEONLY, allowNull: true },
      workLocation: text(500),
      siteContactName: text(150),
      siteContactPhone: text(20),
      teamName: text(150),
      supervisorName: text(150),
      supervisorPhone: text(20),
      contractorId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'contractors', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      contractorName: text(255),
      contractorAddress: text(),
      contactPerson: text(150),
      contractorPhone: text(20),
      contractorEmail: text(150),
      contractorGstin: text(15),
      contractorPan: text(10),
      gstRate: percent(),
      retentionPercent: percent(),
      retentionAmount: money(),
      penaltyClause: text(),
      terms: text(),
      rateType: { type: Sequelize.ENUM('ITEM_RATE', 'LUMP_SUM'), allowNull: false, defaultValue: 'ITEM_RATE' },
      lumpSumAmount: money(),
      tdsPercent: percent(),
      advanceAmount: money(),
      dlpMonths: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 12 },
      labourBudget: money(),
      revisionNo: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
    });
    const indexes = await queryInterface.showIndex('work_orders');
    if (!indexes.some((index) => index.name === 'idx_work_orders_contractor')) {
      await queryInterface.addIndex('work_orders', ['contractorId'], { name: 'idx_work_orders_contractor' });
    }

    await addMissing(queryInterface, 'work_order_items', {
      executedQty: { type: Sequelize.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
      materialBy: { type: Sequelize.ENUM('COMPANY', 'CONTRACTOR'), allowNull: false, defaultValue: 'COMPANY' },
      installRate: money(),
      supplyRate: money(),
      wastagePercent: percent(),
      issueRate: money(),
      labourBudgetRate: money(),
    });

    if (!(await tableExists(queryInterface, 'work_order_amendments'))) {
      await queryInterface.createTable('work_order_amendments', {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
        workOrderId: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: { model: 'work_orders', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        revisionNo: { type: Sequelize.INTEGER, allowNull: false },
        amendDate: { type: Sequelize.DATEONLY, allowNull: false },
        reason: { type: Sequelize.STRING(500), allowNull: false },
        summary: { type: Sequelize.TEXT, allowNull: true },
        snapshot: { type: Sequelize.JSON, allowNull: true },
        createdBy: { type: Sequelize.INTEGER, allowNull: true },
        createdAt: { type: Sequelize.DATE, allowNull: false },
        updatedAt: { type: Sequelize.DATE, allowNull: false },
      });
      await queryInterface.addIndex('work_order_amendments', ['workOrderId', 'revisionNo'], { name: 'idx_wo_amendments_wo' });
    }
  },
};
